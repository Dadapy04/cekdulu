// CheckFirst AI proxy — Cloudflare Worker (free tier).
// Bridges the CheckFirst app to Cloudflare Workers AI so there is no API
// key in the public bundle and no dependency on an external gateway.
// Route: POST /  { prompt }  ->  { text }
// Model: @cf/meta/llama-3.2-3b-instruct via the `AI` binding (Workers AI,
// free tier 10,000 neurons/day — enough for a hackathon demo).
// (Llama 3.1 8B + fp8 was deprecated May/Nov 2026, gpt-oss-20b replied
// empty because reasoning tokens ate the budget, glm-4.7-flash was unknown
// to the API — 3.2-3b-instruct is what was verified live on 29 Nov 2026.)
// Limits: prompt max 2000 characters, reply max 400 tokens, rate limit
// 30 req/min per IP. Everything else answers 4xx/502 honestly — the app
// has a template fallback, so the demo never dies.
// The system message is English, so answers come back in English.
//
// Deploy after editing: python3 worker/deploy-cekdulu-ai.py deploy <account_id>

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const MODEL = "@cf/meta/llama-3.2-3b-instruct";
const MAX_PROMPT_CHARS = 2000;
const MAX_TOKENS = 400;

const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60_000;
const rateBuckets = new Map(); // ip -> number[] (timestamps)
let lastSweep = 0;

function clientIp(request) {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

function rateLimited(ip) {
  const now = Date.now();
  if (now - lastSweep >= RATE_WINDOW_MS) {
    lastSweep = now;
    for (const [key, bucket] of rateBuckets) {
      if (bucket.length === 0 || now - bucket[bucket.length - 1] >= RATE_WINDOW_MS) {
        rateBuckets.delete(key);
      }
    }
  }
  const bucket = rateBuckets.get(ip) ?? [];
  const fresh = bucket.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (fresh.length >= RATE_LIMIT) {
    rateBuckets.set(ip, fresh);
    return true;
  }
  fresh.push(now);
  rateBuckets.set(ip, fresh);
  while (rateBuckets.size > 10_000) {
    const oldest = rateBuckets.keys().next().value;
    if (oldest === undefined) break;
    rateBuckets.delete(oldest);
  }
  return false;
}

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });

// ---------- GET /fetch-link?url=... ----------
//
// Looks at a link the way a browser would, without opening it for the user:
// follows redirects (max 5), 8 s timeout, returns where it really ends up.
// It never sends cookies or credentials, and it refuses private/local hosts
// so this endpoint cannot be used to probe a network.
const MAX_HOPS = 5;
const FETCH_TIMEOUT_MS = 8000;

const BROWSER_HEADERS = {
  Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
  "User-Agent": "CheckFirst/1.0 link check (+https://dadapy04.github.io/cekdulu/)",
};

function isHttpUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/** True for localhost, private ranges and link-local addresses. Kept identical
 *  to src/lib/linkguard.ts (isBlockedHost), which the offline self-test covers:
 *  every IPv4-mapped IPv6 address is refused, since it can carry any IPv4. */
function isBlockedHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "") return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home") ||
    host.endsWith(".lan")
  ) {
    return true;
  }
  if (host.includes(":")) {
    // IPv6 literal: loopback, unspecified, unique-local, link-local, and every
    // IPv4-mapped address (::ffff:169.254.169.254 is the metadata address).
    if (host === "::1" || host === "::") return true;
    if (/^::ffff:/i.test(host)) return true;
    if (/^f[cd]/i.test(host)) return true;
    if (/^fe[89ab]/i.test(host)) return true;
    return false;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return isBlockedIPv4(host);
  return false;
}

function isBlockedIPv4(host) {
  const [a, b] = host.split(".").map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}


async function handleFetchLink(request) {
  const target = new URL(request.url).searchParams.get("url") ?? "";
  if (!isHttpUrl(target)) {
    return json({ error: "CheckFirst link fetch: url must be an absolute http(s) address" }, 400);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  const redirectChain = [];
  let current = target;
  let finalUrl = target;
  let status = 0;
  let contentType = "";
  let mode = "manual";

  try {
    for (let hop = 0; hop <= MAX_HOPS; hop += 1) {
      if (isBlockedHost(new URL(current).hostname)) {
        return json(
          { error: "CheckFirst link fetch: private and local addresses are not fetched" },
          400,
        );
      }
      let res;
      try {
        res = await fetch(current, {
          method: "GET",
          redirect: "manual",
          credentials: "omit",
          headers: BROWSER_HEADERS,
          signal: controller.signal,
        });
      } catch (err) {
        if (hop !== 0) throw err;
        // If this runtime refuses manual redirects, follow them instead —
        // the final URL is still the answer the caller needs.
        mode = "follow";
        res = await fetch(current, {
          method: "GET",
          redirect: "follow",
          credentials: "omit",
          headers: BROWSER_HEADERS,
          signal: controller.signal,
        });
      }
      status = res.status;
      contentType = res.headers.get("content-type") ?? "";
      finalUrl = res.url !== "" ? res.url : current;
      // The body is never needed: release it before the next hop.
      try {
        await res.body?.cancel();
      } catch {
        // A locked or already-consumed body is not a reason to fail.
      }
      const location = res.headers.get("location");
      if (location == null || status < 300 || status >= 400 || hop === MAX_HOPS) break;
      const next = new URL(location, current).toString();
      redirectChain.push({ from: current, to: next, status });
      current = next;
      finalUrl = next;
    }
    return json({ finalUrl, redirectChain, status, contentType, mode });
  } catch (e) {
    const reason = e?.name === "AbortError" ? "timed out after 8s" : e?.message ?? "unknown";
    return json({ error: `CheckFirst link fetch: ${reason}` }, 502);
  } finally {
    clearTimeout(timer);
  }
}

// ---------- POST /rpc — the server-side wallet read ----------
//
// A browser cannot read a wallet's token accounts from a public RPC: the
// endpoints refuse the method or the browser's CORS preflight, and the RPC
// proxy's allowlist does not have it. A Worker has no CORS to satisfy, so this
// relays a small allowlist with the public RPCs as a fallback. Anything
// outside the list is refused, so this can never become an open RPC proxy.
const RPC_ENDPOINTS = [
  "https://solana-rpc.publicnode.com",
  "https://api.mainnet-beta.solana.com",
  "https://solana.drpc.org",
];
const RPC_METHODS = new Set([
  "getTokenAccountsByOwner",
  "getAccountInfo",
  "getMultipleAccounts",
  "getTokenSupply",
  "getTokenLargestAccounts",
]);

async function handleRpc(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "CheckFirst RPC: invalid JSON body" }, 400);
  }
  const method = body?.method;
  const params = body?.params;
  if (typeof method !== "string" || !RPC_METHODS.has(method)) {
    return json({ error: `CheckFirst RPC: method not allowed (${String(method)})` }, 400);
  }
  if (!Array.isArray(params)) {
    return json({ error: "CheckFirst RPC: params must be an array" }, 400);
  }
  let lastError = "no endpoint answered";
  for (const endpoint of RPC_ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: controller.signal,
      });
      lastError = `HTTP ${res.status}`;
      if (!res.ok) continue;
      const text = await res.text();
      return new Response(text, {
        status: 200,
        headers: { "Content-Type": "application/json", ...CORS },
      });
    } catch (err) {
      lastError = err?.name === "AbortError" ? "timed out after 8s" : err?.message ?? "unknown";
    } finally {
      clearTimeout(timer);
    }
  }
  return json({ error: `CheckFirst RPC: ${lastError}` }, 502);
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }
    const { pathname } = new URL(request.url);
    if (pathname === "/fetch-link") {
      if (request.method !== "GET") {
        return json({ error: "CheckFirst link fetch: GET /fetch-link?url=..." }, 405);
      }
      if (rateLimited(clientIp(request))) {
        return json({ error: "CheckFirst link fetch: rate limit exceeded, try again shortly" }, 429);
      }
      return handleFetchLink(request);
    }
    if (pathname === "/rpc") {
      if (request.method !== "POST") {
        return json({ error: "CheckFirst RPC: POST / { method, params }" }, 405);
      }
      if (rateLimited(clientIp(request))) {
        return json({ error: "CheckFirst RPC: rate limit exceeded, try again shortly" }, 429);
      }
      return handleRpc(request);
    }
    if (request.method !== "POST" || pathname !== "/") {
      return json(
        { error: "CheckFirst proxy: POST / { prompt }, or GET /fetch-link?url=..." },
        404,
      );
    }
    if (rateLimited(clientIp(request))) {
      return json({ error: "CheckFirst AI proxy: rate limit exceeded, try again shortly" }, 429);
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "CheckFirst AI proxy: invalid JSON body" }, 400);
    }
    const prompt = body?.prompt;
    if (typeof prompt !== "string" || prompt.trim() === "") {
      return json({ error: "CheckFirst AI proxy: prompt must be a non-empty string" }, 400);
    }
    if (prompt.length > MAX_PROMPT_CHARS) {
      return json({ error: "CheckFirst AI proxy: prompt too long (max 2000 chars)" }, 400);
    }
    if (!env.AI) {
      return json({ error: "CheckFirst AI proxy: Workers AI binding not configured" }, 500);
    }
    try {
      const out = await env.AI.run(MODEL, {
        messages: [
          {
            role: "system",
            content:
              "You explain crypto risk in simple, honest English. " +
              "Answer briefly, in at most 5 short sentences. Do not give financial advice and do not invent numbers — " +
              "use only the information given in the question.",
          },
          { role: "user", content: prompt },
        ],
        max_tokens: MAX_TOKENS,
      });
      const text = typeof out?.response === "string" ? out.response.trim() : "";
      if (text === "") {
        return json({ error: "CheckFirst AI proxy: empty model response" }, 502);
      }
      return json({ text });
    } catch (e) {
      return json({ error: `CheckFirst AI proxy: model call failed (${e?.message ?? "unknown"})` }, 502);
    }
  },
};

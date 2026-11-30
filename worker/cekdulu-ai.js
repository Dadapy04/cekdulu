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
  "Access-Control-Allow-Methods": "POST, OPTIONS",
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

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }
    if (request.method !== "POST" || new URL(request.url).pathname !== "/") {
      return json({ error: "CheckFirst AI proxy: POST / with { prompt }" }, 404);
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

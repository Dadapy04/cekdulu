// CekDulu AI proxy — Cloudflare Worker (free tier).
// Menjembatani aplikasi CekDulu ke Cloudflare Workers AI, supaya tidak
// ada API key di bundle publik dan tidak bergantung ke gateway eksternal.
// Route: POST /  { prompt }  ->  { text }
// Model: @cf/meta/llama-3.2-3b-instruct via binding `AI` (Workers AI,
// free tier 10.000 neurons/hari — cukup untuk demo hackathon).
// (Llama 3.1 8B + fp8 dideprecate Mei/Nov 2026, gpt-oss-20b balas kosong
// karena reasoning token memakan budget, glm-4.7-flash tidak dikenal API —
// 3.2-3b-instruct yang terbukti jalan live 29 Nov 2026.)
// Batasan: prompt maks 2000 karakter, balasan maks 400 token,
// rate limit 30 req/menit per IP. Selain itu balas 4xx/502 jujur —
// aplikasi sudah punya fallback template, jadi demo tidak pernah mati.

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
      return json({ error: "CekDulu AI proxy: POST / with { prompt }" }, 404);
    }
    if (rateLimited(clientIp(request))) {
      return json({ error: "CekDulu AI proxy: rate limit exceeded, try again shortly" }, 429);
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: "CekDulu AI proxy: invalid JSON body" }, 400);
    }
    const prompt = body?.prompt;
    if (typeof prompt !== "string" || prompt.trim() === "") {
      return json({ error: "CekDulu AI proxy: prompt must be a non-empty string" }, 400);
    }
    if (prompt.length > MAX_PROMPT_CHARS) {
      return json({ error: "CekDulu AI proxy: prompt too long (max 2000 chars)" }, 400);
    }
    if (!env.AI) {
      return json({ error: "CekDulu AI proxy: Workers AI binding not configured" }, 500);
    }
    try {
      const out = await env.AI.run(MODEL, {
        messages: [
          {
            role: "system",
            content:
              "Kamu adalah asisten yang menjelaskan risiko kripto dengan Bahasa Indonesia yang sederhana dan jujur. " +
              "Jawab singkat, maksimal 5 kalimat pendek. Jangan memberi nasihat finansial dan jangan mengarang angka — " +
              "hanya pakai informasi yang diberikan di pertanyaan.",
          },
          { role: "user", content: prompt },
        ],
        max_tokens: MAX_TOKENS,
      });
      const text = typeof out?.response === "string" ? out.response.trim() : "";
      if (text === "") {
        return json({ error: "CekDulu AI proxy: empty model response" }, 502);
      }
      return json({ text });
    } catch (e) {
      return json({ error: `CekDulu AI proxy: model call failed (${e?.message ?? "unknown"})` }, 502);
    }
  },
};

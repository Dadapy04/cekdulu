// AI explanation layer for CekDulu (original code).
//
// explainWithAI() POSTs { prompt } to a server-side proxy whose URL
// comes from VITE_AI_PROXY_URL. The API key lives on the proxy —
// this bundle never holds a key and never calls an AI API directly.
// When the proxy is unset or unreachable, a labelled template
// explanation is returned instead. The UI always shows which one
// the user is reading.

import type { TokenScan } from './scan';
import type { LinkCheck } from './linkcheck';

export interface AIExplanation {
  text: string;
  source: 'ai' | 'template';
}

const AI_URL = import.meta.env.VITE_AI_PROXY_URL as string | undefined;

interface ProxyReply {
  text?: string;
  reply?: string;
  explanation?: string;
  choices?: { message?: { content?: string } }[];
}

/** Try the AI proxy once (15s timeout). Returns null on any failure
 *  so the caller can fall back to the template. */
export async function explainWithAI(prompt: string): Promise<string | null> {
  if (AI_URL == null || AI_URL.trim() === '') return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(AI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as ProxyReply;
    const text =
      json.text ?? json.reply ?? json.explanation ?? json.choices?.[0]?.message?.content ?? null;
    return text != null && text.trim() !== '' ? text.trim() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function verdictLine(score: number, verdict: string): string {
  if (verdict === 'Aman') {
    return `Skor ${score}/100 — verdict Aman. Tidak ada sinyal bahaya besar yang terdeteksi pada pemeriksaan ini.`;
  }
  if (verdict === 'Waspada') {
    return `Skor ${score}/100 — verdict Waspada. Ada beberapa hal yang perlu kamu perhatikan sebelum memutuskan.`;
  }
  return `Skor ${score}/100 — verdict Berisiko Tinggi. Sinyal bahayanya kuat; jangan buru-buru masuk.`;
}

/** Honest template explanation for a token scan. */
export function templateExplainToken(scan: TokenScan): string {
  const lines: string[] = [];
  lines.push(
    `${scan.name} (${scan.symbol}) — ${verdictLine(scan.score, scan.verdict)}`,
  );
  lines.push(
    `Rinciannya: mint authority ${scan.mintAuthorityRevoked ? 'sudah dicabut (+20)' : 'masih aktif (0)'}; ` +
      `freeze authority ${scan.freezeAuthorityRevoked ? 'sudah dicabut (+20)' : 'masih aktif (0)'}; ` +
      `konsentrasi holder ${scan.parts.holders}/30; likuiditas & pasar ${scan.parts.liquidity}/30.`,
  );
  if (scan.holdersUnavailable) {
    lines.push(
      'Catatan: data holder tidak bisa dibaca saat pemeriksaan ini, jadi skor dibatasi maksimal 79. Coba cek ulang beberapa saat lagi untuk angka yang lengkap.',
    );
  }
  if (scan.reasons.length > 0) {
    lines.push('Yang paling perlu diperhatikan: ' + scan.reasons[0]);
  }
  lines.push(
    'Ini hasil pemeriksaan otomatis dari data on-chain, bukan nasihat finansial. Selalu cek sendiri sebelum membeli apa pun.',
  );
  return lines.join('\n\n');
}

/** Honest template explanation for a link check. */
export function templateExplainLink(check: LinkCheck): string {
  const lines: string[] = [];
  if (check.verdict === 'Aman') {
    lines.push(
      `Link ${check.host} tidak menunjukkan ciri-ciri mencurigakan yang umum. Tetap waspada: pemeriksaan ini hanya melihat pola alamatnya, bukan isi halaman di baliknya.`,
    );
  } else if (check.verdict === 'Waspada') {
    lines.push(
      `Link ${check.host} punya ${check.flags.length} ciri yang patut dicurigai. Jangan login atau menghubungkan dompet lewat link ini sebelum kamu yakin sumbernya.`,
    );
  } else {
    lines.push(
      `Link ${check.host} menunjukkan ciri-ciri penipuan yang kuat (${check.flags.length} temuan). Jangan dibuka, jangan login, jangan hubungkan dompet. Laporkan dan blokir.`,
    );
  }
  if (check.flags.length > 0) {
    lines.push('Temuan utama: ' + check.flags[0].detail);
  }
  lines.push(
    'Ini pemeriksaan heuristik (pola alamat), bukan verdict dari vendor keamanan. Kalau ragu, ketik sendiri alamat situs resminya di browser.',
  );
  return lines.join('\n\n');
}

/** Explain a token scan: AI when available, template otherwise. */
export async function explainToken(scan: TokenScan): Promise<AIExplanation> {
  const prompt =
    `Jelaskan hasil pemeriksaan token Solana berikut dengan bahasa Indonesia yang sederhana, ` +
    `maksimal 5 kalimat pendek. Token ${scan.name} (${scan.symbol}), skor ${scan.score}/100, ` +
    `verdict ${scan.verdict}. Alasan: ${scan.reasons.join(' ')}`;
  const ai = await explainWithAI(prompt);
  if (ai != null) return { text: ai, source: 'ai' };
  return { text: templateExplainToken(scan), source: 'template' };
}

/** Explain a link check: AI when available, template otherwise. */
export async function explainLink(check: LinkCheck): Promise<AIExplanation> {
  const prompt =
    `Jelaskan hasil pemeriksaan link berikut dengan bahasa Indonesia yang sederhana, ` +
    `maksimal 4 kalimat pendek. Domain ${check.host}, verdict ${check.verdict}, ` +
    `temuan: ${check.flags.map((f) => f.detail).join(' ')}`;
  const ai = await explainWithAI(prompt);
  if (ai != null) return { text: ai, source: 'ai' };
  return { text: templateExplainLink(check), source: 'template' };
}

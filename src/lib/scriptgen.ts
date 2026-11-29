// Shorts script generator for CekDulu (original code).
//
// Template-based in v1: hook-first first line, 80–95 words total, and
// a loop ending that circles back to the hook — the same shape as a
// viral Shorts script. When an AI proxy is configured, the caller can
// ask it to rewrite the script; the template is always the fallback.

import { countWords } from './format';

export interface ScriptInput {
  kind: 'token' | 'link';
  title: string;
  verdict: string;
  score?: number;
  reasons: string[];
}

export interface ShortsScript {
  script: string;
  wordCount: number;
  hashtags: string[];
}

const BASE_TAGS = ['#Shorts', '#Edukasi', '#FaktaUnik', '#CekDulu'];
const TOKEN_TAGS = ['#Solana', '#Memecoin', '#Crypto', '#RugPull', '#InvestasiAman'];
const LINK_TAGS = ['#KeamananDigital', '#AntiScam', '#Phishing', '#InternetAman'];

function hookFor(input: ScriptInput): string {
  const t = input.title;
  if (input.kind === 'token') {
    if (input.verdict === 'Berisiko Tinggi') {
      return `Katanya ${t} bakal cuan gede — tapi sebelum kamu beli, cek dulu, jangan sampai ini jebakan.`;
    }
    if (input.verdict === 'Waspada') {
      return `Lagi rame soal ${t}? Tahan dulu — ada beberapa hal yang harus kamu cek sebelum percaya.`;
    }
    return `Semua orang ngomongin ${t} — tapi beneran aman, atau cuma kelihatan aman? Cek dulu.`;
  }
  if (input.verdict === 'Berisiko Tinggi') {
    return `Dapat link ini jangan langsung diklik — sekali klik, dompet kamu bisa langsung dikuras.`;
  }
  if (input.verdict === 'Waspada') {
    return `Link ini kelihatan biasa aja — tapi ada yang aneh di balik alamatnya. Cek dulu sebelum dibuka.`;
  }
  return `Link ini lolos pemeriksaan awal — tapi tetap cek dulu sebelum kamu login atau kirim apa pun.`;
}

function bodyFor(input: ScriptInput): string[] {
  const t = input.title;
  const out: string[] = [];
  if (input.kind === 'token') {
    const scorePart =
      input.score != null ? `Hasil ceknya: skor ${input.score} dari 100, verdict ${input.verdict}.` : `Verdictnya: ${input.verdict}.`;
    out.push(scorePart);
    const r = input.reasons.filter((x) => !x.startsWith('Tidak ada sinyal'));
    if (r[0] != null) out.push(r[0]);
    if (r[1] != null) out.push(r[1]);
    if (input.verdict === 'Berisiko Tinggi') {
      out.push('Aturan mainnya gampang: kalau developer masih bisa mencetak token baru atau membekukan saldo, itu bukan investasi — itu titipan nasib.');
    } else if (input.verdict === 'Waspada') {
      out.push('Bukan berarti pasti scam — tapi risikonya nyata, jadi jangan masuk pakai uang yang kamu tidak siap kehilangan.');
    } else {
      out.push('Skor bagus bukan jaminan harga naik — tapi setidaknya fondasinya tidak menunjukkan sinyal bahaya besar.');
    }
  } else {
    out.push(`Hasil ceknya: ${t} dinilai ${input.verdict}.`);
    if (input.reasons[0] != null) out.push(input.reasons[0]);
    if (input.reasons[1] != null) out.push(input.reasons[1]);
    if (input.verdict === 'Berisiko Tinggi') {
      out.push('Situs asli tidak pernah minta seed phrase atau minta kamu hubungkan dompet lewat link acak.');
    } else {
      out.push('Kalau ragu, jangan klik linknya — ketik sendiri alamat situs resminya di browser.');
    }
  }
  return out;
}

function loopFor(input: ScriptInput): string {
  const t = input.title;
  if (input.kind === 'token') {
    return `Jadi, ${t} — cuan atau jebakan? Cek dulu sebelum percaya.`;
  }
  return `Jadi, link ini aman atau jebakan? Cek dulu sebelum klik.`;
}

const FILLERS_TOKEN = [
  'Satu menit cek bisa menyelamatkan uang sebulan kerja.',
  'Di kripto, yang paling mahal itu bukan harga tokennya — tapi pelajaran dari token yang ternyata rug.',
  'Jangan percaya screenshot cuan orang lain; percaya data yang bisa kamu cek sendiri.',
];

const FILLERS_LINK = [
  'Satu klik yang salah bisa lebih mahal dari sebulan gaji.',
  'Penipu makin pintar meniru situs asli — tapi alamatnya hampir selalu bocor.',
  'Kalau ada yang buru-buru dan maksa klik sekarang, itu justru alasan untuk berhenti.',
];

/** Build a hook-first, loop-ending Shorts script in the 80–95 word band. */
export function buildShortsScript(input: ScriptInput): ShortsScript {
  const hook = hookFor(input);
  const body = bodyFor(input);
  const loop = loopFor(input);
  const fillers = input.kind === 'token' ? FILLERS_TOKEN : FILLERS_LINK;

  // Start with hook + body + loop; pad with fillers to reach 80 words,
  // then trim optional body sentences if we overshoot 95.
  const segments: string[] = [hook, ...body, loop];
  let script = segments.join(' ');
  let fillerIdx = 0;
  while (countWords(script) < 80 && fillerIdx < fillers.length) {
    segments.splice(segments.length - 1, 0, fillers[fillerIdx]);
    fillerIdx++;
    script = segments.join(' ');
  }
  // If still short (very thin input), append the generic closer.
  if (countWords(script) < 80) {
    segments.splice(
      segments.length - 1,
      0,
      'Cek dulu, baru percaya — karena di internet, yang kelihatan meyakinkan belum tentu aman.',
    );
    script = segments.join(' ');
  }
  // Trim: drop middle body sentences (never the hook or the loop).
  let guard = 0;
  while (countWords(script) > 95 && segments.length > 3 && guard < 10) {
    // Remove the longest middle segment.
    let longest = 1;
    for (let i = 1; i < segments.length - 1; i++) {
      if (segments[i].length > segments[longest].length) longest = i;
    }
    segments.splice(longest, 1);
    script = segments.join(' ');
    guard++;
  }

  const tags = [...BASE_TAGS, ...(input.kind === 'token' ? TOKEN_TAGS : LINK_TAGS)];
  if (input.kind === 'token') {
    const sym = input.title.replace(/[^A-Za-z0-9]/g, '');
    if (sym.length > 0 && sym.length <= 12) tags.push(`#${sym}`);
  }
  return { script, wordCount: countWords(script), hashtags: tags };
}

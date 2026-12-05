// Drawing the share card image — DOM only.
//
// Separated from ./sharecard (the pure model) so the offline self-test can
// check the card's words and colours without a canvas or a document. Nothing
// here talks to a server: the PNG is drawn on the user's device.

import { wrapText, type ShareCardModel } from './sharecard';

/** Draw the 1080x1080 card. */
export function renderShareCard(model: ShareCardModel): HTMLCanvasElement {
  const size = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx == null) return canvas;

  // Background: the app's dark surface with a warm glow at the top.
  const bg = ctx.createLinearGradient(0, 0, 0, size);
  bg.addColorStop(0, '#111a28');
  bg.addColorStop(1, '#080b12');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);
  const glow = ctx.createRadialGradient(size / 2, -120, 80, size / 2, -120, 720);
  glow.addColorStop(0, 'rgba(251, 191, 36, 0.26)');
  glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  // Brand.
  ctx.fillStyle = '#e9eef7';
  ctx.font = '800 58px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.fillText('Check', 72, 118);
  const brandWidth = ctx.measureText('Check').width;
  ctx.fillStyle = '#fbbf24';
  ctx.fillText('First', 72 + brandWidth, 118);

  ctx.font = '600 30px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(model.subtitle, 72, 168);

  // The score band, drawn as an arc.
  const cx = size / 2;
  const cy = 470;
  const radius = 210;
  ctx.lineWidth = 30;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#2b3750';
  ctx.beginPath();
  ctx.arc(cx, cy, radius, Math.PI * 0.75, Math.PI * 2.25);
  ctx.stroke();
  const ratio = Math.max(0, Math.min(100, Number(model.score))) / 100;
  ctx.strokeStyle = model.color;
  ctx.shadowColor = `${model.color}88`;
  ctx.shadowBlur = 40;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, Math.PI * 0.75, Math.PI * 0.75 + ratio * Math.PI * 1.5);
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.textAlign = 'center';
  ctx.fillStyle = '#e9eef7';
  ctx.font = '800 190px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.fillText(model.score, cx, cy + 66);
  ctx.fillStyle = '#7d8ba1';
  ctx.font = '600 32px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.fillText(model.scoreLabel, cx, cy + 122);

  // Verdict pill.
  const verdict = model.verdict.toUpperCase();
  ctx.font = '800 40px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  const pillWidth = ctx.measureText(verdict).width + 96;
  const pillX = cx - pillWidth / 2;
  const pillY = cy + 190;
  const pillHeight = 88;
  const r = 44;
  ctx.fillStyle = `${model.color}22`;
  ctx.strokeStyle = `${model.color}77`;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(pillX + r, pillY);
  ctx.lineTo(pillX + pillWidth - r, pillY);
  ctx.arcTo(pillX + pillWidth, pillY, pillX + pillWidth, pillY + r, r);
  ctx.lineTo(pillX + pillWidth, pillY + pillHeight - r);
  ctx.arcTo(pillX + pillWidth, pillY + pillHeight, pillX + pillWidth - r, pillY + pillHeight, r);
  ctx.lineTo(pillX + r, pillY + pillHeight);
  ctx.arcTo(pillX, pillY + pillHeight, pillX, pillY + pillHeight - r, r);
  ctx.lineTo(pillX, pillY + r);
  ctx.arcTo(pillX, pillY, pillX + r, pillY, r);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = model.color;
  ctx.fillText(verdict, cx, pillY + 60);

  // Title + the first reasons, word-wrapped.
  ctx.textAlign = 'left';
  ctx.fillStyle = '#e9eef7';
  // A 34-char title in wide capitals overflows the 1080px canvas at 44px:
  // shrink the font until it fits inside the margins instead of clipping.
  let titleSize = 44;
  ctx.font = `800 ${titleSize}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
  while (titleSize > 20 && ctx.measureText(model.title).width > size - 144) {
    titleSize -= 2;
    ctx.font = `800 ${titleSize}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
  }
  ctx.fillText(model.title, 72, 830);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 30px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  let y = 890;
  for (const line of model.lines) {
    for (const wrapped of wrapText(line, 52)) {
      ctx.fillText(wrapped, 72, y);
      y += 40;
      if (y > 972) break;
    }
    if (y > 972) break;
  }

  ctx.fillStyle = '#7d8ba1';
  ctx.font = '600 26px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.fillText(`check first, trust later · ${model.footer}`, 72, 1024);

  return canvas;
}

/** Draw the card and hand it to the browser as a PNG download. */
export function downloadShareCard(model: ShareCardModel): boolean {
  try {
    const canvas = renderShareCard(model);
    const url = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = url;
    link.download = `checkfirst-${model.score}-${model.verdict
      .toLowerCase()
      .replace(/\s+/g, '-')}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  } catch {
    return false;
  }
}

// Verläufe als SVG (ohne externe Bibliothek)
import { num, fmt, minutes, RULES } from './logic.js';
const e = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r1 = v => Math.round(v * 10) / 10;

// Messpunkte rund um eine Mahlzeit (Minuten relativ zum Essbeginn)
export function series(m, glucose, from = -30, to = 240) {
  const pts = glucose.map(g => ({ min: minutes(m.time, g.time), value: g.value })).filter(p => Number.isFinite(p.min) && p.min >= from && p.min <= to);
  const own = num(m.glucose);
  if (own !== null && !pts.some(p => p.min === 0)) pts.push({ min: 0, value: own });
  return pts.sort((a, b) => a.min - b.min);
}
// Abstand zum Startwert ab Essbeginn, beginnt bei 0
export function deltaSeries(m, glucose, start) {
  if (start === null || start === undefined) return [];
  return [{ min: 0, d: 0 }, ...series(m, glucose, 1, 240).map(p => ({ min: p.min, d: p.value - start }))];
}
export function interp(pts, t, key = 'd') {
  if (!pts.length || t < pts[0].min || t > pts.at(-1).min) return null;
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].min === t) return pts[i][key];
    if (pts[i].min > t) { const a = pts[i - 1], b = pts[i]; return a[key] + (b[key] - a[key]) * (t - a.min) / (b.min - a.min); }
  }
  return null;
}
const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
export function medianCurve(curves, step = 30) {
  const out = [];
  for (let t = 0; t <= 240; t += step) { const v = curves.map(c => interp(c, t)).filter(x => x !== null); if (v.length) out.push({ min: t, d: median(v) }); }
  return out;
}

// Ergebnis-Kästchen: grün bis ±20, gelb bis ±50, sonst rot; immer mit Zahl
export function deltaChip(delta) {
  if (delta === null || delta === undefined) return '';
  const a = Math.abs(delta), cls = a <= RULES.okDelta ? 'good' : a <= 50 ? 'mid' : 'bad';
  return `<span class="chip ${cls}">${delta > 0 ? '+' : ''}${fmt(delta)}</span>`;
}

export function sparkline(pts) {
  if (pts.length < 2) return '';
  const lim = Math.max(40, ...pts.map(p => Math.abs(p.d)));
  const x = t => r1(2 + t / 240 * 60), y = d => r1(14 - d / lim * 12);
  return `<svg class="spark" viewBox="0 0 64 28" width="64" height="28" aria-hidden="true"><line x1="2" y1="14" x2="62" y2="14" stroke="#c2c2c2"/><polyline points="${pts.map(p => `${x(p.min)},${y(p.d)}`).join(' ')}" fill="none" stroke="#257de0" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

const X0 = 44, X1 = 318, Y0 = 18, Y1 = 162, T0 = -30, T1 = 240;
const xs = t => r1(X0 + (Math.min(Math.max(t, T0), T1) - T0) / (T1 - T0) * (X1 - X0));
const ticks = (from) => [0, 60, 120, 180, 240].filter(t => t >= from).map(t => `<text x="${xs(t)}" y="200" class="ax" text-anchor="middle">${t ? t / 60 + ' h' : '0'}</text>`).join('');

export function mealCurve(m, pts, gap, acts) {
  const vals = pts.map(p => p.value);
  const lo = Math.floor(Math.min(60, ...vals.map(v => v - 10)) / 20) * 20, hi = Math.ceil(Math.max(200, ...vals.map(v => v + 10)) / 20) * 20;
  const ys = v => r1(Y1 - (v - lo) / (hi - lo) * (Y1 - Y0));
  let s = `<svg viewBox="0 0 330 206" width="100%" role="img" aria-label="Zuckerverlauf von 30 Minuten vor bis 4 Stunden nach dem Essen">`;
  s += `<rect x="${X0}" y="${ys(RULES.high)}" width="${X1 - X0}" height="${r1(ys(RULES.low) - ys(RULES.high))}" fill="#1D9E75" opacity="0.12"/>`;
  s += `<text x="${X0 - 5}" y="${ys(RULES.high) + 4}" class="ax" text-anchor="end">${RULES.high}</text><text x="${X0 - 5}" y="${ys(RULES.low) + 4}" class="ax" text-anchor="end">${RULES.low}</text>`;
  s += `<line x1="${X0}" y1="${Y1}" x2="${X1}" y2="${Y1}" stroke="#c2c2c2"/>${ticks(T0)}`;
  const marker = (t, color, label, row) => { if (!Number.isFinite(t)) return ''; const out = t > T1 || t < T0, x = xs(t); return `<line x1="${x}" y1="${Y0}" x2="${x}" y2="${Y1}" stroke="${color}" stroke-dasharray="3 3"/><text x="${x > 250 ? x - 3 : x + 3}" y="${Y0 + 10 + row * 13}" class="mk" fill="${color}" text-anchor="${x > 250 ? 'end' : 'start'}">${e(label)}${out ? (t > T1 ? ' →' : ' ←') : ''}</text>`; };
  s += marker(0, '#5F5E5A', 'Essen', 0);
  if (gap !== null) s += marker(gap, '#C2481F', gap === 0 ? 'Bolus' : `Bolus ${gap > 0 ? '+' : ''}${gap} min`, 1);
  (m.followUps || []).forEach((f, i) => s += marker(minutes(m.time, f.time), '#6A4CE2', f.kind === 'kh' ? `+${fmt(f.amount)} g KH` : `Korr. ${fmt(f.amount)} IE`, 2 + i));
  acts.forEach(a => {
    const st = minutes(m.time, a.start), en = minutes(m.time, a.end);
    if (!Number.isFinite(st) || !Number.isFinite(en) || en < T0 || st > T1) return;
    const x = xs(st), w = Math.max(4, xs(en) - x);
    s += `<rect x="${x}" y="172" width="${r1(w)}" height="7" rx="3" fill="#7F77DD"/><text x="${r1(x + w / 2)}" y="${x + w / 2 > 280 ? 170 : 170}" class="mk" fill="#534AB7" text-anchor="middle" dy="-1">${e(a.kind)}</text>`;
  });
  if (pts.length >= 2) s += `<polyline points="${pts.map(p => `${xs(p.min)},${ys(p.value)}`).join(' ')}" fill="none" stroke="#257de0" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  s += pts.map(p => `<circle cx="${xs(p.min)}" cy="${ys(p.value)}" r="3.5" fill="#257de0"><title>${p.value} mg/dl</title></circle>`).join('');
  if (pts.length < 2) s += `<text x="${(X0 + X1) / 2}" y="${(Y0 + Y1) / 2 + 20}" class="ax" text-anchor="middle">Noch zu wenig Werte für einen Verlauf</text>`;
  return s + '</svg>';
}

// Überlagerung: dünne Linien je Mahlzeit, dicke Linie = typischer Verlauf (Median)
export function overlay(groups) {
  const all = groups.flatMap(g => [...g.curves.flat(), ...g.median]).map(p => p.d);
  const lo = Math.floor(Math.min(-60, ...all.map(v => v - 10)) / 20) * 20, hi = Math.ceil(Math.max(100, ...all.map(v => v + 10)) / 20) * 20;
  const xt = t => r1(X0 + t / 240 * (X1 - X0)), yt = d => r1(Y1 - (d - lo) / (hi - lo) * (Y1 - Y0));
  let s = `<svg viewBox="0 0 330 206" width="100%" role="img" aria-label="Mehrere Mahlzeiten als Abstand zum Startwert">`;
  for (const v of [lo, 0, hi]) s += `<line x1="${X0}" y1="${yt(v)}" x2="${X1}" y2="${yt(v)}" stroke="${v === 0 ? '#c2c2c2' : '#e7e7e7'}"/><text x="${X0 - 5}" y="${yt(v) + 4}" class="ax" text-anchor="end">${v > 0 ? '+' : ''}${v}</text>`;
  s += [0, 60, 120, 180, 240].map(t => `<text x="${xt(t)}" y="200" class="ax" text-anchor="middle">${t ? t / 60 + ' h' : '0'}</text>`).join('');
  s += `<rect x="${xt(RULES.from)}" y="${yt(RULES.okDelta)}" width="${xt(RULES.to) - xt(RULES.from)}" height="${r1(yt(-RULES.okDelta) - yt(RULES.okDelta))}" fill="#1D9E75" opacity="0.12"/>`;
  const line = (pts, color, w, dash, op) => pts.length < 2 ? '' : `<polyline points="${pts.map(p => `${xt(p.min)},${yt(p.d)}`).join(' ')}" fill="none" stroke="${color}" stroke-width="${w}" ${dash ? `stroke-dasharray="${dash}"` : ''} opacity="${op}" stroke-linejoin="round" stroke-linecap="round"/>`;
  for (const g of groups) s += g.curves.map(c => line(c, g.color, 1, '', 0.4)).join('');
  for (const g of groups) { s += line(g.median, g.color, 3, g.dash, 1); const end = g.median.at(-1); if (end && g.median.length > 1) s += `<text x="${xt(end.min) + 3}" y="${yt(end.d) + 4}" class="mk" fill="${g.color}">${end.d > 0 ? '+' : ''}${Math.round(end.d)}</text>`; }
  return s + '</svg>';
}

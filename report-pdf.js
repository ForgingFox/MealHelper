// Bericht als PDF-Datei (gleicher Inhalt wie die Ansicht "Bericht").
import { PDF, PAGE } from './pdfdoc.js';
import { num, fmt, gapText, RULES } from './logic.js';
import { deltaSeries, medianCurve } from './charts.js';
import { TIR } from './report.js';

const M = 42, W = PAGE.w - 2 * M, BOTTOM = PAGE.h - 46;
const C = { ink: '#14231F', muted: '#4B5D57', line: '#C9D3D0', soft: '#F3F5F4', band: '#DDF1E9', blue: '#257DE0', blueL: '#B9D4F5', orange: '#F47230', orangeL: '#F9CDB4', axis: '#9AA5A1' };
const sign = v => v === null || v === undefined ? '–' : `${v > 0 ? '+' : ''}${fmt(v)}`;
const pct = v => v === null || v === undefined ? '–' : `${Math.round(v)} %`;
const de = k => k.split('-').reverse().join('.');
const title = m => m.name || m.items.map(i => i.name).join(', ') || m.type;
function photoBytes(p) {
  if (typeof p !== 'string' || !p.startsWith('data:image/jpeg;base64,')) return null;
  try { return Uint8Array.from(atob(p.slice(23)), c => c.charCodeAt(0)); } catch { return null; }
}

export function reportPdf(R, all, { full = false, photos = false, measure } = {}) {
  const pdf = new PDF(measure);
  let y = M;
  const ensure = h => { if (y + h > BOTTOM) { pdf.addPage(); y = M; return true; } return false; };
  const para = (t, { size = 9, color = C.muted, bold = false, gap = 3 } = {}) => {
    for (const l of pdf.wrap(t, W, size, bold)) { ensure(size + 3); pdf.text(M, y + size, l, { size, color, bold }); y += size + 3; }
    y += gap;
  };
  const h2 = t => { ensure(40); y += 8; pdf.text(M, y + 13, t, { size: 13, bold: true }); y += 19; pdf.line(M, y, M + W, y, { color: C.line, width: 0.7 }); y += 7; };
  const h3 = t => { ensure(30); pdf.text(M, y + 11, t, { size: 11, bold: true }); y += 16; };

  // Tabelle mit Umbruch je Zelle, Kopfzeile wird auf neuer Seite wiederholt
  function table(cols, rows, { size = 8.5, head = true, x0 = M, width = W, minRow = 0, cellDraw = null } = {}) {
    const total = cols.reduce((s, c) => s + c.w, 0), xs = []; let acc = x0;
    for (const c of cols) { xs.push(acc); acc += c.w / total * width; }
    const cw = i => cols[i].w / total * width - 6, lh = size + 2.6;
    const header = () => { if (!head) return; pdf.rect(x0, y, width, lh + 4, { fill: C.soft }); cols.forEach((c, i) => pdf.text(c.align === 'right' ? xs[i] + cw(i) + 3 : xs[i] + 3, y + size + 1.5, c.label, { size: size - 0.5, bold: true, color: C.muted, align: c.align === 'right' ? 'right' : 'left' })); y += lh + 6; };
    header();
    for (const row of rows) {
      const cells = row.map((v, i) => typeof v === 'object' && v !== null && !Array.isArray(v) ? v : { t: v });
      const lines = cells.map((c, i) => c.img ? [] : [].concat(c.t ?? '').flatMap((t, k) => pdf.wrap(String(t), cw(i), size, !!c.bold && k === 0)));
      const h = Math.max(minRow, ...lines.map(l => l.length * lh)) + 4;
      if (ensure(h)) header();
      cells.forEach((c, i) => {
        if (c.img) { pdf.image(c.img, xs[i] + 1, y + 1, cw(i) + 4, minRow - 4, { fit: true }); return; }
        lines[i].forEach((l, k) => pdf.text(cols[i].align === 'right' ? xs[i] + cw(i) + 3 : xs[i] + 3, y + size + 1 + k * lh, l, { size, bold: !!c.bold && k === 0, color: k > 0 && c.sub ? C.muted : c.color || C.ink, align: cols[i].align === 'right' ? 'right' : 'left' }));
      });
      y += h; pdf.line(x0, y - 1.5, x0 + width, y - 1.5, { color: '#E3E9E7', width: 0.5 });
    }
    y += 4;
  }
  const kv = (rows, opt = {}) => table([{ label: '', w: 62 }, { label: '', w: 38, align: 'right' }], rows.map(([k, v, b]) => [k, { t: v, bold: b }]), { head: false, size: 9, ...opt });

  // Überlagerung: Abstand zum Startwert, dünn je Mahlzeit, dick der typische Verlauf
  function overlay(x, top, w, h, groups) {
    const all = groups.flatMap(g => [...g.curves.flat(), ...g.median]).map(p => p.d);
    const lo = Math.floor(Math.min(-60, ...all.map(v => v - 10)) / 20) * 20, hi = Math.ceil(Math.max(100, ...all.map(v => v + 10)) / 20) * 20;
    const X0 = x + 26, X1 = x + w - 18, Y0 = top + 4, Y1 = top + h - 16;
    const xt = t => X0 + t / 240 * (X1 - X0), yt = d => Y1 - (d - lo) / (hi - lo) * (Y1 - Y0);
    pdf.rect(xt(RULES.from), yt(RULES.okDelta), xt(RULES.to) - xt(RULES.from), yt(-RULES.okDelta) - yt(RULES.okDelta), { fill: C.band });
    for (const v of [lo, 0, hi]) { pdf.line(X0, yt(v), X1, yt(v), { color: v === 0 ? C.axis : '#E3E9E7', width: v === 0 ? 0.8 : 0.5 }); pdf.text(X0 - 4, yt(v) + 3, (v > 0 ? '+' : '') + v, { size: 7, color: C.muted, align: 'right' }); }
    for (const t of [0, 60, 120, 180, 240]) pdf.text(xt(t), Y1 + 11, t ? t / 60 + ' h' : '0', { size: 7, color: C.muted, align: 'center' });
    const P = c => c.map(p => [xt(p.min), yt(p.d)]);
    for (const g of groups) for (const c of g.curves) pdf.polyline(P(c), { color: g.light, width: 0.6 });
    for (const g of groups) { if (g.median.length < 2) continue; pdf.polyline(P(g.median), { color: g.color, width: 2, dash: g.dash }); const e = g.median.at(-1); pdf.text(xt(e.min) + 3, yt(e.d) + 3, (e.d > 0 ? '+' : '') + Math.round(e.d), { size: 7.5, bold: true, color: g.color }); }
  }

  // ---------- Inhalt ----------
  const S = R.summary, B = R.bolus;
  pdf.text(M, y + 18, `MealHelper · ${full ? 'Ausführlicher Bericht' : 'Bericht'}`, { size: 18, bold: true }); y += 26;
  para(`${de(R.from)} bis ${de(R.to)} · erstellt am ${new Date().toLocaleDateString('de-DE')} · Zucker in mg/dl, 1 KE = 10 g KH`, { size: 10, color: C.ink, gap: 1 });
  para('Selbst erfasste Daten. Hinweise zur Besprechung mit dem Diabetesteam, keine Therapieempfehlung.', { size: 8.5 });
  if (!S.meals) para('Im gewählten Zeitraum sind keine Mahlzeiten erfasst.', { size: 10, color: C.ink });

  h2('Zusammenfassung');
  const kpi = [[`${S.meals}`, `Mahlzeiten an ${S.days} Tagen`], [S.khPerDay === null ? '–' : `${fmt(S.khPerDay)} g`, `KH je Tag (${S.khPerDay === null ? '–' : fmt(S.khPerDay / 10)} KE)`], [`${S.evaluable}`, 'auswertbar für den KE-Faktor']];
  ensure(48); const bw = (W - 16) / 3;
  kpi.forEach(([v, l], i) => { const x = M + i * (bw + 8); pdf.rect(x, y, bw, 40, { fill: C.soft }); pdf.text(x + 8, y + 19, v, { size: 15, bold: true }); pdf.text(x + 8, y + 32, l, { size: 8, color: C.muted }); });
  y += 50;
  if (S.byType.length) table([{ label: 'Tageszeit', w: 34 }, { label: 'Mahlzeiten', w: 22, align: 'right' }, { label: 'KH im Mittel', w: 44, align: 'right' }], S.byType.map(x => [x.type, String(x.n), `${fmt(x.kh)} g (${fmt(x.kh / 10)} KE)`]), { size: 9 });
  h3('Zuckerwerte');
  if (S.glu.n) kv([
    ['Anzahl Werte', `${S.glu.n}${S.glu.sensor ? ` (davon ${S.glu.sensor} aus Sensor-Export)` : ' (einzeln erfasst, kein durchgehender Verlauf)'}`],
    ['Mittelwert', `${Math.round(S.glu.mean)} mg/dl${S.glu.sd !== null ? ` (Streuung ± ${Math.round(S.glu.sd)})` : ''}`],
    [`Unter ${TIR.low} · ${TIR.low}–${TIR.high} · über ${TIR.high} mg/dl`, `${pct(S.glu.low)} · ${pct(S.glu.inRange)} · ${pct(S.glu.high)}`]]);
  else para('Keine Zuckerwerte im Zeitraum.');
  if (Object.keys(S.acts).length) { h3('Aktivitäten'); table([{ label: 'Art', w: 50 }, { label: 'Anzahl', w: 25, align: 'right' }, { label: 'Stunden', w: 25, align: 'right' }], Object.entries(S.acts).map(([k, v]) => [k, String(v.n), fmt(v.hours)]), { size: 9 }); }

  h2('Bolus-Zeitpunkt');
  kv([
    [`Pünktlich (${RULES.bolusBefore} min vor bis ${RULES.bolusAfter} min nach Essbeginn)`, pct(B.punctual)],
    [`Später als ${RULES.bolusAfter} min nach Essbeginn`, pct(B.late)],
    [`Früher als ${RULES.bolusBefore} min vorher`, pct(B.early)],
    ['Nicht erfasst', pct(B.missing)],
    ['Mittlerer Abstand', B.meanGap === null ? '–' : gapText(Math.round(B.meanGap))],
    ...B.groups.map(g => [`Differenz nach 2–4 h: ${g.label}`, g.n ? `${sign(g.delta)} mg/dl (${g.n} Mahlzeiten)` : '–'])]);

  pdf.addPage(); y = M;
  h2('KE-Faktor nach Tageszeit');
  para(`Differenz = Zuckerwert 2–4 h nach dem Essen minus Startwert. Ziel: höchstens ±${RULES.okDelta} mg/dl. Darüber: Faktor eher zu schwach, darunter: eher zu stark. Geschätzte KH zählen halb. Diagramm: blau = Bolus vor/zum Essen, orange gestrichelt = Bolus danach, grün = Zielbereich.`, { size: 8.5 });
  const curves = rs => rs.map(r => deltaSeries(r.m, all.glucose, r.ev.start)).filter(c => c.length > 1);
  for (const f of R.factor) {
    const groups = [{ curves: curves(f.rows), color: C.blue, light: C.blueL, dash: null }, { curves: curves(f.lateRows), color: C.orange, light: C.orangeL, dash: [4, 2.5] }].map(g => ({ ...g, median: medianCurve(g.curves) }));
    const hasChart = groups.some(g => g.curves.length);
    ensure(160); const top = y;
    pdf.rect(M, top, W, 150, { stroke: C.line, width: 0.7 });
    y = top + 8; pdf.text(M + 10, y + 11, f.type, { size: 11.5, bold: true }); y += 18;
    const rows = [['Auswertbare Mahlzeiten', `${f.n}${f.estimated ? ` (${f.estimated} geschätzt)` : ''}`], ['Mittlere Differenz 2–4 h', `${sign(f.delta)} mg/dl`, true], ['Hinweis', f.tendency, true]];
    if (f.ieN) rows.push([`Insulin je KE (Mittel aus ${f.ieN})`, `${fmt(f.ieProKe)} IE`]);
    if (f.lateN) rows.push(['Vergleich Bolus danach', `${f.lateN} × ${sign(f.lateDelta)} mg/dl`]);
    kv(rows, { x0: M + 10, width: hasChart ? W * 0.5 - 14 : W - 20, size: 8.5 });
    if (hasChart) overlay(M + W * 0.5, top + 10, W * 0.5 - 8, 132, groups);
    y = top + 160;
  }

  if (full) {
    pdf.addPage(); y = M;
    h2('Alle Mahlzeiten');
    const withPhoto = photos && R.rows.some(r => photoBytes(r.m.photo));
    const cols = [...(withPhoto ? [{ label: '', w: 9 }] : []), { label: 'Datum', w: 11 }, { label: 'Mahlzeit', w: 24 }, { label: 'KH', w: 7, align: 'right' }, { label: 'Bolus', w: 10, align: 'right' }, { label: 'Start', w: 7, align: 'right' }, { label: '2–4 h', w: 7, align: 'right' }, { label: 'Diff.', w: 7, align: 'right' }, { label: 'Auswertbar', w: 22 }];
    table(cols, R.rows.map(({ m, kh, ev }) => {
      const img = withPhoto ? photoBytes(m.photo) : null;
      return [...(withPhoto ? [img ? { img } : ''] : []),
        { t: [m.time.slice(8, 10) + '.' + m.time.slice(5, 7) + '.', m.time.slice(11, 16)], sub: true },
        { t: [title(m), `${m.type} · ${m.certainty}`], sub: true },
        `${fmt(kh)} g`,
        { t: [ev.gap === null ? (m.bolusPending ? 'offen' : '–') : `${ev.gap > 0 ? '+' : ''}${ev.gap} min`, ...(num(m.bolusUnits) !== null ? [`${fmt(num(m.bolusUnits))} IE`] : [])], sub: true },
        String(ev.start ?? '–'), String(ev.after.length ? ev.after.at(-1).value : '–'), sign(ev.delta),
        ev.ok ? 'ja' + (ev.group === 'nach' ? ' (Bolus danach)' : '') : ev.reasons.join(', ')];
    }), { size: 7.5, minRow: withPhoto ? 34 : 0 });
  }

  const total = pdf.pages.length;
  pdf.pages.forEach((ops, i) => { pdf.cur = ops; pdf.text(PAGE.w - M, PAGE.h - 24, `MealHelper · ${de(R.from)}–${de(R.to)} · Seite ${i + 1} von ${total}`, { size: 7.5, color: C.muted, align: 'right' }); });
  return pdf.output({ title: `MealHelper Bericht ${de(R.from)} bis ${de(R.to)}` });
}

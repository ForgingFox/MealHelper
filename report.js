// Berichte: Kennzahlen für einen Zeitraum und CSV-Export. Reine Funktionen, ohne Bildschirm.
import { num, fmt, mealKh, itemKh, evaluate, minutes, RULES, GROUPS, weight, actKind, actLevel } from './logic.js';

export const TIR = { low: 70, high: 180 };           // üblicher Zielbereich für Zuckerwerte
export const MEAL_TYPES = ['Frühstück', 'Mittag', 'Abend', 'Snack'];
const inRange = (t, from, to) => t.slice(0, 10) >= from && t.slice(0, 10) <= to;
const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
const wmean = (vals, ws) => { const w = ws.reduce((s, x) => s + x, 0); return w ? vals.reduce((s, v, i) => s + v * ws[i], 0) / w : null; };
const share = (n, total) => total ? n / total * 100 : null;

// Tendenz in Worten, bewusst als Hinweis formuliert
export function tendency(delta, n) {
  if (delta === null || !n) return 'keine auswertbaren Mahlzeiten';
  const t = Math.abs(delta) <= RULES.okDelta ? 'passt' : delta > 0 ? 'eher zu schwach' : 'eher zu stark';
  return n < 5 ? `${t} (wenige Daten)` : t;
}

export function buildReport(all, from, to) {
  const meals = all.meals.filter(m => inRange(m.time, from, to)).sort((a, b) => a.time.localeCompare(b.time));
  const glucose = all.glucose.filter(g => inRange(g.time, from, to));
  const acts = all.acts.filter(a => inRange(a.start, from, to));
  const rows = meals.map(m => ({ m, kh: mealKh(m), ev: evaluate(m, all.meals, all.glucose, all.acts) }));

  const mealDays = new Set(meals.map(m => m.time.slice(0, 10)));
  const totalKh = rows.reduce((s, r) => s + r.kh, 0);
  const byType = MEAL_TYPES.map(type => { const rs = rows.filter(r => r.m.type === type); return { type, n: rs.length, kh: mean(rs.map(r => r.kh)) }; }).filter(x => x.n);

  const vals = glucose.map(g => g.value);
  const sd = vals.length > 1 ? Math.sqrt(vals.reduce((s, v) => s + (v - mean(vals)) ** 2, 0) / (vals.length - 1)) : null;
  const glu = { n: vals.length, mean: mean(vals), sd, low: share(vals.filter(v => v < TIR.low).length, vals.length), inRange: share(vals.filter(v => v >= TIR.low && v <= TIR.high).length, vals.length), high: share(vals.filter(v => v > TIR.high).length, vals.length), sensor: glucose.filter(g => g.source === 'Import').length };

  const actSum = {};
  for (const a of acts) { const k = actKind(a.kind); (actSum[k] ||= { n: 0, hours: 0 }); actSum[k].n++; actSum[k].hours += Math.max(0, minutes(a.start, a.end)) / 60; }

  const withBolus = rows.filter(r => r.m.bolusTime), gaps = withBolus.map(r => minutes(r.m.time, r.m.bolusTime));
  const bolus = {
    n: rows.length, recorded: withBolus.length,
    punctual: share(gaps.filter(g => g >= -RULES.bolusBefore && g <= RULES.bolusAfter).length, rows.length),
    late: share(gaps.filter(g => g > RULES.bolusAfter).length, rows.length),
    early: share(gaps.filter(g => g < -RULES.bolusBefore).length, rows.length),
    missing: share(rows.length - withBolus.length, rows.length),
    meanGap: mean(gaps),
    groups: Object.keys(GROUPS).map(k => { const rs = rows.filter(r => r.ev.group === k); return { k, label: GROUPS[k], n: rs.length, delta: wmean(rs.map(r => r.ev.delta), rs.map(r => r.ev.weight)) }; })
  };

  const factor = MEAL_TYPES.map(type => {
    const rs = rows.filter(r => r.m.type === type && r.ev.ok && r.ev.group === 'vor');
    const late = rows.filter(r => r.m.type === type && r.ev.ok && r.ev.group === 'nach');
    const ie = rs.filter(r => num(r.m.bolusUnits) !== null && r.kh > 0).map(r => num(r.m.bolusUnits) / (r.kh / 10));
    const delta = wmean(rs.map(r => r.ev.delta), rs.map(r => r.ev.weight));
    return { type, n: rs.length, final: rs.filter(r => !r.ev.provisional).length, estimated: rs.filter(r => r.ev.weight < 1).length, delta, tendency: tendency(delta, rs.length), ieProKe: mean(ie), ieN: ie.length, lateN: late.length, lateDelta: wmean(late.map(r => r.ev.delta), late.map(r => r.ev.weight)), rows: rs, lateRows: late };
  }).filter(f => rows.some(r => r.m.type === f.type));

  return {
    from, to, rows, glucose, acts,
    summary: { days: mealDays.size, meals: rows.length, totalKh, khPerDay: mealDays.size ? totalKh / mealDays.size : null, byType, glu, acts: actSum, evaluable: rows.filter(r => r.ev.ok).length },
    bolus, factor
  };
}

// ---------- CSV für Excel (Semikolon, Dezimalkomma, UTF-8 mit BOM) ----------
const cell = v => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 100) / 100).replace('.', ',') : '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // Schutz vor Formeln in Tabellenprogrammen
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (head, lines) => '﻿' + [head, ...lines].map(l => l.map(cell).join(';')).join('\r\n') + '\r\n';
const d = t => t ? t.slice(8, 10) + '.' + t.slice(5, 7) + '.' + t.slice(0, 4) : '';
const hm = t => t ? t.slice(11, 16) : '';

export function mealsCsv(rep) {
  return csv(['Datum', 'Uhrzeit', 'Art', 'Bezeichnung', 'Lebensmittel', 'KH (g)', 'KE', 'Ermittlung', 'Fett/Eiweiß', 'Bolus um', 'Abstand Bolus (min)', 'Bolus (IE)', 'Startwert (mg/dl)', 'Letzter Wert 2–4 h (mg/dl)', 'Differenz (mg/dl)', 'Auswertbar', 'Gruppe', 'Gewichtung', 'Gründe', 'Einflüsse', 'Nachträge', 'Notiz'],
    rep.rows.map(({ m, kh, ev }) => [d(m.time), hm(m.time), m.type, m.name, m.items.map(i => `${i.name} ${fmt(i.amount)}${i.mode === 'portion' ? ' × ' + i.portion.name : ' g'} = ${fmt(itemKh(i))} g KH`).join(' | '), kh, kh / 10, m.certainty, m.fatProtein,
      m.bolusTime ? d(m.bolusTime) + ' ' + hm(m.bolusTime) : (m.bolusPending ? 'offen' : ''), ev.gap, num(m.bolusUnits), ev.start, ev.after.length ? ev.after.at(-1).value : null, ev.delta,
      ev.ok ? 'ja' : 'nein', ev.group ? GROUPS[ev.group] : '', ev.ok ? ev.weight : null, ev.reasons.join(', '), (m.context || []).join(', '),
      (m.followUps || []).map(f => `${hm(f.time)} ${f.kind === 'kh' ? fmt(f.amount) + ' g KH' : 'Korrektur ' + fmt(f.amount) + ' IE'}`).join(' | '), m.note]));
}
export function valuesCsv(rep) {
  const lines = [
    ...rep.glucose.map(g => ({ t: g.time, l: ['Zucker', d(g.time), hm(g.time), '', g.value, g.source, '', g.note] })),
    ...rep.acts.map(a => ({ t: a.start, l: ['Aktivität', d(a.start), hm(a.start), d(a.end) + ' ' + hm(a.end), null, actKind(a.kind), actLevel(a.intensity), a.note] }))
  ].sort((a, b) => a.t.localeCompare(b.t)).map(x => x.l);
  return csv(['Typ', 'Datum', 'Uhrzeit', 'Ende', 'Wert (mg/dl)', 'Quelle / Art', 'Intensität', 'Notiz'], lines);
}

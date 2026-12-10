// Reine Rechen- und Umwandlungsfunktionen
export function num(v) {                      // "1,5" -> 1.5, leer/ungültig -> null
  if (v === null || v === undefined) return null;
  const s = String(v).trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(s)) return null;
  return Number(s);
}
export const fmt = v => v === null || v === undefined ? '–' : String(Math.round(v * 10) / 10).replace('.', ',');
export const itemGrams = i => i.mode === 'portion' ? i.amount * i.portion.grams : i.amount;
export const itemKh = i => itemGrams(i) * i.per100 / 100;
export const mealKh = m => m.items.reduce((s, i) => s + itemKh(i), 0) + (num(m.extraKh) || 0);
export const ke = kh => kh / 10;
export const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const localInput = d => `${dayKey(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

// Open-Food-Facts-Antwort -> Lebensmittel. Fehlende Werte bleiben leer (nie 0).
export function fromOFF(code, p) {
  const n = p.nutriments || {};
  const val = k => { const v = Number(n[k]); return n[k] === undefined || n[k] === '' || !isFinite(v) ? null : v; };
  const sq = Number(p.serving_quantity);
  const unit = p.serving_quantity_unit;
  return {
    barcode: code,
    name: [p.product_name_de || p.product_name, p.brands].filter(Boolean).join(' – '),
    kh: val('carbohydrates_100g'), sugar: val('sugars_100g'), fiber: val('fiber_100g'),
    fat: val('fat_100g'), protein: val('proteins_100g'), kcal: val('energy-kcal_100g'),
    portions: sq > 0 && (!unit || unit === 'g') ? [{ name: 'Portion', grams: sq }] : [],
    source: 'Open Food Facts'
  };
}

// ---------- Prüfung: taugt eine Mahlzeit für die Bewertung des KE-Faktors? ----------
export const minutes = (a, b) => Math.round((new Date(b) - new Date(a)) / 60000);
// Mit dem Nutzer abgestimmte Werte (03.12.2026)
export const RULES = { okDelta: 20, bolusBefore: 15, bolusAfter: 15, startWindow: 30, from: 120, to: 240, otherMeal: 180, actBefore: 60, low: 80, high: 160 };
export const gapText = g => g === null ? '' : g === 0 ? 'Bolus zum Essen' : g < 0 ? `Bolus ${-g} min vor dem Essen` : `Bolus ${g} min nach dem Essen`;
// Alte Einträge auf die neuen Bezeichnungen abbilden
export const actKind = k => ({ 'leicht aktiv': 'Leichte Aktivität' }[k] || k);
export const actLevel = i => ({ leicht: 'niedrig', stark: 'hoch' }[i] || i);
// Krankheit und Stress sind äußere Einflüsse, sonst zählt nur hohe Intensität
export const actRelevant = a => ['Krankheit', 'Stress'].includes(actKind(a.kind)) || actLevel(a.intensity) === 'hoch';
export const weight = m => m.certainty === 'geschätzt' ? 0.5 : 1;
export const GROUPS = { vor: 'Bolus vor oder zum Essen', nach: 'Bolus nach dem Essen' };

export function evaluate(m, meals, glucose, acts) {
  const R = RULES, reasons = [];
  const gap = m.bolusTime ? minutes(m.time, m.bolusTime) : null;
  let group = null;
  if (gap === null) reasons.push('Bolus-Zeitpunkt fehlt');
  else if (gap < -R.bolusBefore) reasons.push(gapText(gap));
  else group = gap <= R.bolusAfter ? 'vor' : 'nach';
  for (const f of m.followUps || []) reasons.push(f.kind === 'kh' ? `${fmt(f.amount)} g KH nachgegessen` : `Korrektur ${fmt(f.amount)} IE`);
  for (const c of m.context || []) reasons.push(c);
  const byTime = (a, b) => a.time.localeCompare(b.time);
  const before = glucose.filter(g => { const d = minutes(g.time, m.time); return d >= 0 && d <= R.startWindow; }).sort(byTime).at(-1);
  const start = num(m.glucose) ?? before?.value ?? null;
  if (start === null) reasons.push('Startwert fehlt');
  else if (start < R.low || start > R.high) reasons.push(`Startwert ${start} mg/dl außerhalb ${R.low}–${R.high}`);
  const window = glucose.filter(g => { const d = minutes(m.time, g.time); return d >= R.from && d <= R.to; }).sort(byTime);
  const after = window.map(g => ({ min: minutes(m.time, g.time), value: g.value }));
  if (!after.length) reasons.push('Kein Wert 2–4 h danach');
  const next = meals.filter(o => o.id !== m.id && minutes(m.time, o.time) > 0 && minutes(m.time, o.time) < R.otherMeal).sort(byTime)[0];
  if (next) reasons.push(`Weitere Mahlzeit nach ${fmt(minutes(m.time, next.time) / 60)} h`);
  for (const a of acts) {
    const s = minutes(m.time, a.start), e = minutes(m.time, a.end || a.start);
    if (actRelevant(a) && s < R.to && e > -R.actBefore) reasons.push(`${actKind(a.kind)} (${actLevel(a.intensity)})`);
  }
  const delta = start !== null && after.length ? after.at(-1).value - start : null;
  const ok = !reasons.length;
  // Vorläufig, solange der Verlauf nur aus Handwerten besteht (Import aus dem Export fehlt)
  const provisional = ok && !window.some(g => g.source === 'Import');
  return { gap, group: ok ? group : null, start, after, delta, reasons, ok, provisional, weight: weight(m) };
}

// Zusammenfassung je Gruppe; geschätzte KH zählen halb
export function summarize(results) {
  const out = {};
  for (const k of Object.keys(GROUPS)) {
    const rs = results.filter(r => r.ev.group === k);
    const w = rs.reduce((s, r) => s + r.ev.weight, 0);
    out[k] = { n: rs.length, final: rs.filter(r => !r.ev.provisional).length, mean: w ? rs.reduce((s, r) => s + r.ev.delta * r.ev.weight, 0) / w : null, items: rs };
  }
  return out;
}

// ---------- Dokumentation und Spielelemente (belohnt wird Dokumentation, nie der Zuckerwert) ----------
export const TARGET = 10; // auswertbare Mahlzeiten je Tageszeit
export function quality(m, glucose) {
  const ev = evaluate(m, [], glucose, []);
  const parts = [['Foto', !!m.photo], ['KH gewogen oder Packung', m.certainty !== 'geschätzt'], ['Bolus-Zeitpunkt', !!m.bolusTime], ['Startwert', ev.start !== null], ['Wert 2–4 h danach', ev.after.length > 0]];
  return { done: parts.filter(p => p[1]).length, total: parts.length, missing: parts.filter(p => !p[1]).map(p => p[0]) };
}
const complete = (m, glucose) => { const q = quality(m, glucose); return !q.missing.some(x => x !== 'Foto' && x !== 'KH gewogen oder Packung'); };
export function streaks(meals, glucose, now = new Date()) {
  const sorted = [...meals].sort((a, b) => b.time.localeCompare(a.time));
  let punctual = 0;
  for (const m of sorted) {
    if (!m.bolusTime) { if (m.bolusPending && minutes(m.time, now) < 180) continue; break; }
    const g = minutes(m.time, m.bolusTime);
    if (g < -RULES.bolusBefore || g > RULES.bolusAfter) break;
    punctual++;
  }
  const byDay = {};
  for (const m of meals) (byDay[m.time.slice(0, 10)] ||= []).push(m);
  let days = 0;
  const d = new Date(now);
  const key = x => dayKey(x);
  const ok = k => byDay[k] && byDay[k].every(m => complete(m, glucose));
  if (!ok(key(d))) d.setDate(d.getDate() - 1); // heute zählt erst, wenn vollständig
  while (ok(key(d))) { days++; d.setDate(d.getDate() - 1); }
  return { punctual, days };
}
export function progress(meals, glucose, acts) {
  const out = {};
  for (const t of ['Frühstück', 'Mittag', 'Abend']) out[t] = meals.filter(m => m.type === t && evaluate(m, meals, glucose, acts).ok).length;
  return out;
}
export function reminders(meals, glucose, now = new Date()) {
  const out = [];
  for (const m of meals) {
    const age = minutes(m.time, now);
    if (age < 0 || age > 24 * 60) continue;
    if (!m.bolusTime && m.bolusPending) out.push({ kind: 'bolus', m });
    else if (age >= RULES.from && age <= RULES.to + 120 && !evaluate(m, [], glucose, []).after.length) out.push({ kind: 'nach', m });
  }
  return out;
}

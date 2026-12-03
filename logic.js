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

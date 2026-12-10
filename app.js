import { num, fmt, itemKh, mealKh, ke, dayKey, localInput, fromOFF, evaluate, minutes, gapText, RULES, GROUPS, summarize, actKind, actLevel, quality, streaks, progress, reminders, TARGET } from './logic.js';
import * as db from './db.js';
import * as push from './push.js';
import { buildReport, mealsCsv, valuesCsv, TIR } from './report.js';
import { reportPdf } from './report-pdf.js';
import { series, deltaSeries, medianCurve, deltaChip, sparkline, mealCurve, overlay } from './charts.js';

const view = document.getElementById('view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const go = h => { if (location.hash === h) render(); else location.hash = h; };
const $ = s => view.querySelector(s);
const on = (s, ev, fn) => view.querySelectorAll(s).forEach(el => el.addEventListener(ev, e => fn(e, el)));
const safePhoto = p => typeof p === 'string' && p.startsWith('data:image/') ? esc(p) : '';

let draft = null;        // Mahlzeit in Bearbeitung
let foodDraft = null;    // Lebensmittel in Bearbeitung
let pickForMeal = false; // Lebensmittelliste dient zur Auswahl
let stopScan = null;

const TYPES = ['Frühstück', 'Mittag', 'Abend', 'Snack'];
const SOURCES = ['gewogen', 'Packung', 'geschätzt'];
const FATS = ['wenig', 'mittel', 'viel'];
const CONTEXT = ['Sport', 'Krankheit', 'Stress', 'Alkohol', 'Zyklus'];

function newMeal(base) {
  const now = new Date(), h = now.getHours();
  const type = h < 11 ? 'Frühstück' : h < 15 ? 'Mittag' : h >= 17 && h < 22 ? 'Abend' : 'Snack';
  const m = { id: uid(), name: '', type, time: localInput(now), items: [], extraKh: '', certainty: 'geschätzt', fatProtein: '', glucose: '', context: [], note: '', photo: '', bolusTime: '', bolusUnits: '', followUps: [] };
  if (base) Object.assign(m, { name: base.name, items: structuredClone(base.items), extraKh: base.extraKh, fatProtein: base.fatProtein, certainty: base.certainty });
  return prep(m);
}
// Felder nur für das Formular, werden beim Speichern entfernt
function prep(m, editing = false) {
  return Object.assign(m, { editing, bzBefore: '', bolusMode: editing ? (m.bolusTime ? 'given' : 'later') : '', act: { on: false, kind: 'Sport', intensity: 'mittel', end: '' } });
}
const hm = t => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const title = m => m.name || m.items.map(i => i.name).join(', ') || m.type;
const mealRow = (m, sig = '') => `<a class="meal" href="#detail/${esc(m.id)}">
  ${safePhoto(m.photo) ? `<img class="thumb" src="${safePhoto(m.photo)}" alt="">` : '<span class="thumb"></span>'}
  <span class="grow"><strong>${esc(title(m))}</strong><br><span class="muted">${esc(m.type)} · ${esc(new Date(m.time).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }))} ${esc(hm(m.time))}</span></span>
  <span class="right"><strong>${fmt(mealKh(m))} g</strong>${sig}</span></a>`;
async function loadAll() { const [meals, glucose, acts] = await Promise.all([db.all('meals'), db.all('glucose'), db.all('activity')]); return { meals, glucose, acts }; }
function signal(m, A) {
  const ev = evaluate(m, A.meals, A.glucose, A.acts);
  return `<span class="sig">${sparkline(deltaSeries(m, A.glucose, ev.start))}${deltaChip(ev.delta)}${ev.ok ? '<span class="okmark" title="auswertbar">✓</span>' : ''}</span>`;
}
const sortedMeals = async () => (await db.all('meals')).sort((a, b) => b.time.localeCompare(a.time));
const chips = (group, list, sel) => `<div class="chips">${list.map(v => `<button type="button" data-${group}="${v}" aria-pressed="${Array.isArray(sel) ? sel.includes(v) : sel === v}">${v}</button>`).join('')}</div>`;

// ---------- Ansichten ----------
const bzRow = g => `<a class="meal" href="#bz/${esc(g.id)}"><span class="thumb bz">${esc(g.value)}</span>
  <span class="grow"><strong>Zucker ${esc(g.value)} mg/dl</strong><br><span class="muted">${esc(new Date(g.time).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }))} · ${esc(g.source)}${g.note ? ' · ' + esc(g.note) : ''}</span></span></a>`;

async function heute() {
  const today = dayKey(new Date());
  const A = await loadAll();
  const meals = (await sortedMeals()).filter(m => m.time.startsWith(today));
  const bz = (await db.all('glucose')).filter(g => g.time.startsWith(today));
  const acts = (await db.all('activity')).filter(a => a.start.startsWith(today));
  const kh = meals.reduce((s, m) => s + mealKh(m), 0);
  const line = [...meals.map(m => ({ t: m.time, html: mealRow(m, signal(m, A)) })), ...bz.map(g => ({ t: g.time, html: bzRow(g) })), ...acts.map(a => ({ t: a.start, html: actRow(a) }))].sort((a, b) => a.t.localeCompare(b.t));
  view.innerHTML = `<div class="muted">${new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</div><h1>Heute</h1>
    <div class="card"><div class="row"><div><div class="big" id="daykh">${fmt(kh)} g</div><div class="muted">Kohlenhydrate</div></div><div><div class="big">${fmt(ke(kh))}</div><div class="muted">KE</div></div><div><div class="big">${meals.length}</div><div class="muted">Mahlzeiten</div></div></div></div>
    ${reminders(A.meals, A.glucose).map(r => `<a class="remind" href="${r.kind === 'bolus' ? `#detail/${esc(r.m.id)}` : '#bz'}"><span>${r.kind === 'bolus' ? 'Bolus für' : '2-h-Wert für'} ${esc(title(r.m))} ${r.kind === 'bolus' ? 'noch eintragen' : 'fehlt'}</span><strong>Eintragen</strong></a>`).join('')}
    ${line.map(x => x.html).join('') || '<p class="muted">Noch nichts erfasst. Neuer Eintrag über das Plus unten.</p>'}
    ${gameCard(A)}
    ${draft ? '<a class="btn" href="#erfassen">Offenen Entwurf fortsetzen</a>' : ''}`;

}

function gameCard(A) {
  if (!A.meals.length) return '';
  const st = streaks(A.meals, A.glucose), pr = progress(A.meals, A.glucose, A.acts);
  return `<div class="card"><div class="two">
      <div class="stat"><span class="muted">Vollständig</span><strong>${st.days} ${st.days === 1 ? 'Tag' : 'Tage'}</strong></div>
      <div class="stat"><span class="muted">Bolus pünktlich</span><strong>${st.punctual} in Folge</strong></div></div>
    <div class="muted">Auf dem Weg zur Auswertung</div>
    ${Object.entries(pr).map(([t, n]) => `<div class="prog"><div class="row"><span>${t}</span><span>${Math.min(n, TARGET)} / ${TARGET}${n >= TARGET ? ' · bereit' : ''}</span></div><div class="bar"><i style="width:${Math.min(100, n / TARGET * 100)}%"></i></div></div>`).join('')}
    <div class="muted">Vollständig = jede Mahlzeit mit Bolus-Zeit, Startwert und Wert nach 2–4 h. Belohnt wird die Dokumentation, nie der Zuckerwert.</div></div>`;
}

const actRow = a => `<a class="meal" href="#akt/${esc(a.id)}"><span class="thumb bz">${esc(actKind(a.kind).slice(0, 2))}</span>
  <span class="grow"><strong>${esc(actKind(a.kind))} · ${esc(actLevel(a.intensity))}</strong><br><span class="muted">${esc(hm(a.start))}–${esc(hm(a.end))}${a.note ? ' · ' + esc(a.note) : ''}</span></span></a>`;

const ACT_KINDS = ['Leichte Aktivität', 'Arbeit', 'Sport', 'Krankheit', 'Stress'], INTENS = ['niedrig', 'mittel', 'hoch'];
async function akt(id) {
  const old = id ? await db.get('activity', id) : null;
  if (id && !old) return go('#heute');
  const now = new Date();
  const a = old ? { ...old, kind: actKind(old.kind), intensity: actLevel(old.intensity) } : { id: uid(), kind: 'Sport', intensity: 'mittel', start: localInput(now), end: localInput(new Date(+now + 3600000)), note: '' };
  view.innerHTML = `<a href="#heute">‹ Zurück</a><h1>Aktivität</h1>
    ${chips('kind', ACT_KINDS, a.kind)}<div class="muted">Intensität</div>${chips('intensity', INTENS, a.intensity)}
    <div class="two"><label>Beginn<input type="datetime-local" id="start" value="${esc(a.start)}"></label><label>Ende<input type="datetime-local" id="end" value="${esc(a.end)}"></label></div>
    <label>Notiz<input id="note" value="${esc(a.note)}" placeholder="z. B. Radfahren, Lager"></label>
    <div class="error" id="err" role="alert"></div><button class="primary" id="save">Speichern</button>${old ? '<button class="danger" id="del">Löschen</button>' : ''}`;
  for (const g of ['kind', 'intensity']) on(`[data-${g}]`, 'click', (e, el) => { a[g] = el.getAttribute(`data-${g}`); view.querySelectorAll(`[data-${g}]`).forEach(b => b.setAttribute('aria-pressed', b === el)); });
  on('#del', 'click', async () => { if (confirm('Diese Aktivität löschen?')) { await db.del('activity', a.id); go('#heute'); } });
  on('#save', 'click', async () => {
    const start = $('#start').value, end = $('#end').value;
    if (!start || !end || end <= start) return $('#err').textContent = 'Bitte Beginn und ein späteres Ende angeben.';
    await db.put('activity', { ...a, start, end, note: $('#note').value.trim() });
    go('#heute');
  });
}

const BZ_SOURCES = ['Sensor', 'Blutmessung'];
async function bz(id) {
  const old = id ? await db.get('glucose', id) : null;
  if (id && !old) return go('#heute');
  const g = old || { id: uid(), value: '', time: localInput(new Date()), source: 'Sensor', note: '' };
  view.innerHTML = `<a href="#heute">‹ Zurück</a><h1>Zuckerwert</h1>
    <label>Wert in mg/dl<input inputmode="numeric" id="value" value="${esc(g.value)}" style="font-size:28px;font-weight:700"></label>
    <label>Zeitpunkt<input type="datetime-local" id="time" value="${esc(g.time)}"></label>
    ${chips('source', BZ_SOURCES, g.source)}
    <label>Notiz<input id="note" value="${esc(g.note)}" placeholder="z. B. vor dem Sport, Unterzucker behandelt"></label>
    <div class="error" id="err" role="alert"></div><button class="primary" id="save">Speichern</button>${old ? '<button class="danger" id="del">Löschen</button>' : ''}`;
  if (!old) $('#value').focus();
  on('[data-source]', 'click', (e, el) => { g.source = el.dataset.source; view.querySelectorAll('[data-source]').forEach(b => b.setAttribute('aria-pressed', b === el)); });
  on('#del', 'click', async () => { if (confirm('Diesen Wert löschen?')) { await db.del('glucose', g.id); go('#heute'); } });
  on('#save', 'click', async () => {
    const v = num($('#value').value);
    if (v === null || !Number.isInteger(v) || v < 20 || v > 600) return $('#err').textContent = 'Bitte einen ganzen Wert zwischen 20 und 600 mg/dl eingeben.';
    if (!$('#time').value) return $('#err').textContent = 'Bitte einen Zeitpunkt angeben.';
    await db.put('glucose', { ...g, value: v, time: $('#time').value, note: $('#note').value.trim() });
    for (const m of await db.all('meals')) { const d = minutes(m.time, $('#time').value); if (d >= RULES.from - 30 && d <= RULES.to) push.cancel(`nach:${m.id}`); }
    go('#heute');
  });
}

async function mahlzeiten() {
  const meals = await sortedMeals(), A = await loadAll();
  view.innerHTML = `<h1>Mahlzeiten</h1><a class="btn" href="#auswertung">Auswertung KE-Faktor</a><input type="search" id="q" placeholder="Gericht suchen" aria-label="Mahlzeiten suchen"><div id="list" class="card"></div>`;
  const draw = () => { const q = $('#q').value.toLowerCase(); $('#list').innerHTML = meals.filter(m => (title(m) + ' ' + m.note).toLowerCase().includes(q)).map(m => mealRow(m, signal(m, A))).join('') || '<p class="muted">Nichts gefunden.</p>'; };
  on('#q', 'input', draw); draw();
}

const reasonKind = x => x.startsWith('Bolus ') && x.includes('vor dem Essen') ? 'Bolus zu früh' : x.includes('nachgegessen') ? 'KH nachgegessen' : x.startsWith('Korrektur') ? 'Korrektur' : x.startsWith('Startwert') && x !== 'Startwert fehlt' ? 'Startwert außerhalb des Bereichs' : x.startsWith('Weitere Mahlzeit') ? 'Weitere Mahlzeit' : x.replace(/ \(.*\)$/, '');
async function auswertung() {
  const { meals, glucose, acts } = await loadAll();
  const all = meals.map(m => ({ m, ev: evaluate(m, meals, glucose, acts) }));
  const res = all.filter(r => (filt.type === 'Alle' || r.m.type === filt.type) && title(r.m).toLowerCase().includes(filt.q.toLowerCase()));
  const sum = summarize(res);
  const STYLE = { vor: ['#257de0', ''], nach: ['#f47230', '7 4'] };
  const groups = Object.keys(GROUPS).map(k => { const curves = sum[k].items.map(r => deltaSeries(r.m, glucose, r.ev.start)).filter(c => c.length > 1); return { k, curves, median: medianCurve(curves), color: STYLE[k][0], dash: STYLE[k][1] }; });
  const sign = v => v === null ? '–' : `${v > 0 ? '+' : ''}${fmt(v)} mg/dl`;
  view.innerHTML = `<a href="#mahlzeiten">‹ Zurück</a><h1>Auswertung</h1>
    ${chips('ftype', ['Alle', ...TYPES], filt.type)}<input type="search" id="fq" value="${esc(filt.q)}" placeholder="Gericht filtern" aria-label="Gericht filtern">
    <div class="card"><strong>Abstand zum Startwert</strong>${groups.some(g => g.curves.length) ? overlay(groups) : '<p class="muted">Noch keine auswertbaren Mahlzeiten mit Verlauf.</p>'}
      <div class="legend"><span><i style="background:#257de0"></i>Bolus vor dem Essen (${groups[0].curves.length})</span><span><i class="dash"></i>Bolus nach dem Essen (${groups[1].curves.length})</span></div>
      <div class="muted">Dicke Linie = typischer Verlauf. Grünes Feld = Ziel: nach 2–4 h höchstens ±${RULES.okDelta} mg/dl vom Start. Darüber: Faktor eher zu schwach, darunter: eher zu stark.</div></div>
    <p class="muted">Differenz = letzter Wert 2–4 h nach dem Essen minus Startwert. Geschätzte KH zählen halb.</p>
    ${Object.entries(GROUPS).map(([k, label]) => `<div class="card"><strong>${label}</strong>
      <div class="row"><span>${sum[k].n} Mahlzeiten (${sum[k].final} endgültig)</span><span class="big">${sign(sum[k].mean)}</span></div>
      ${sum[k].items.sort((a, b) => b.m.time.localeCompare(a.m.time)).map(r => `<a class="row" href="#detail/${esc(r.m.id)}" style="text-decoration:none;color:inherit"><span>${esc(new Date(r.m.time).toLocaleDateString('de-DE'))} · ${esc(title(r.m))}${r.ev.weight < 1 ? ' (geschätzt)' : ''}</span><span>${sign(r.ev.delta)}</span></a>`).join('')}</div>`).join('')}
    <div class="card"><strong>Nicht auswertbar: ${res.filter(r => !r.ev.ok).length}</strong><div class="muted">Häufigste Gründe: ${esc(Object.entries(res.filter(r => !r.ev.ok).flatMap(r => r.ev.reasons.map(reasonKind)).reduce((o, x) => (o[x] = (o[x] || 0) + 1, o), {})).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([x, n]) => `${x} (${n})`).join(', ') || '–')}</div></div>
    <a class="btn" href="#bericht">Bericht erstellen</a>
    <p class="muted">Nur ein Hinweis zur Besprechung mit dem Diabetesteam, keine Therapieempfehlung.</p>`;
  on('[data-ftype]', 'click', (e, el) => { filt.type = el.dataset.ftype; auswertung(); });
  on('#fq', 'change', e => { filt.q = e.target.value; auswertung(); });
}
const filt = { type: 'Alle', q: '' };

async function detail(id) {
  const m = await db.get('meals', id);
  if (!m) return go('#heute');
  m.followUps ||= [];
  const A = await loadAll();
  const ev = evaluate(m, A.meals, A.glucose, A.acts);
  const kh = mealKh(m);
  view.innerHTML = `<a href="#heute">‹ Zurück</a>${safePhoto(m.photo) ? `<img class="photo" src="${safePhoto(m.photo)}" alt="Foto der Mahlzeit">` : ''}
    <h1>${esc(title(m))}</h1><div class="muted">${esc(m.type)} · ${esc(new Date(m.time).toLocaleString('de-DE'))}</div>
    <div class="card"><div class="row"><strong>Verlauf</strong>${deltaChip(ev.delta)}</div>${mealCurve(m, series(m, A.glucose), ev.gap, A.acts.filter(a => minutes(m.time, a.end) >= -30 && minutes(m.time, a.start) <= 240))}</div>
    <div class="card"><div class="big">${fmt(kh)} g KH · ${fmt(ke(kh))} KE</div>
    ${m.items.map(i => `<div class="row"><span>${esc(i.name)}<br><span class="muted">${fmt(i.amount)} ${i.mode === 'portion' ? '× ' + esc(i.portion.name) : 'g'}</span></span><span>${fmt(itemKh(i))} g</span></div>`).join('')}
    ${num(m.extraKh) ? `<div class="row"><span>Zusätzliche KH</span><span>${fmt(num(m.extraKh))} g</span></div>` : ''}</div>
    <div class="card"><strong>${ev.ok ? `Auswertbar: ${esc(GROUPS[ev.group])}` : 'Nicht für den KE-Faktor auswertbar'}</strong>
      ${ev.ok ? `<div class="muted">${ev.weight < 1 ? 'KH geschätzt, zählt halb' : 'KH gewogen oder Packung, zählt voll'}${ev.provisional ? ' · vorläufig, bis der Verlauf aus dem Export vorliegt' : ''}</div>` : ''}
      ${ev.reasons.map(r => `<div>– ${esc(r)}</div>`).join('')}
      <div class="muted">Start: ${ev.start ?? '–'} mg/dl${ev.after.map(a => ` · nach ${fmt(a.min / 60)} h: ${a.value}`).join('')}${ev.delta !== null ? ` · Differenz ${ev.delta > 0 ? '+' : ''}${ev.delta} mg/dl` : ''}</div></div>
    <div class="card"><strong>Insulin</strong><div>${m.bolusTime ? `${esc(gapText(ev.gap))} (${esc(hm(m.bolusTime))})` : 'Bolus-Zeitpunkt noch offen'}${num(m.bolusUnits) !== null ? ` · ${fmt(num(m.bolusUnits))} IE` : ''}</div>
      ${m.bolusTime ? '' : `<button class="primary" id="bolusNowD">Bolus jetzt gegeben</button><div class="two"><input type="datetime-local" id="bolusAt" aria-label="Bolus um" value="${esc(m.time)}"><button id="bolusAtSave">Zeit übernehmen</button></div>`}</div>
    ${(q => `<div class="card"><div class="row"><strong>Dokumentation</strong>${ring(q.done, q.total)}</div>${q.missing.length ? `<div class="muted">Fehlt: ${esc(q.missing.join(', '))}</div>` : '<div class="muted">Vollständig dokumentiert</div>'}</div>`)(quality(m, A.glucose))}
    <div class="card"><strong>Nachträge</strong>${m.followUps.map((f, n) => `<div class="row"><span>${esc(hm(f.time))} · ${f.kind === 'kh' ? `${fmt(f.amount)} g KH nachgegessen` : `Korrektur ${fmt(f.amount)} IE`}</span><button data-fudel="${n}" aria-label="Nachtrag entfernen">✕</button></div>`).join('')}
      <div class="two"><select id="fuKind" aria-label="Art"><option value="kh">KH nachgegessen (g)</option><option value="korrektur">Korrektur (IE)</option></select><input inputmode="decimal" id="fuAmount" aria-label="Menge" placeholder="Menge"></div>
      <input type="datetime-local" id="fuTime" aria-label="Zeitpunkt" value="${esc(localInput(new Date()))}"><div class="error" id="fuErr" role="alert"></div><button id="fuAdd">Nachtrag speichern</button></div>
    <div class="card"><div>Ermittelt: ${esc(m.certainty)}</div><div>Fett und Eiweiß: ${esc(m.fatProtein || '–')}</div><div>Zucker vorher: ${m.glucose ? esc(m.glucose) + ' mg/dl' : '–'}</div><div>Einflüsse: ${esc(m.context.join(', ') || '–')}</div>${m.note ? `<div>Notiz: ${esc(m.note)}</div>` : ''}</div>
    <button class="primary" id="again">Als neue Mahlzeit übernehmen</button><button id="edit">Bearbeiten</button><button class="danger" id="del">Löschen</button>`;
  on('#fuAdd', 'click', async () => {
    const amount = num($('#fuAmount').value);
    if (!amount || !$('#fuTime').value) return $('#fuErr').textContent = 'Bitte Menge und Zeitpunkt angeben.';
    m.followUps.push({ kind: $('#fuKind').value, amount, time: $('#fuTime').value }); await db.put('meals', m); detail(id);
  });
  on('[data-fudel]', 'click', async (e, el) => { m.followUps.splice(el.dataset.fudel, 1); await db.put('meals', m); detail(id); });
  const setBolus = async t => { m.bolusTime = t; delete m.bolusPending; await db.put('meals', m); push.cancel(`bolus:${m.id}`); detail(id); };
  on('#bolusNowD', 'click', () => setBolus(localInput(new Date())));
  on('#bolusAtSave', 'click', () => $('#bolusAt').value && setBolus($('#bolusAt').value));
  on('#again', 'click', () => { draft = newMeal(m); go('#erfassen'); });
  on('#edit', 'click', () => { draft = prep(structuredClone(m), true); go('#erfassen'); });
  on('#del', 'click', async () => { if (confirm('Diese Mahlzeit löschen?')) { await db.del('meals', id); push.forgetMeal(id); go('#heute'); } });
}

const ring = (done, total) => { const c = 2 * Math.PI * 15, f = done / total; return `<svg class="ring" viewBox="0 0 40 40" width="40" height="40" role="img" aria-label="${done} von ${total}"><circle cx="20" cy="20" r="15" fill="none" stroke="#DCE5E2" stroke-width="5"/><circle cx="20" cy="20" r="15" fill="none" stroke="#0F6B5C" stroke-width="5" stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 20 20)" stroke-linecap="round"/><text x="20" y="24" text-anchor="middle" font-size="11" fill="#14231F">${done}/${total}</text></svg>`; };

// Plus: Schnellauswahl
async function neu() {
  draft = null;
  const meals = (await sortedMeals()).slice(0, 40), seen = new Set(), recent = [];
  for (const m of meals) { const k = title(m) + '|' + fmt(mealKh(m)); if ((m.items.length || num(m.extraKh)) && !seen.has(k)) { seen.add(k); recent.push(m); } if (recent.length === 5) break; }
  view.innerHTML = `<h1>Neuer Eintrag</h1>
    <div class="tiles"><button class="tile main" id="tMeal"><span class="ico">🍽</span>Mahlzeit</button><a class="tile" href="#bz"><span class="ico">💧</span>Zucker</a><a class="tile" href="#akt"><span class="ico">🏃</span>Aktivität</a></div>
    ${recent.length ? `<h2>Zuletzt gegessen</h2>${recent.map(m => `<button class="recent" data-recent="${esc(m.id)}"><span>${esc(title(m))}</span><strong>${fmt(mealKh(m))} g</strong></button>`).join('')}<div class="muted">Übernimmt Lebensmittel und Mengen, Zeitpunkt ist jetzt.</div>` : ''}`;
  on('#tMeal', 'click', () => { draft = newMeal(); go('#erfassen'); });
  on('[data-recent]', 'click', (e, el) => { draft = newMeal(recent.find(m => m.id === el.dataset.recent)); go('#erfassen'); });
}

const BOLUS = { given: 'gegeben', now: 'jetzt', later: 'kommt noch' };
function erfassen() {
  if (!draft) draft = newMeal();
  const d = draft;
  d.followUps ||= []; d.bolusTime ??= ''; d.bolusUnits ??= ''; d.act ||= { on: false }; d.bzBefore ??= '';
  const kh = () => mealKh(d);
  view.innerHTML = `<div class="row"><button id="cancel">Abbrechen</button><strong>${d.editing ? 'Mahlzeit bearbeiten' : 'Mahlzeit'}</strong><span style="width:72px"></span></div>
    ${d.photo ? `<img class="photo" src="${safePhoto(d.photo)}" alt="Foto der Mahlzeit">` : ''}
    <div class="btn filebtn">📷 ${d.photo ? 'Foto ersetzen' : 'Foto aufnehmen'}<input type="file" accept="image/*" id="photo" aria-label="Foto der Mahlzeit"></div>
    <div class="hero"><span class="hero-num" id="sum"></span><span class="muted" id="sumKe"></span></div>
    <div class="two"><label>Essbeginn<input type="datetime-local" id="time" value="${esc(d.time)}"></label><label>Art<select id="type">${TYPES.map(t => `<option ${t === d.type ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
    <div class="card">
      ${d.items.map((i, n) => `<div class="item"><div class="row"><span>${esc(i.name)}</span><strong data-kh="${n}">${fmt(itemKh(i))} g</strong></div>
        <div class="row"><input inputmode="decimal" data-amount="${n}" value="${esc(String(i.raw ?? i.amount).replace('.', ','))}" aria-label="Menge" style="width:80px">
          <select data-unit="${n}" aria-label="Einheit"><option value="g" ${i.mode === 'g' ? 'selected' : ''}>g</option>${i.portions.map((p, k) => `<option value="${k}" ${i.mode === 'portion' && i.portion.name === p.name ? 'selected' : ''}>× ${esc(p.name)} (${fmt(p.grams)} g)</option>`).join('')}</select>
          <button data-remove="${n}" aria-label="${esc(i.name)} entfernen">✕</button></div></div>`).join('')}
      <div class="two"><button id="pick">+ Lebensmittel</button><label class="inline">KH direkt<input inputmode="decimal" id="extra" value="${esc(d.extraKh)}" placeholder="g"></label></div>
      <div class="seg">${SOURCES.map(v => `<button type="button" data-certainty="${v}" aria-pressed="${d.certainty === v}">${v}</button>`).join('')}</div></div>
    <div class="muted">Bolus</div>
    <div class="seg">${Object.entries(BOLUS).map(([k, l]) => `<button type="button" data-bolus="${k}" aria-pressed="${d.bolusMode === k}">${l}</button>`).join('')}</div>
    ${d.bolusMode === 'given' ? `<label>Bolus um<input type="datetime-local" id="bolusTime" value="${esc(d.bolusTime || d.time)}"></label>` : ''}
    <div class="muted" id="gap"></div>
    ${d.editing ? '' : `<label class="inline line">Zucker vorher (mg/dl)<input inputmode="numeric" id="bzBefore" value="${esc(d.bzBefore)}" placeholder="optional"></label>`}
    <details class="more" ${d.moreOpen ? 'open' : ''}><summary>Mehr: Bezeichnung, Fett/Eiweiß, Einflüsse, Notiz</summary>
      <label>Bezeichnung<input id="name" value="${esc(d.name)}" placeholder="z. B. Nudeln Bolognese"></label>
      <div class="muted">Fett und Eiweiß</div>${chips('fatProtein', FATS, d.fatProtein)}
      <div class="muted">Einflüsse</div>${chips('context', CONTEXT, d.context)}
      <label>Bolus in IE (optional)<input inputmode="decimal" id="bolusUnits" value="${esc(d.bolusUnits)}"></label>
      ${d.glucose ? `<label>Zucker vorher, alter Eintrag (mg/dl)<input inputmode="numeric" id="glucose" value="${esc(d.glucose)}"></label>` : ''}
      ${d.editing ? '' : `<label class="check"><input type="checkbox" id="actOn" ${d.act.on ? 'checked' : ''}> Aktivität mit erfassen</label>
      ${d.act.on ? `${chips('akind', ACT_KINDS, d.act.kind)}${chips('alevel', INTENS, d.act.intensity)}<label>Ende der Aktivität<input type="datetime-local" id="actEnd" value="${esc(d.act.end)}"></label>` : ''}`}
      <label>Notiz<textarea id="note" rows="2">${esc(d.note)}</textarea></label></details>
    <div class="error" id="err" role="alert"></div><button class="primary" id="save">Speichern</button>`;
  const sum = () => {
    $('#sum').textContent = `${fmt(kh())} g`; $('#sumKe').textContent = `${fmt(kh() / 10)} KE`;
    const bt = d.bolusMode === 'given' ? d.bolusTime || d.time : d.bolusMode === 'now' ? localInput(new Date()) : '';
    $('#gap').textContent = bt && d.time ? gapText(minutes(d.time, bt)) : d.bolusMode === 'later' ? 'Erinnerung erscheint auf „Heute“' : '';
  };
  sum();
  const rerender = () => { d.moreOpen = $('details.more')?.open; erfassen(); };
  on('#cancel', 'click', () => { draft = null; go('#heute'); });
  on('#photo', 'change', async (e) => { const f = e.target.files[0]; if (!f) return; try { d.photo = await shrink(f); rerender(); } catch { $('#err').textContent = 'Das Foto konnte nicht gelesen werden.'; } });
  on('#type', 'change', e => { d.type = e.target.value; });
  on('[data-certainty]', 'click', (e, el) => { d.certainty = el.dataset.certainty; rerender(); });
  on('[data-bolus]', 'click', (e, el) => { d.bolusMode = el.dataset.bolus; if (d.bolusMode === 'given' && !d.bolusTime) d.bolusTime = d.time; rerender(); });
  on('[data-fatprotein]', 'click', (e, el) => { const v = el.dataset.fatprotein; d.fatProtein = d.fatProtein === v ? '' : v; rerender(); });
  on('[data-context]', 'click', (e, el) => { const v = el.dataset.context; d.context = d.context.includes(v) ? d.context.filter(x => x !== v) : [...d.context, v]; rerender(); });
  on('#actOn', 'change', e => { d.act.on = e.target.checked; if (d.act.on && !d.act.end) d.act.end = localInput(new Date(new Date(d.time).getTime() + 3600000)); rerender(); });
  for (const [g, k] of [['akind', 'kind'], ['alevel', 'intensity']]) on(`[data-${g}]`, 'click', (e, el) => { d.act[k] = el.getAttribute(`data-${g}`); rerender(); });
  on('#actEnd', 'input', e => { d.act.end = e.target.value; });
  on('[data-amount]', 'input', (e, el) => { const i = d.items[el.dataset.amount]; i.raw = el.value; i.amount = num(el.value) ?? 0; view.querySelector(`[data-kh="${el.dataset.amount}"]`).textContent = `${fmt(itemKh(i))} g`; sum(); });
  on('[data-unit]', 'change', (e, el) => { const i = d.items[el.dataset.unit]; if (el.value === 'g') { i.mode = 'g'; i.amount = i.portion?.grams ?? 100; } else { i.mode = 'portion'; i.portion = i.portions[el.value]; i.amount = 1; } delete i.raw; rerender(); });
  on('[data-remove]', 'click', (e, el) => { d.items.splice(el.dataset.remove, 1); rerender(); });
  for (const [s, k] of [['#extra', 'extraKh'], ['#name', 'name'], ['#time', 'time'], ['#glucose', 'glucose'], ['#note', 'note'], ['#bolusTime', 'bolusTime'], ['#bolusUnits', 'bolusUnits'], ['#bzBefore', 'bzBefore']]) on(s, 'input', (e) => { d[k] = e.target.value; sum(); });
  on('#pick', 'click', () => { d.moreOpen = $('details.more')?.open; pickForMeal = true; go('#lebensmittel'); });
  on('#save', 'click', async () => {
    const err = t => { $('#err').textContent = t; };
    if (!d.time) return err('Bitte den Essbeginn angeben.');
    if (d.items.some(i => num(i.raw ?? i.amount) === null || i.amount <= 0)) return err('Bitte bei jedem Lebensmittel eine Menge größer 0 angeben.');
    if (d.extraKh.trim() && num(d.extraKh) === null) return err('KH direkt: bitte eine Zahl eingeben.');
    if (!d.items.length && !d.extraKh.trim() && !d.photo) return err('Bitte ein Foto, ein Lebensmittel oder KH angeben.');
    if (!d.bolusMode) return err('Bitte beim Bolus angeben: gegeben, jetzt oder kommt noch.');
    if (d.bolusMode === 'given' && !d.bolusTime) return err('Bitte angeben, wann der Bolus gegeben wurde.');
    if (d.bolusUnits.trim() && num(d.bolusUnits) === null) return err('Bolus: bitte eine Zahl in IE eingeben.');
    const bzv = num(d.bzBefore);
    if (d.bzBefore.trim() && (bzv === null || !Number.isInteger(bzv) || bzv < 20 || bzv > 600)) return err('Zucker vorher: bitte einen ganzen Wert zwischen 20 und 600 mg/dl.');
    if (d.act.on && (!d.act.end || d.act.end <= d.time)) return err('Aktivität: das Ende muss nach dem Essbeginn liegen.');
    d.items.forEach(i => delete i.raw);
    const { editing, bzBefore, bolusMode, act, moreOpen, kinds, bzIn, actIn, ...meal } = d;
    if (bolusMode === 'now') meal.bolusTime = localInput(new Date());
    if (bolusMode === 'later') { meal.bolusTime = ''; meal.bolusPending = true; } else delete meal.bolusPending;
    try {
      await db.put('meals', meal);
      push.planMeal(meal);
      if (bzv !== null && d.bzBefore.trim()) await db.put('glucose', { id: uid(), value: bzv, time: d.time, source: 'Sensor', note: '' });
      if (act.on) await db.put('activity', { id: uid(), kind: act.kind, intensity: act.intensity, start: d.time, end: act.end, note: '' });
    } catch { return err('Speichern fehlgeschlagen. Ist der Speicher voll?'); }
    draft = null; navigator.storage?.persist?.(); go('#heute');
  });
}

function addToDraft(food) {
  const p = food.portions[0];
  draft.items.push({ foodId: food.id, name: food.name, per100: food.kh, portions: structuredClone(food.portions), mode: p ? 'portion' : 'g', portion: p ? { ...p } : null, amount: p ? 1 : 100 });
  pickForMeal = false; go('#erfassen');
}

async function lebensmittel() {
  const foods = (await db.all('foods')).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const picking = pickForMeal && draft;
  view.innerHTML = `${picking ? '<a href="#erfassen">‹ Zurück zur Mahlzeit</a>' : ''}<h1>${picking ? 'Auswählen' : 'Lebensmittel'}</h1>
    <input type="search" id="q" placeholder="Name suchen" aria-label="Lebensmittel suchen">
    <a class="btn primary" href="#scan">Barcode scannen</a><button id="new">+ Selbst anlegen</button><div id="list" class="card"></div>`;
  const draw = () => {
    const q = $('#q').value.toLowerCase();
    $('#list').innerHTML = foods.filter(f => f.name.toLowerCase().includes(q)).map(f => `<div class="row"><button data-use="${esc(f.id)}" style="flex:1;justify-content:space-between;text-align:left"><span>${esc(f.name)}<br><span class="muted">${fmt(f.kh)} g KH / 100 g${f.portions[0] ? ` · ${esc(f.portions[0].name)} ${fmt(f.portions[0].grams * f.kh / 100)} g KH` : ''}</span></span></button></div>`).join('') || '<p class="muted">Noch keine Lebensmittel.</p>';
    on('[data-use]', 'click', (e, el) => { const f = foods.find(x => x.id === el.dataset.use); if (picking) addToDraft(f); else { foodDraft = structuredClone(f); go('#lm'); } });
  };
  on('#q', 'input', draw); draw();
  on('#new', 'click', () => { foodDraft = { id: uid(), name: '', kh: null, portions: [], source: 'selbst' }; go('#lm'); });
}

function lm() {
  const f = foodDraft;
  if (!f) return go('#lebensmittel');
  const fields = [['kh', 'Kohlenhydrate (g)'], ['sugar', 'davon Zucker (g)'], ['fiber', 'Ballaststoffe (g)'], ['fat', 'Fett (g)'], ['protein', 'Eiweiß (g)'], ['kcal', 'Energie (kcal)']];
  const val = v => v === null || v === undefined ? '' : esc(String(v).replace('.', ','));
  view.innerHTML = `<a href="#lebensmittel">‹ Zurück</a><h1>Lebensmittel</h1>
    ${f.source === 'Open Food Facts' ? '<div class="card"><strong>Bitte mit der Packung vergleichen.</strong><span class="muted">Daten von Open Food Facts (ODbL), von Freiwilligen gepflegt.</span></div>' : ''}
    <label>Name<input id="name" value="${esc(f.name)}"></label>${f.barcode ? `<div class="muted">Barcode ${esc(f.barcode)}</div>` : ''}
    <div class="card"><strong>Nährwerte je 100 g</strong>${fields.map(([k, l]) => `<label>${l}<input inputmode="decimal" data-n="${k}" value="${val(f[k])}"></label>`).join('')}</div>
    <div class="card"><strong>Portionen</strong>${f.portions.map((p, n) => `<div class="row"><input data-pn="${n}" value="${esc(p.name)}" aria-label="Name der Portion" placeholder="z. B. Scheibe"><input inputmode="decimal" data-pg="${n}" value="${val(p.grams)}" aria-label="Gewicht in Gramm" placeholder="g" style="width:90px"><button data-pd="${n}" aria-label="Portion entfernen">✕</button></div><div class="muted" data-pk="${n}"></div>`).join('')}<button id="addp">+ Portion</button></div>
    <div class="error" id="err" role="alert"></div>
    <button class="primary" id="save">${pickForMeal && draft ? 'Speichern und verwenden' : 'Speichern'}</button><button class="danger" id="del">Löschen</button>`;
  const calc = () => f.portions.forEach((p, n) => { const k = num(f.kh), g = num(p.grams); view.querySelector(`[data-pk="${n}"]`).textContent = k !== null && g !== null ? `= ${fmt(k * g / 100)} g KH` : ''; });
  calc();
  on('#name', 'input', e => { f.name = e.target.value; });
  on('[data-n]', 'input', (e, el) => { f[el.dataset.n] = el.value; calc(); });
  on('[data-pn]', 'input', (e, el) => { f.portions[el.dataset.pn].name = el.value; });
  on('[data-pg]', 'input', (e, el) => { f.portions[el.dataset.pg].grams = el.value; calc(); });
  on('[data-pd]', 'click', (e, el) => { f.portions.splice(el.dataset.pd, 1); lm(); });
  on('#addp', 'click', () => { f.portions.push({ name: '', grams: '' }); lm(); });
  on('#del', 'click', async () => { if (confirm('Lebensmittel löschen? Gespeicherte Mahlzeiten bleiben unverändert.')) { await db.del('foods', f.id); go('#lebensmittel'); } });
  on('#save', 'click', async () => {
    const err = t => { $('#err').textContent = t; };
    const out = { ...f, name: f.name.trim() };
    if (!out.name) return err('Bitte einen Namen eingeben.');
    for (const [k, l] of fields) {
      const raw = String(f[k] ?? '').trim();
      out[k] = raw === '' ? null : num(raw);
      if (raw !== '' && out[k] === null) return err(`${l}: bitte eine Zahl eingeben.`);
    }
    if (out.kh === null || out.kh > 100) return err('Kohlenhydrate je 100 g sind nötig (0 bis 100).');
    out.portions = f.portions.map(p => ({ name: p.name.trim(), grams: num(p.grams) }));
    if (out.portions.some(p => !p.name || !p.grams)) return err('Jede Portion braucht Name und Gewicht.');
    await db.put('foods', out);
    if (pickForMeal && draft) addToDraft(out); else go('#lebensmittel');
  });
}

async function lookup(code) {
  const msg = $('#msg');
  const known = (await db.all('foods')).find(f => f.barcode === code);
  if (known) { if (pickForMeal && draft) return addToDraft(known); foodDraft = structuredClone(known); return go('#lm'); }
  msg.textContent = 'Suche bei Open Food Facts …';
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,product_name_de,brands,nutriments,serving_quantity,serving_quantity_unit`);
    if (!r.ok && r.status !== 404) throw new Error(r.status);
    const j = await r.json();
    const found = j.status === 1 && j.product;
    foodDraft = { id: uid(), ...(found ? fromOFF(code, j.product) : { barcode: code, name: '', kh: null, portions: [], source: 'selbst' }) };
    if (!found) alert('Produkt nicht gefunden. Bitte die Werte von der Packung eintragen.');
    go('#lm');
  } catch { msg.textContent = 'Abfrage fehlgeschlagen. Bitte Internetverbindung prüfen oder später erneut versuchen.'; }
}

async function scan() {
  view.innerHTML = `<a href="#lebensmittel">‹ Zurück</a><h1>Barcode</h1><video id="video" playsinline muted></video><div id="msg" role="status">Kamera wird gestartet …</div>
    <label>Oder Nummer eintippen<input inputmode="numeric" id="code"></label><button id="find">Suchen</button>`;
  let active = true, stream = null;
  stopScan = () => { active = false; stream?.getTracks().forEach(t => t.stop()); };
  on('#find', 'click', () => { const c = $('#code').value.replace(/\s/g, ''); if (/^\d{8,14}$/.test(c)) { stopScan(); lookup(c); } else $('#msg').textContent = 'Ein Barcode hat 8 bis 14 Ziffern.'; });
  const video = $('#video'), msg = $('#msg');
  try {
    const Detector = window.BarcodeDetector || (await import('https://fastly.jsdelivr.net/npm/barcode-detector@3/dist/es/ponyfill.min.js')).BarcodeDetector;
    const detector = new Detector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    if (!active) return s.getTracks().forEach(t => t.stop());
    stream = s; video.srcObject = s; await video.play();
    msg.textContent = 'Barcode vor die Kamera halten.';
    while (active) {
      const [hit] = await detector.detect(video);
      if (hit && active) { stopScan(); return lookup(hit.rawValue); }
      await new Promise(r => setTimeout(r, 250));
    }
  } catch { if (active) { video.hidden = true; msg.textContent = 'Kamera-Scan nicht möglich. Bitte die Nummer eintippen.'; } }
}

async function daten() {
  const meals = await db.all('meals'), foods = await db.all('foods'), glucose = await db.all('glucose'), activity = await db.all('activity');
  view.innerHTML = `<h1>Daten</h1><div class="card"><div>${meals.length} Mahlzeiten · ${foods.length} Lebensmittel · ${glucose.length} Zuckerwerte · ${activity.length} Aktivitäten</div><div class="muted">Alles liegt nur auf diesem Gerät. Bitte regelmäßig sichern.</div></div>
    <div class="card"><strong>Erinnerungen aufs iPhone</strong><div id="pushState" class="muted">Wird geprüft …</div><div id="pushBtns"></div></div>
    <a class="btn primary" href="#bericht">Berichte (PDF und CSV)</a>
    <button id="export">Sicherung herunterladen</button>
    <div class="btn filebtn">Sicherung einlesen<input type="file" id="import" accept=".json,application/json" aria-label="Sicherung einlesen"></div>
    <div id="msg" role="status"></div><p class="muted">Produktdaten: Open Food Facts (ODbL). Diese App dokumentiert nur und berechnet keine Insulindosis.</p>`;
  pushCard();
  on('#export', 'click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'mahlzeiten', version: 3, meals, foods, glucose, activity })], { type: 'application/json' }));
    a.download = `mahlzeiten-sicherung-${dayKey(new Date())}.json`; a.click();
  });
  on('#import', 'change', async e => {
    try {
      const j = JSON.parse(await e.target.files[0].text());
      const okMeal = m => m && typeof m.id === 'string' && typeof m.time === 'string' && Array.isArray(m.items) && Array.isArray(m.context);
      const okFood = f => f && typeof f.id === 'string' && typeof f.name === 'string' && Array.isArray(f.portions);
      const okBz = g => g && typeof g.id === 'string' && typeof g.time === 'string' && Number.isInteger(g.value);
      j.glucose ||= []; j.activity ||= [];
      const okAct = a => a && typeof a.id === 'string' && typeof a.start === 'string' && typeof a.end === 'string' && typeof a.kind === 'string';
      if (j.app !== 'mahlzeiten' || !j.meals.every(okMeal) || !j.foods.every(okFood) || !j.glucose.every(okBz) || !j.activity.every(okAct)) throw 0;
      if (!confirm(`${j.meals.length} Mahlzeiten und ${j.foods.length} Lebensmittel , ${j.glucose.length} Zuckerwerte und ${j.activity.length} Aktivitäten einlesen? Gleiche Einträge werden überschrieben.`)) return;
      for (const m of j.meals) await db.put('meals', m);
      for (const f of j.foods) await db.put('foods', f);
      for (const g of j.glucose) await db.put('glucose', g);
      for (const a of j.activity) await db.put('activity', a);
      await daten(); $('#msg').textContent = 'Sicherung eingelesen.';
    } catch { $('#msg').textContent = 'Diese Datei ist keine gültige Sicherung.'; }
  });
}

async function pushCard() {
  const st = $('#pushState'), bt = $('#pushBtns'); if (!st) return;
  const set = (t, html = '') => { st.textContent = t; bt.innerHTML = html; };
  if (!push.supported()) return set('Dieses Gerät oder dieser Browser unterstützt keine Mitteilungen.');
  if (!push.standalone()) return set('Mitteilungen gehen nur in der App vom Home-Bildschirm. In Safari: Teilen > Zum Home-Bildschirm, dann von dort öffnen.');
  if (!(await push.server())) return set('Der Push-Server ist noch nicht eingerichtet.');
  if (push.active()) {
    set(`An: Erinnerung ${push.BOLUS_AFTER} min nach „Bolus kommt noch“ und ${push.CHECK_AFTER / 60} h nach dem Essen für den Zuckerwert.`, '<div class="two"><button id="pushTest">Test senden</button><button id="pushOff">Ausschalten</button></div>');
    on('#pushTest', 'click', async () => { st.textContent = (await push.schedule('test', Date.now(), 'MealHelper', 'Erinnerungen funktionieren.')) ? 'Test verschickt, kommt in wenigen Sekunden.' : 'Test fehlgeschlagen. Bitte Internetverbindung prüfen.'; });
    on('#pushOff', 'click', async () => { await push.disable(); pushCard(); });
  } else {
    set('Aus. Bei „Bolus kommt noch“ und 2 h nach dem Essen erinnert dich die App, auch wenn sie geschlossen ist.', '<button class="primary" id="pushOn">Erinnerungen einschalten</button>');
    on('#pushOn', 'click', async () => { try { await push.enable(); pushCard(); } catch (e) { set(e.message || 'Einschalten fehlgeschlagen.'); } });
  }
}

// ---------- Berichte ----------
const rOpt = { from: '', to: '', full: false, photos: false };
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
let rRun = 0;
async function bericht() {
  if (!rOpt.to) { const t = new Date(); rOpt.to = dayKey(t); t.setDate(t.getDate() - 13); rOpt.from = dayKey(t); }
  const run = ++rRun;
  const all = await loadAll();
  if (run !== rRun || !location.hash.startsWith('#bericht')) return; // inzwischen neu angefordert
  const R = buildReport(all, rOpt.from, rOpt.to);
  const de = k => k.split('-').reverse().join('.');
  const n = v => v === null || v === undefined ? '–' : fmt(v);
  const pct = v => v === null ? '–' : `${Math.round(v)} %`;
  const sign = v => v === null || v === undefined ? '–' : `${v > 0 ? '+' : ''}${fmt(v)}`;
  const S = R.summary, B = R.bolus;
  const curves = rs => rs.map(r => deltaSeries(r.m, all.glucose, r.ev.start)).filter(c => c.length > 1);
  const factorCard = f => {
    const g = [{ curves: curves(f.rows), color: '#257de0', dash: '' }, { curves: curves(f.lateRows), color: '#f47230', dash: '7 4' }].map(x => ({ ...x, median: medianCurve(x.curves) }));
    return `<section class="card rsec factor"><h3>${f.type}</h3>
      <table class="kv"><tr><th>Auswertbare Mahlzeiten (Bolus vor/zum Essen)</th><td>${f.n}${f.estimated ? ` (davon ${f.estimated} geschätzt)` : ''}</td></tr>
      <tr><th>Mittlere Differenz nach 2–4 h</th><td><strong>${sign(f.delta)} mg/dl</strong></td></tr>
      <tr><th>Hinweis</th><td>${esc(f.tendency)}</td></tr>
      ${f.ieN ? `<tr><th>Gegebenes Insulin je KE (Mittel aus ${f.ieN})</th><td>${n(f.ieProKe)} IE</td></tr>` : ''}
      ${f.lateN ? `<tr><th>Zum Vergleich: Bolus nach dem Essen</th><td>${f.lateN} Mahlzeiten, ${sign(f.lateDelta)} mg/dl</td></tr>` : ''}</table>
      ${g.some(x => x.curves.length) ? `<div class="fchart">${overlay(g)}</div>` : ''}</section>`;
  };
  const photo = m => rOpt.photos && safePhoto(m.photo) ? `<img src="${safePhoto(m.photo)}" alt="" class="rthumb">` : '';
  view.innerHTML = `<div class="noprint stack">
      <a href="#daten">‹ Zurück</a><h1>Bericht</h1>
      <div class="two"><label>Von<input type="date" id="rFrom" value="${esc(rOpt.from)}"></label><label>Bis<input type="date" id="rTo" value="${esc(rOpt.to)}"></label></div>
      <div class="seg"><button type="button" data-rfull="0" aria-pressed="${!rOpt.full}">Kurz (Diabetesteam)</button><button type="button" data-rfull="1" aria-pressed="${rOpt.full}">Ausführlich</button></div>
      ${rOpt.full ? `<label class="check"><input type="checkbox" id="rPhotos" ${rOpt.photos ? 'checked' : ''}> Fotos in der Mahlzeitenliste</label>` : ''}
      <div class="error" id="rErr" role="alert"></div>
      <button class="primary" id="rPdf">PDF erstellen</button>
      <div id="rPdfOut" class="stack"></div>
      <div class="two"><button id="rCsvMeals">Mahlzeiten als CSV</button><button id="rCsvValues">Zucker und Aktivitäten als CSV</button></div>
      <p class="muted">Das PDF lässt sich über „Teilen“ in Dateien sichern, per Mail oder Messenger versenden oder drucken.</p>
    </div>
    <article class="report">
      <header class="rhead"><h1>MealHelper · ${rOpt.full ? 'Ausführlicher Bericht' : 'Bericht'}</h1>
        <div>${de(R.from)} bis ${de(R.to)} · erstellt am ${new Date().toLocaleDateString('de-DE')} · Zucker in mg/dl, 1 KE = 10 g KH</div>
        <div class="muted">Selbst erfasste Daten. Hinweise zur Besprechung mit dem Diabetesteam, keine Therapieempfehlung.</div></header>
      ${S.meals ? '' : '<p>Im gewählten Zeitraum sind keine Mahlzeiten erfasst.</p>'}
      <section class="card rsec"><h2>Zusammenfassung</h2>
        <div class="kpis"><div><span>${S.meals}</span>Mahlzeiten an ${S.days} Tagen</div><div><span>${n(S.khPerDay)} g</span>KH je Tag (${n(S.khPerDay === null ? null : S.khPerDay / 10)} KE)</div><div><span>${S.evaluable}</span>auswertbar für den KE-Faktor</div></div>
        ${S.byType.length ? `<table class="grid"><tr><th>Tageszeit</th><th>Mahlzeiten</th><th>KH im Mittel</th></tr>${S.byType.map(x => `<tr><td>${x.type}</td><td>${x.n}</td><td>${n(x.kh)} g (${n(x.kh / 10)} KE)</td></tr>`).join('')}</table>` : ''}
        <h3>Zuckerwerte</h3>
        ${S.glu.n ? `<table class="kv"><tr><th>Anzahl Werte</th><td>${S.glu.n}${S.glu.sensor ? ` (davon ${S.glu.sensor} aus Sensor-Export)` : ' (einzeln erfasst, kein durchgehender Verlauf)'}</td></tr>
          <tr><th>Mittelwert</th><td>${Math.round(S.glu.mean)} mg/dl${S.glu.sd !== null ? ` (Streuung ± ${Math.round(S.glu.sd)})` : ''}</td></tr>
          <tr><th>Unter ${TIR.low} · ${TIR.low}–${TIR.high} · über ${TIR.high}</th><td>${pct(S.glu.low)} · ${pct(S.glu.inRange)} · ${pct(S.glu.high)}</td></tr></table>` : '<p class="muted">Keine Zuckerwerte im Zeitraum.</p>'}
        ${Object.keys(S.acts).length ? `<h3>Aktivitäten</h3><table class="grid"><tr><th>Art</th><th>Anzahl</th><th>Stunden</th></tr>${Object.entries(S.acts).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.n}</td><td>${n(v.hours)}</td></tr>`).join('')}</table>` : ''}
      </section>
      <section class="card rsec"><h2>Bolus-Zeitpunkt</h2>
        <table class="kv"><tr><th>Pünktlich (${RULES.bolusBefore} min vor bis ${RULES.bolusAfter} min nach Essbeginn)</th><td>${pct(B.punctual)}</td></tr>
        <tr><th>Später als ${RULES.bolusAfter} min nach Essbeginn</th><td>${pct(B.late)}</td></tr>
        <tr><th>Früher als ${RULES.bolusBefore} min vorher</th><td>${pct(B.early)}</td></tr>
        <tr><th>Nicht erfasst</th><td>${pct(B.missing)}</td></tr>
        <tr><th>Mittlerer Abstand</th><td>${B.meanGap === null ? '–' : esc(gapText(Math.round(B.meanGap)))}</td></tr>
        ${B.groups.map(x => `<tr><th>Differenz nach 2–4 h: ${x.label}</th><td>${x.n ? `${sign(x.delta)} mg/dl (${x.n} Mahlzeiten)` : '–'}</td></tr>`).join('')}</table></section>
      <div class="rfactor"><h2 class="rh2">KE-Faktor nach Tageszeit</h2>
      <p class="muted">Differenz = letzter Wert 2–4 h nach dem Essen minus Startwert. Ziel: höchstens ±${RULES.okDelta} mg/dl. Darüber: Faktor eher zu schwach, darunter: eher zu stark. Geschätzte KH zählen halb. Linien im Diagramm: blau = Bolus vor/zum Essen, orange gestrichelt = Bolus danach.</p>
      ${R.factor.map(factorCard).join('')}</div>
      ${rOpt.full ? `<section class="rsec rlist"><h2>Alle Mahlzeiten</h2><table class="grid small"><tr>${rOpt.photos ? '<th></th>' : ''}<th>Datum</th><th>Mahlzeit</th><th>KH</th><th>Bolus</th><th>Start</th><th>2–4 h</th><th>Diff.</th><th>Auswertbar</th></tr>
        ${R.rows.map(({ m, kh, ev }) => `<tr>${rOpt.photos ? `<td>${photo(m)}</td>` : ''}<td>${esc(m.time.slice(8, 10) + '.' + m.time.slice(5, 7) + '. ' + m.time.slice(11, 16))}</td><td>${esc(title(m))}<br><span class="muted">${esc(m.type)} · ${esc(m.certainty)}</span></td><td>${fmt(kh)} g</td><td>${ev.gap === null ? (m.bolusPending ? 'offen' : '–') : (ev.gap > 0 ? '+' : '') + ev.gap + ' min'}${num(m.bolusUnits) !== null ? `<br>${fmt(num(m.bolusUnits))} IE` : ''}</td><td>${ev.start ?? '–'}</td><td>${ev.after.length ? ev.after.at(-1).value : '–'}</td><td>${sign(ev.delta)}</td><td>${ev.ok ? 'ja' + (ev.group === 'nach' ? ' (Bolus danach)' : '') : esc(ev.reasons.join(', '))}</td></tr>`).join('')}</table></section>` : ''}
    </article>`;
  const reload = () => { const f = $('#rFrom').value, t = $('#rTo').value; if (!f || !t || f > t) return $('#rErr').textContent = 'Bitte einen gültigen Zeitraum wählen (Von vor Bis).'; rOpt.from = f; rOpt.to = t; bericht(); };
  on('#rFrom', 'change', reload); on('#rTo', 'change', reload);
  on('[data-rfull]', 'click', (e, el) => { rOpt.full = el.dataset.rfull === '1'; bericht(); });
  on('#rPhotos', 'change', e => { rOpt.photos = e.target.checked; bericht(); });
  on('#rPdf', 'click', () => {
    const out = $('#rPdfOut');
    try {
      const ctx = document.createElement('canvas').getContext('2d');
      const measure = (t, size, bold) => { ctx.font = `${bold ? 'bold ' : ''}${size}px Helvetica, Arial, sans-serif`; return ctx.measureText(t).width; };
      const bytes = reportPdf(R, all, { full: rOpt.full, photos: rOpt.full && rOpt.photos, measure });
      const name = `mealhelper-bericht-${R.from}-bis-${R.to}.pdf`;
      const file = new File([bytes], name, { type: 'application/pdf' });
      const url = URL.createObjectURL(file);
      const canShare = navigator.canShare?.({ files: [file] });
      out.innerHTML = `${canShare ? '<button class="primary" id="rShare">PDF teilen oder sichern</button>' : ''}<a class="btn" id="rDl" href="${url}" download="${esc(name)}">PDF herunterladen</a><div class="muted">${esc(name)} · ${Math.round(bytes.length / 1024)} KB</div>`;
      on('#rShare', 'click', async () => { try { await navigator.share({ files: [file], title: 'MealHelper Bericht' }); } catch (e) { if (e.name !== 'AbortError') $('#rErr').textContent = 'Teilen nicht möglich. Bitte „PDF herunterladen“ verwenden.'; } });
    } catch (e) { out.textContent = ''; $('#rErr').textContent = 'Das PDF konnte nicht erstellt werden.'; console.error(e); }
  });
  const fname = k => `mealhelper-${k}-${R.from}-bis-${R.to}.csv`;
  on('#rCsvMeals', 'click', () => download(fname('mahlzeiten'), mealsCsv(R), 'text/csv;charset=utf-8'));
  on('#rCsvValues', 'click', () => download(fname('werte'), valuesCsv(R), 'text/csv;charset=utf-8'));
}

// Fotos verkleinern, damit der Speicher reicht
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const s = Math.min(1, 1200 / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  } finally { URL.revokeObjectURL(url); }
}

const routes = { bericht, neu, heute, bz, akt, auswertung, mahlzeiten, detail, erfassen, lebensmittel, lm, scan, daten };
function render() {
  stopScan?.(); stopScan = null;
  const [name, arg] = location.hash.slice(1).split('/');
  const route = routes[name] ? name : 'heute';
  if (['heute', 'mahlzeiten', 'daten', 'bz', 'akt', 'neu'].includes(route)) pickForMeal = false;
  document.querySelectorAll('#nav a').forEach(a => a.toggleAttribute('aria-current', a.hash === '#' + (['bz', 'akt'].includes(route) ? 'heute' : route === 'auswertung' ? 'mahlzeiten' : route === 'bericht' ? 'daten' : route)));
  scrollTo(0, 0);
  routes[route](arg);
}
addEventListener('hashchange', render);
render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

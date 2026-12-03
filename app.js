import { num, fmt, itemKh, mealKh, ke, dayKey, localInput, fromOFF, evaluate, minutes, gapText, RULES, GROUPS, summarize, actKind, actLevel } from './logic.js';
import * as db from './db.js';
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
  if (base) Object.assign(m, { name: base.name, items: structuredClone(base.items), extraKh: base.extraKh, fatProtein: base.fatProtein });
  return m;
}
const ENTRY = { meal: 'Mahlzeit', bz: 'Zucker', act: 'Aktivität' };
function newEntry(base) {
  const m = newMeal(base);
  return Object.assign(m, { kinds: { meal: true, bz: !base, act: false }, bzIn: { value: '', source: 'Sensor' }, actIn: { kind: 'Sport', intensity: 'mittel', end: localInput(new Date(Date.now() + 3600000)) } });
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
    ${line.map(x => x.html).join('') || '<p class="muted">Noch nichts erfasst. Neuer Eintrag über das Plus unten.</p>'}
    ${draft ? '<a class="btn" href="#erfassen">Offenen Entwurf fortsetzen</a>' : ''}`;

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
    <label>Essbeginn<input type="datetime-local" id="time" value="${esc(g.time)}"></label>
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
      <div class="muted">Dicke Linie = typischer Verlauf. Grünes Feld = Ziel: nach 2–4 h höchstens ±20 mg/dl vom Start. Darüber: Faktor eher zu schwach, darunter: eher zu stark.</div></div>
    <p class="muted">Differenz = letzter Wert 2–4 h nach dem Essen minus Startwert. Geschätzte KH zählen halb.</p>
    ${Object.entries(GROUPS).map(([k, label]) => `<div class="card"><strong>${label}</strong>
      <div class="row"><span>${sum[k].n} Mahlzeiten (${sum[k].final} endgültig)</span><span class="big">${sign(sum[k].mean)}</span></div>
      ${sum[k].items.sort((a, b) => b.m.time.localeCompare(a.m.time)).map(r => `<a class="row" href="#detail/${esc(r.m.id)}" style="text-decoration:none;color:inherit"><span>${esc(new Date(r.m.time).toLocaleDateString('de-DE'))} · ${esc(title(r.m))}${r.ev.weight < 1 ? ' (geschätzt)' : ''}</span><span>${sign(r.ev.delta)}</span></a>`).join('')}</div>`).join('')}
    <div class="card"><strong>Nicht auswertbar: ${res.filter(r => !r.ev.ok).length}</strong><div class="muted">Häufigste Gründe: ${esc(Object.entries(res.filter(r => !r.ev.ok).flatMap(r => r.ev.reasons.map(reasonKind)).reduce((o, x) => (o[x] = (o[x] || 0) + 1, o), {})).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([x, n]) => `${x} (${n})`).join(', ') || '–')}</div></div>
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
    <div class="card"><strong>Insulin</strong><div>${m.bolusTime ? `${esc(gapText(ev.gap))} (${esc(hm(m.bolusTime))})` : 'Bolus-Zeitpunkt nicht erfasst'}${num(m.bolusUnits) !== null ? ` · ${fmt(num(m.bolusUnits))} IE` : ''}</div></div>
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
  on('#again', 'click', () => { draft = newEntry(m); go('#erfassen'); });
  on('#edit', 'click', () => { draft = Object.assign(structuredClone(m), { kinds: { meal: true }, editing: true }); go('#erfassen'); });
  on('#del', 'click', async () => { if (confirm('Diese Mahlzeit löschen?')) { await db.del('meals', id); go('#heute'); } });
}

function erfassen() {
  draft ||= newEntry();
  const d = draft;
  d.followUps ||= []; d.bolusTime ??= ''; d.bolusUnits ??= ''; d.kinds ||= { meal: true };
  const K = d.kinds;
  const entryChips = `<div class="chips">${Object.entries(ENTRY).map(([k, l]) => `<button type="button" data-entry="${k}" aria-pressed="${!!K[k]}">${l}</button>`).join('')}</div>`;
  const bzSec = K.bz ? `<div class="card"><strong>Zucker</strong><div class="two"><label>Wert (mg/dl)<input inputmode="numeric" id="bzValue" value="${esc(d.bzIn.value)}"></label><div>${chips('bzsrc', BZ_SOURCES, d.bzIn.source)}</div></div></div>` : '';
  const actSec = K.act ? `<div class="card"><strong>Aktivität</strong>${chips('akind', ACT_KINDS, d.actIn.kind)}<div class="muted">Intensität</div>${chips('alevel', INTENS, d.actIn.intensity)}
      <label>Ende<input type="datetime-local" id="actEnd" value="${esc(d.actIn.end)}"></label></div>` : '';
  view.innerHTML = `<div class="row"><button id="cancel">Abbrechen</button><strong>${d.editing ? 'Mahlzeit bearbeiten' : 'Neuer Eintrag'}</strong><span></span></div>
    ${d.editing ? '' : entryChips}
    <label>${K.meal ? 'Essbeginn' : 'Zeitpunkt'}<input type="datetime-local" id="time" value="${esc(d.time)}"></label>
    ${bzSec}${actSec}
    ${K.meal ? `<h2>Mahlzeit</h2>${d.photo ? `<img class="photo" src="${safePhoto(d.photo)}" alt="Foto der Mahlzeit">` : ''}
    <div class="btn filebtn">${d.photo ? 'Foto ersetzen' : 'Foto aufnehmen'}<input type="file" accept="image/*" id="photo" aria-label="Foto der Mahlzeit"></div>
    ${chips('type', TYPES, d.type)}
    <div class="card">${d.items.map((i, n) => `<div class="card" style="padding:0">
        <div class="row"><strong>${esc(i.name)}</strong><strong data-kh="${n}">${fmt(itemKh(i))} g KH</strong></div>
        <div class="row"><input inputmode="decimal" data-amount="${n}" value="${esc(String(i.raw ?? i.amount).replace('.', ','))}" aria-label="Menge" style="width:90px">
          <select data-unit="${n}" aria-label="Einheit"><option value="g" ${i.mode === 'g' ? 'selected' : ''}>g</option>${i.portions.map((p, k) => `<option value="${k}" ${i.mode === 'portion' && i.portion.name === p.name ? 'selected' : ''}>× ${esc(p.name)} (${fmt(p.grams)} g)</option>`).join('')}</select>
          <button data-remove="${n}" aria-label="Entfernen">✕</button></div></div>`).join('')}
      <button id="pick">+ Lebensmittel oder Barcode</button>
      <label>Zusätzliche KH ohne Lebensmittel (g)<input inputmode="decimal" id="extra" value="${esc(d.extraKh)}"></label>
      <div class="row"><strong>Summe</strong><span class="big" id="sum"></span></div>
      ${chips('certainty', SOURCES, d.certainty)}</div>
    <label>Bezeichnung<input id="name" value="${esc(d.name)}"></label>
    <div class="muted">Fett und Eiweiß</div>${chips('fatProtein', FATS, d.fatProtein)}
    ${d.glucose ? `<label>Zucker vorher (mg/dl)<input inputmode="numeric" id="glucose" value="${esc(d.glucose)}"></label>` : ''}
    <div class="card"><strong>Insulin</strong>
      <div class="two"><label>Bolus um<input type="datetime-local" id="bolusTime" value="${esc(d.bolusTime)}"></label><label>Bolus (IE)<input inputmode="decimal" id="bolusUnits" value="${esc(d.bolusUnits)}" placeholder="optional"></label></div>
      <div class="two"><button type="button" id="bolusNow">Bolus jetzt</button><button type="button" id="bolusMeal">Zum Essbeginn</button></div>
      <div class="muted" id="gap"></div></div>
    ${chips('context', CONTEXT, d.context)}
    <label>Notiz<textarea id="note" rows="2">${esc(d.note)}</textarea></label>` : ''}
    <div class="error" id="err" role="alert"></div><button class="primary" id="save">Speichern</button>`;
  const sum = () => { if (!K.meal) return; const kh = mealKh(d); $('#sum').textContent = `${fmt(kh)} g · ${fmt(ke(kh))} KE`; $('#gap').textContent = d.bolusTime && d.time ? gapText(minutes(d.time, d.bolusTime)) : ''; };
  sum();
  on('#cancel', 'click', () => { draft = null; go('#heute'); });
  on('[data-entry]', 'click', (e, el) => { K[el.dataset.entry] = !K[el.dataset.entry]; erfassen(); });
  on('#bzValue', 'input', e => { d.bzIn.value = e.target.value; });
  on('#actEnd', 'input', e => { d.actIn.end = e.target.value; });
  for (const [g, k, o] of [['bzsrc', 'source', 'bzIn'], ['akind', 'kind', 'actIn'], ['alevel', 'intensity', 'actIn']])
    on(`[data-${g}]`, 'click', (e, el) => { d[o][k] = el.getAttribute(`data-${g}`); view.querySelectorAll(`[data-${g}]`).forEach(b => b.setAttribute('aria-pressed', b === el)); });
  on('#photo', 'change', async (e) => { const f = e.target.files[0]; if (!f) return; try { d.photo = await shrink(f); erfassen(); } catch { $('#err').textContent = 'Das Foto konnte nicht gelesen werden.'; } });
  for (const [g, key] of [['type', 'type'], ['certainty', 'certainty'], ['fatprotein', 'fatProtein']])
    on(`[data-${g}]`, 'click', (e, el) => { const v = el.getAttribute(`data-${g}`); d[key] = key === 'fatProtein' && d[key] === v ? '' : v; erfassen(); });
  on('[data-context]', 'click', (e, el) => { const v = el.dataset.context; d.context = d.context.includes(v) ? d.context.filter(x => x !== v) : [...d.context, v]; erfassen(); });
  on('[data-amount]', 'input', (e, el) => { const i = d.items[el.dataset.amount]; i.raw = el.value; i.amount = num(el.value) ?? 0; view.querySelector(`[data-kh="${el.dataset.amount}"]`).textContent = `${fmt(itemKh(i))} g KH`; sum(); });
  on('[data-unit]', 'change', (e, el) => { const i = d.items[el.dataset.unit]; if (el.value === 'g') { i.mode = 'g'; i.amount = i.portion?.grams ?? 100; } else { i.mode = 'portion'; i.portion = i.portions[el.value]; i.amount = 1; } delete i.raw; erfassen(); });
  on('[data-remove]', 'click', (e, el) => { d.items.splice(el.dataset.remove, 1); erfassen(); });
  for (const [s, k] of [['#extra', 'extraKh'], ['#name', 'name'], ['#time', 'time'], ['#glucose', 'glucose'], ['#note', 'note'], ['#bolusTime', 'bolusTime'], ['#bolusUnits', 'bolusUnits']]) on(s, 'input', (e) => { d[k] = e.target.value; sum(); });
  on('#bolusNow', 'click', () => { d.bolusTime = localInput(new Date()); $('#bolusTime').value = d.bolusTime; sum(); });
  on('#bolusMeal', 'click', () => { d.bolusTime = d.time; $('#bolusTime').value = d.bolusTime; sum(); });
  on('#pick', 'click', () => { pickForMeal = true; go('#lebensmittel'); });
  on('#save', 'click', async () => {
    const err = t => { $('#err').textContent = t; };
    if (!K.meal && !K.bz && !K.act) return err('Bitte Mahlzeit, Zucker oder Aktivität auswählen.');
    if (!d.time) return err('Bitte einen Zeitpunkt angeben.');
    const bzv = num(d.bzIn?.value);
    if (K.bz && (bzv === null || !Number.isInteger(bzv) || bzv < 20 || bzv > 600)) return err('Zucker: bitte einen ganzen Wert zwischen 20 und 600 mg/dl eingeben.');
    if (K.act && (!d.actIn.end || d.actIn.end <= d.time)) return err('Aktivität: das Ende muss nach dem Zeitpunkt liegen.');
    if (K.meal) {
    if (d.items.some(i => num(i.raw ?? i.amount) === null || i.amount <= 0)) return err('Bitte bei jedem Lebensmittel eine Menge größer 0 angeben.');
    if (d.extraKh.trim() && num(d.extraKh) === null) return err('Zusätzliche KH: bitte eine Zahl eingeben.');
    if (!d.items.length && !d.extraKh.trim() && !d.photo) return err('Bitte mindestens ein Foto, ein Lebensmittel oder KH angeben.');
    if (!d.time) return err('Bitte den Essbeginn angeben.');
    if (d.bolusUnits.trim() && num(d.bolusUnits) === null) return err('Bolus: bitte eine Zahl in IE eingeben.');
    }
    d.items.forEach(i => delete i.raw);
    const { kinds, bzIn, actIn, editing, ...meal } = d;
    try {
      if (K.meal) await db.put('meals', meal);
      if (K.bz) await db.put('glucose', { id: uid(), value: bzv, time: d.time, source: bzIn.source, note: '' });
      if (K.act) await db.put('activity', { id: uid(), kind: actIn.kind, intensity: actIn.intensity, start: d.time, end: actIn.end, note: '' });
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
    <button class="primary" id="export">Sicherung herunterladen</button>
    <div class="btn filebtn">Sicherung einlesen<input type="file" id="import" accept=".json,application/json" aria-label="Sicherung einlesen"></div>
    <div id="msg" role="status"></div><p class="muted">Produktdaten: Open Food Facts (ODbL). Diese App dokumentiert nur und berechnet keine Insulindosis.</p>`;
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

function neu() { draft = newEntry(); location.replace('#erfassen'); }
const routes = { neu, heute, bz, akt, auswertung, mahlzeiten, detail, erfassen, lebensmittel, lm, scan, daten };
function render() {
  stopScan?.(); stopScan = null;
  const [name, arg] = location.hash.slice(1).split('/');
  const route = routes[name] ? name : 'heute';
  if (['heute', 'mahlzeiten', 'daten', 'bz', 'akt'].includes(route)) pickForMeal = false;
  document.querySelectorAll('#nav a').forEach(a => a.toggleAttribute('aria-current', a.hash === '#' + (['bz', 'akt'].includes(route) ? 'heute' : route === 'auswertung' ? 'mahlzeiten' : route)));
  scrollTo(0, 0);
  routes[route](arg);
}
addEventListener('hashchange', render);
render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

import { buildReport, mealsCsv, valuesCsv, tendency } from './report.mjs';
import assert from 'node:assert/strict';
const meal = (id, time, o = {}) => ({ id, time, type: 'Mittag', name: '', items: [], extraKh: '50', certainty: 'gewogen', context: [], glucose: '', bolusTime: time, bolusUnits: '', followUps: [], photo: '', note: '', fatProtein: '', ...o });
const g = (t, v, source = 'Sensor') => ({ time: t, value: v, source, note: '' });
const meals = [
  meal('a', '2026-12-01T12:00', { bolusUnits: '5' }),                                   // auswertbar, +10, 1 IE/KE
  meal('b', '2026-12-02T12:00', { certainty: 'geschätzt', bolusUnits: '6' }),            // auswertbar, +40, halb gewichtet
  meal('c', '2026-12-03T12:00', { bolusTime: '2026-12-03T12:50' }),                       // Bolus spät -> Gruppe "nach", +60
  meal('d', '2026-12-03T08:00', { type: 'Frühstück', bolusTime: '', bolusPending: true, name: '=SUMME(1)' }), // fehlt
  meal('e', '2026-11-20T12:00')                                                          // außerhalb
];
const glucose = [g('2026-12-01T11:55', 100), g('2026-12-01T15:00', 110, 'Import'), g('2026-12-02T11:55', 100), g('2026-12-02T15:00', 140), g('2026-12-03T11:55', 100), g('2026-12-03T15:00', 160), g('2026-12-03T07:55', 60), g('2026-11-20T11:50', 300)];
const acts = [{ id: 'x', kind: 'leicht aktiv', intensity: 'leicht', start: '2026-12-02T18:00', end: '2026-12-02T19:30', note: '' }];
const r = buildReport({ meals, glucose, acts }, '2026-12-01', '2026-12-03');
assert.equal(r.summary.meals, 4); assert.equal(r.summary.days, 3); assert.equal(r.summary.totalKh, 200); assert.equal(Math.round(r.summary.khPerDay * 10) / 10, 66.7);
assert.deepEqual(r.summary.byType.map(x => [x.type, x.n]), [['Frühstück', 1], ['Mittag', 3]]);
assert.equal(r.summary.glu.n, 7); assert.equal(Math.round(r.summary.glu.low), 14); assert.equal(Math.round(r.summary.glu.inRange), 86); assert.equal(r.summary.glu.sensor, 1);
assert.deepEqual(r.summary.acts, { 'Leichte Aktivität': { n: 1, hours: 1.5 } });
assert.equal(r.bolus.punctual, 50); assert.equal(r.bolus.late, 25); assert.equal(r.bolus.missing, 25);
const mittag = r.factor.find(f => f.type === 'Mittag');
assert.equal(mittag.n, 2); assert.equal(mittag.estimated, 1); assert.equal(mittag.final, 1);
assert.equal(Math.round(mittag.delta * 10) / 10, 20); // (10*1 + 40*0.5) / 1.5
assert.equal(mittag.tendency, 'passt (wenige Daten)'); assert.equal(mittag.ieProKe, 1.1); assert.equal(mittag.lateN, 1); assert.equal(mittag.lateDelta, 60);
assert.equal(tendency(35, 8), 'eher zu schwach'); assert.equal(tendency(-25, 8), 'eher zu stark'); assert.equal(tendency(null, 0), 'keine auswertbaren Mahlzeiten');
const c = mealsCsv(r);
assert.ok(c.startsWith('﻿Datum;Uhrzeit;Art')); assert.equal(c.trim().split('\r\n').length, 5);
assert.ok(c.includes(";'=SUMME(1);"), 'Formeln entschärft'); assert.ok(c.includes(';offen;'), 'offener Bolus'); assert.ok(c.includes(';0,5;'), 'Gewichtung mit Komma');
const v = valuesCsv(r); assert.equal(v.trim().split('\r\n').length, 9); assert.ok(v.includes('Aktivität;02.12.2026;18:00;02.12.2026 19:30;;Leichte Aktivität;niedrig'));
console.log('BERICHT OK');

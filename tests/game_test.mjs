import { quality, streaks, progress, reminders } from './logic.mjs';
import assert from 'node:assert/strict';
const meal = (id, time, o = {}) => ({ id, time, type: 'Mittag', items: [], extraKh: '50', certainty: 'gewogen', context: [], glucose: '', bolusTime: time, followUps: [], photo: '', ...o });
const g = (t, v) => ({ time: t, value: v, source: 'Sensor' });
const now = new Date('2026-12-03T18:00');
// Qualität
const glu = [g('2026-12-02T11:55', 110), g('2026-12-02T14:30', 120), g('2026-12-03T11:55', 100), g('2026-12-03T14:30', 115), g('2026-12-01T11:50', 100)];
let q = quality(meal('a', '2026-12-02T12:00'), glu); assert.equal(q.done, 4); assert.deepEqual(q.missing, ['Foto']);
q = quality(meal('b', '2026-12-02T12:00', { bolusTime: '', certainty: 'geschätzt' }), []); assert.equal(q.done, 0);
// Streaks: 01.12. unvollständig (kein Wert danach), 02. und 03. vollständig
const meals = [meal('m1', '2026-12-01T12:00'), meal('m2', '2026-12-02T12:00'), meal('m3', '2026-12-03T12:00')];
assert.deepEqual(streaks(meals, glu, now), { punctual: 3, days: 2 });
// Heute unvollständig zählt nicht, bricht aber nicht ab
assert.equal(streaks([...meals, meal('m4', '2026-12-03T17:00')], glu, now).days, 1);
// Später Bolus bricht die Pünktlich-Serie, offener Bolus der letzten 3 h nicht
assert.equal(streaks([...meals, meal('m5', '2026-12-03T16:00', { bolusTime: '2026-12-03T16:40' })], glu, now).punctual, 0);
assert.equal(streaks([...meals, meal('m6', '2026-12-03T16:30', { bolusTime: '', bolusPending: true })], glu, now).punctual, 3);
// Fortschritt
assert.deepEqual(progress(meals, glu, []), { Frühstück: 0, Mittag: 2, Abend: 0 });
// Erinnerungen
const r = reminders([meal('p', '2026-12-03T17:30', { bolusTime: '', bolusPending: true }), meal('x', '2026-12-03T15:00'), meal('y', '2026-12-03T12:00'), meal('z', '2026-12-01T12:00', { bolusTime: '', bolusPending: true })], glu, now);
assert.deepEqual(r.map(x => x.kind + x.m.id), ['boluspp'.replace('pp', 'p'), 'nachx']);
console.log('SPIEL OK');

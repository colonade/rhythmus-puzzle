import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh, attempt, isDue, dueIn, dueList, dueOrder, settleRound, pick, recentMiss, nextDue, sanitize, dayOf, INTERVALS, BOX_MAX } from '../public/js/learn.js';

const D = 86400000;
const T0 = new Date(2026, 11, 20, 10, 0).getTime(); // 20.12.2026, 10 Uhr Ortszeit
const CODES = ['1000', '1010', '111'];

test('Neues ist fällig; ein gelungener kalter Versuch hebt ins nächste Fach', () => {
  const L = fresh();
  assert.ok(isDue(L, 'played', '1000', T0));
  const r = attempt(L, 'played', '1000', true, T0);
  assert.deepEqual(r, { code: '1000', result: 'up', box: 1, next: 1 });
  assert.equal(isDue(L, 'played', '1000', T0 + 3600000), false, 'heute nicht noch einmal');
  assert.ok(isDue(L, 'played', '1000', T0 + D), 'morgen wieder');
});

test('Weitere Erfolge am selben Tag zählen nicht für den Aufstieg', () => {
  const L = fresh();
  attempt(L, 'played', '1000', true, T0);
  const again = attempt(L, 'played', '1000', true, T0 + 60000);
  assert.equal(again.result, 'none');
  assert.equal(again.box, 1);
});

test('Abstände 1, 2, 4, 8, 16 Tage; Fach 5 ist das letzte', () => {
  const L = fresh();
  let t = T0;
  for (let k = 0; k < 7; k++) {
    const r = attempt(L, 'heard', '111', true, t);
    assert.equal(r.result, 'up');
    assert.equal(r.box, Math.min(BOX_MAX, k + 1));
    assert.equal(r.next, INTERVALS[r.box - 1]);
    assert.equal(isDue(L, 'heard', '111', t + (r.next - 1) * D), false, 'einen Tag vorher noch nicht');
    t += r.next * D;
    assert.ok(isDue(L, 'heard', '111', t));
  }
});

test('Zu früh geübt: zählt nicht, weder hoch noch runter, aber der Fehler wird gemerkt', () => {
  const L = fresh();
  attempt(L, 'played', '1010', true, T0);
  attempt(L, 'played', '1010', true, T0 + D); // Fach 2, fällig in 2 Tagen
  const early = attempt(L, 'played', '1010', false, T0 + 2 * D);
  assert.equal(early.result, 'none');
  assert.equal(early.box, 2);
  assert.ok(recentMiss(L, 'played', '1010', T0 + 2 * D));
  assert.equal(dueIn(L, 'played', '1010', T0 + 2 * D), 1);
});

test('Misserfolg am fälligen Tag: ein Fach zurück, deutlich misslungen zwei; morgen wieder', () => {
  const L = fresh();
  let t = T0;
  for (let k = 0; k < 3; k++) { const r = attempt(L, 'played', '1000', true, t); t += r.next * D; }
  const a = attempt(L, 'played', '1000', false, t);
  assert.deepEqual([a.result, a.box, a.next], ['down', 2, 1]);
  assert.equal(isDue(L, 'played', '1000', t + 1000), false);
  const b = attempt(L, 'played', '1000', false, t + D, true);
  assert.deepEqual([b.result, b.box], ['down', 0]);
  const c = attempt(L, 'played', '1000', false, t + 2 * D, true);
  assert.equal(c.box, 0, 'nicht unter 0');
});

test('Runde beim Üben: zu wenige Töne zählen nicht; 90 % gelingt, unter 60 % fällt doppelt', () => {
  const L = fresh();
  L.played['111'] = { box: 3, last: T0 - 10 * D, tried: 0, miss: 0 };
  const out = settleRound(L, { 1000: { ok: 4, total: 4, extra: 0 }, 1010: { ok: 9, total: 10, extra: 0 }, 111: { ok: 4, total: 9, extra: 0 } }, T0);
  assert.deepEqual(out.map((r) => [r.code, r.result, r.box]).sort(), [['1010', 'up', 1], ['111', 'down', 1]]);
  assert.equal(L.played['1000'], undefined);
});

test('Fällige Liste und Reihenfolge: Überfälliges vor Zurückgefallenem vor Neuem', () => {
  const L = fresh();
  L.played['111'] = { box: 2, last: T0 - 9 * D, tried: 0, miss: 0 };
  L.played['1010'] = { box: 0, last: 0, tried: dayOf(T0 - D), miss: T0 - D };
  assert.deepEqual(dueList(L, 'played', CODES, T0), CODES);
  assert.deepEqual(dueOrder(L, 'played', CODES, T0), ['111', '1010', '1000']);
  attempt(L, 'played', '111', true, T0);
  assert.deepEqual(dueOrder(L, 'played', CODES, T0), ['1010', '1000']);
  assert.equal(nextDue(L, 'played', ['111'], T0), 4);
});

test('Gewichteter Zufall: nie das Teil von eben, Fälliges häufiger', () => {
  const L = fresh();
  for (const c of ['1010', '111']) attempt(L, 'heard', c, true, T0); // nicht mehr fällig
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const n = { 1000: 0, 1010: 0, 111: 0 };
  let last = null;
  for (let k = 0; k < 3000; k++) {
    const c = pick(L, 'heard', CODES, T0, last, rnd);
    assert.notEqual(c, last);
    n[c]++;
    last = c;
  }
  assert.ok(n['1000'] > n['1010'] * 1.3 && n['1000'] > n['111'] * 1.3, JSON.stringify(n));
  assert.equal(pick(L, 'heard', ['111'], T0, '111', rnd), '111', 'ein einziges Teil geht trotzdem');
});

test('Gespeichertes wird geprüft', () => {
  const isPiece = (c) => CODES.includes(c);
  const L = sanitize({ played: { 1000: { box: 9, last: T0, tried: 'x', miss: -1 }, quatsch: { box: 1 } }, heard: 5, mehr: 1 }, isPiece);
  assert.deepEqual(L, { played: { 1000: { box: 5, last: T0, tried: 0, miss: 0 } }, heard: {} });
  assert.deepEqual(sanitize('x', isPiece), fresh());
});

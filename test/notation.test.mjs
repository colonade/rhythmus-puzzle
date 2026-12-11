// SPDX-License-Identifier: GPL-3.0-or-later
// Tests für den Notensatz: Jede Stelle eines Teils ist eine Sechzehntel bzw. Triolenachtel,
// 1 eine Note, 0 eine Pause. Keine punktierten Werte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL, REST } from '../public/js/pieces.js';
import { events, beams, barSvg } from '../public/js/notation.js';

const G = { head: '', dot: '', flag8: '', flag16: '', r4: '', r8: '', r16: '' };

// Zeichen eines Schlags aus dem SVG (Takt: das Teil, dann drei Schläge Pause)
function beatSvg(code) {
  return barSvg([code, REST, REST, REST]).match(/<g class="nb" data-beat="0">(.*?)<\/g>/)[1];
}
const count = (s, g) => s.split('>' + g + '<').length - 1;

test('jede 1 ist eine Note, jede 0 gehört zu einer Pause; kein Punkt', () => {
  for (const code of ALL) {
    const ev = events(code);
    const notes = ev.filter((e) => !e.rest);
    assert.deepEqual(notes.map((e) => e.k), [...code].flatMap((c, k) => (c === '1' ? [k] : [])), code);
    assert.ok(notes.every((e) => e.len === 1), code + ': Noten eine Stelle lang');
    assert.equal(ev.reduce((a, e) => a + e.len, 0), code.length, code + ': füllt den Schlag');
    const s = beatSvg(code);
    assert.equal(count(s, G.head), notes.length, code);
    assert.equal(count(s, G.dot), 0, code + ': kein Punkt');
  }
});

test('Pausen: zusammengefasst nur auf einer Hälfte des Schlags', () => {
  const rests = (c) => events(c).filter((e) => e.rest).map((e) => e.len);
  assert.deepEqual(rests('1000'), [1, 2]); // Sechzehntelpause, Achtelpause
  assert.deepEqual(rests('1100'), [2]);
  assert.deepEqual(rests('0011'), [2]);
  assert.deepEqual(rests('0001'), [2, 1]);
  assert.deepEqual(rests('1001'), [1, 1]); // über die Mitte hinweg nicht zusammen
  assert.deepEqual(rests('0110'), [1, 1]);
  assert.deepEqual(rests('1010'), [1, 1]);
  assert.deepEqual(rests('100'), [1, 1]); // Triole: jede Pause einzeln
  assert.deepEqual(rests('001'), [1, 1]);
  assert.deepEqual(events(REST), [{ k: 0, len: 4, rest: true }]);
  const s = beatSvg('1000');
  assert.equal(count(s, G.r16), 1);
  assert.equal(count(s, G.r8), 1);
  assert.equal(count(beatSvg('100'), G.r8), 2);
});

test('Balken, Fähnchen und Stummel', () => {
  const flags = (c) => count(beatSvg(c), G.flag8) + count(beatSvg(c), G.flag16);
  for (const c of ['1000', '0100', '0010', '0001']) assert.equal(count(beatSvg(c), G.flag16), 1, c);
  for (const c of ['100', '010', '001']) assert.equal(count(beatSvg(c), G.flag8), 1, c);
  for (const c of ALL.filter((x) => x.split('1').length > 2)) {
    assert.equal(flags(c), 0, c + ': am Balken');
    assert.equal(beams(c).beamed.length, c.split('1').length - 1, c);
  }
  assert.deepEqual(beams('1111').second, [{ from: 0, to: 3 }]);
  assert.deepEqual(beams('1010').second, [{ from: 0, to: 0, stub: 'right' }, { from: 1, to: 1, stub: 'left' }]);
  assert.deepEqual(beams('1101').second, [{ from: 0, to: 1 }, { from: 2, to: 2, stub: 'left' }]);
  assert.deepEqual(beams('1011').second, [{ from: 0, to: 0, stub: 'right' }, { from: 1, to: 2 }]);
  assert.deepEqual(beams('110').second, []); // Triole: nur ein Balken
});

test('Triolen immer mit 3, Klammer wenn der Balken nicht durchgeht', () => {
  const three = (c) => beatSvg(c).includes('class="tuplet"');
  const bracket = (c) => (beatSvg(c).match(/<rect/g) || []).length;
  for (const c of ['100', '010', '001', '110', '011', '101', '111']) assert.ok(three(c), c);
  assert.ok(!three('1010'));
  // 111 und 101: Balken von der ersten bis zur letzten Stelle, keine Klammer (Hälse + Balken = Noten + 1)
  assert.equal(bracket('111'), 3 + 1);
  assert.equal(bracket('101'), 2 + 1);
  assert.equal(bracket('110'), 2 + 1 + 4);
});

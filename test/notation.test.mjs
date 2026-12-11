// SPDX-License-Identifier: GPL-3.0-or-later
// Tests für den Notensatz: Notenwerte, Punkte, Pausen, Balken und Triolen jedes Teils.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL, REST } from '../public/js/pieces.js';
import { events, beams, barSvg, REST_OF } from '../public/js/notation.js';

const DOT = '';
const FLAG8 = '';
const FLAG16 = '';
const HEAD = '';

// Notenwerte in Sechzehnteln (gerade Teile) bzw. Triolenachteln: so lang klingt jede Note
const LENGTHS = {
  '1000': [4], '1100': [1, 3], '1010': [2, 2], '1001': [3, 1], '0100': [3], '0110': [1, 2], '0101': [2, 1],
  '0010': [2], '0011': [1, 1], '0001': [1], '1110': [1, 1, 2], '1101': [1, 2, 1], '1011': [2, 1, 1],
  '0111': [1, 1, 1], '1111': [1, 1, 1, 1],
  '100': [3], '010': [2], '001': [1], '110': [1, 2], '011': [1, 1], '101': [2, 1], '111': [1, 1, 1],
};

test('events: Noten klingen bis zum nächsten Anschlag, Pause nur am Anfang', () => {
  for (const code of ALL) {
    const ev = events(code);
    assert.deepEqual(ev.filter((e) => !e.rest).map((e) => e.len), LENGTHS[code], code);
    assert.equal(ev.reduce((a, e) => a + e.len, 0), code.length, code + ': füllt den Schlag');
    assert.ok(ev.slice(1).every((e) => !e.rest), code + ': Pause höchstens am Anfang');
  }
  assert.deepEqual(events(REST), [{ k: 0, len: 4, rest: true }]);
});

// Zeichen eines Schlags aus dem SVG: der Takt aus vier gleichen Teilen, davon der erste Schlag
function beatSvg(code) {
  const svg = barSvg([code, REST, REST, REST]);
  const m = svg.match(/<g class="nb" data-beat="0">(.*?)<\/g>/);
  return m[1];
}
const count = (s, g) => s.split('>' + g + '<').length - 1;

test('Punkte: genau bei punktierten Achteln, nie bei Pausen', () => {
  const dotted = ['1100', '1001', '0100'];
  for (const code of ALL) {
    assert.equal(count(beatSvg(code), DOT), dotted.includes(code) ? 1 : 0, code);
  }
  for (const rests of Object.values(REST_OF[4])) assert.ok(rests.every(([g]) => g !== 'dot'));
  // drei Sechzehntel Pause: Achtel- und Sechzehntelpause, zusammen drei Stellen
  assert.deepEqual(REST_OF[4][3], [['rest8th', 2], ['rest16th', 1]]);
  for (const n of [3, 4]) {
    for (const [len, parts] of Object.entries(REST_OF[n])) assert.equal(parts.reduce((a, [, l]) => a + l, 0), Number(len));
  }
});

test('Punkt steht rechts vom Fähnchen, wenn die punktierte Note allein steht (0100)', () => {
  const s = beatSvg('0100');
  const x = (g) => Number(s.match(new RegExp('<text x="([\\d.]+)" y="[\\d.]+">' + g + '<'))[1]);
  assert.ok(x(DOT) > x(FLAG8) + 10, 'Punkt nicht unter dem Fähnchen');
  const s2 = beatSvg('1001');
  assert.equal(count(s2, FLAG8) + count(s2, FLAG16), 0, '1001 hängt am Balken');
});

test('Balken und Fähnchen', () => {
  const flags = (c) => count(beatSvg(c), FLAG8) + count(beatSvg(c), FLAG16);
  // allein stehende Achtel oder Sechzehntel haben ein Fähnchen, sonst Balken
  assert.equal(flags('0010'), 1);
  assert.equal(flags('0001'), 1);
  assert.equal(flags('0100'), 1);
  assert.equal(flags('001'), 1);
  assert.equal(flags('110'), 1); // Achtel + Viertel in der Triole
  for (const c of ['1100', '1010', '1001', '0110', '0101', '0011', '1110', '1101', '1011', '0111', '1111', '011', '111']) {
    assert.equal(flags(c), 0, c);
    assert.ok(beams(c).beamed.length >= 2, c);
  }
  // zweiter Balken: über benachbarte Sechzehntel, sonst Stummel zur Nachbarnote
  assert.deepEqual(beams('1111').second, [{ from: 0, to: 3 }]);
  assert.deepEqual(beams('1101').second, [{ from: 0, to: 0, stub: 'right' }, { from: 2, to: 2, stub: 'left' }]);
  assert.deepEqual(beams('1001').second, [{ from: 1, to: 1, stub: 'left' }]);
  assert.deepEqual(beams('1100').second, [{ from: 0, to: 0, stub: 'right' }]);
  assert.deepEqual(beams('1011').second, [{ from: 1, to: 2 }]);
  assert.deepEqual(beams('1010').second, []);
});

test('Köpfe und Triolen-3', () => {
  for (const code of ALL) assert.equal(count(beatSvg(code), HEAD), LENGTHS[code].length, code);
  const three = (c) => beatSvg(c).includes('class="tuplet"');
  for (const c of ['010', '001', '110', '011', '101', '111']) assert.ok(three(c), c);
  assert.ok(!three('100'), '100 ist eine Viertel');
  assert.ok(!three('1010'));
});

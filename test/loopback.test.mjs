// Messen ohne Spielen: nachgebaute Aufnahmen mit bekannter Verzögerung, Lautsprecher-Verfärbung,
// Nachhall, Rauschen und Störgeräuschen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  makeChirp, loopPings, measureLoop, evaluateLoop, joinCapture, findArrival,
  LOOP_N, LOOP_MIN, LOOP_FIRST_GAP, LOOP_GAP, CHIRP_DUR,
} from '../public/js/loopback.js';

let seed = 1;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function gauss() { return Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd()); }

// Zweipoliger Filter (RBJ), wie ihn ein kleiner Lautsprecher und ein Handymikrofon ungefähr bilden
function biquad(type, fc, rate, q = Math.SQRT1_2) {
  const w = (2 * Math.PI * fc) / rate;
  const al = Math.sin(w) / (2 * q);
  const c = Math.cos(w);
  const a0 = 1 + al;
  const b = type === 'lp' ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : [(1 + c) / 2, -(1 + c), (1 + c) / 2];
  const a = [-2 * c, 1 - al];
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => {
    const y = (b[0] * x + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2) / a0;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

// Baut die Aufnahme: jeder Ton kommt nach `delay` an, verfärbt, mit Echos, dazu Rauschen.
// from: Zeit des ersten aufgenommenen Abtastwerts (die Aufnahme beginnt vor dem ersten Ton).
function record({ rate = 48000, delay, echoes = [], noise = 0.002, gain = 0.2, pings, t0 = 10, drop = [], extra = [] }) {
  const tpl = makeChirp(rate);
  const from = t0 - 0.3;
  const len = Math.round((pings[pings.length - 1] + 1.4 + 0.3) * rate);
  const data = new Float32Array(len);
  const put = (at, amp) => {
    const st = (at - from) * rate;
    const i0 = Math.floor(st);
    const f = st - i0; // Verzögerung auch zwischen zwei Abtastwerten
    for (let i = 0; i < tpl.length; i++) {
      const j = i0 + i;
      if (j >= 0 && j + 1 < len) { data[j] += amp * tpl[i] * (1 - f); data[j + 1] += amp * tpl[i] * f; }
    }
  };
  pings.forEach((p, i) => {
    if (drop.includes(i)) return;
    put(t0 + p + delay, gain);
    for (const [d, a] of echoes) put(t0 + p + delay + d, gain * a);
  });
  // Lautsprecher und Mikrofon: unten und oben beschnitten
  const hp1 = biquad('hp', 700, rate, 1.2), hp2 = biquad('hp', 300, rate), lp = biquad('lp', 7000, rate);
  for (let i = 0; i < len; i++) data[i] = lp(hp2(hp1(data[i]))) + noise * gauss();
  for (const [at, amp] of extra) { // Störgeräusch: kurzer Knall
    const i0 = Math.round((t0 + at - from) * rate);
    for (let i = 0; i < 0.03 * rate && i0 + i < len; i++) data[i0 + i] += amp * gauss() * Math.exp(-i / (0.006 * rate));
  }
  // in Stücken wie aus dem Worklet
  const chunks = [];
  for (let i = 0; i < len; i += 2048) chunks.push({ data: data.slice(i, i + 2048), from: from + i / rate });
  return { rec: joinCapture(chunks, rate), tpl, abs: pings.map((p) => t0 + p) };
}

function run(opts) {
  const { rec, tpl, abs } = record(opts);
  return evaluateLoop(measureLoop(rec, abs, tpl));
}

test('Messtöne: unregelmäßige Abstände, nach dem ersten lange Stille', () => {
  seed = 3;
  const p = loopPings(rnd);
  assert.equal(p.length, LOOP_N);
  assert.equal(p[1], LOOP_FIRST_GAP);
  const gaps = p.slice(2).map((t, i) => t - p[i + 1]);
  for (const g of gaps) assert.ok(g >= LOOP_GAP[0] - 1e-9 && g <= LOOP_GAP[1] + 1e-9, String(g));
  assert.ok(new Set(gaps.map((g) => g.toFixed(3))).size > 5, 'nicht gleichmäßig');
  assert.equal(makeChirp(48000).length, Math.round(CHIRP_DUR * 48000));
});

test('Messen ohne Spielen: trifft die Verzögerung auf eine halbe Millisekunde, auch zwischen zwei Abtastwerten', () => {
  seed = 5;
  const pings = loopPings(rnd);
  for (const delay of [0.0213, 0.0874, 0.13125]) {
    const r = run({ delay, pings });
    assert.equal(r.ok, true, String(delay));
    assert.equal(r.n, LOOP_N);
    assert.ok(Math.abs(r.offset - delay * 1000) <= 0.5 + 0.5, r.offset + ' statt ' + delay * 1000);
    assert.ok(r.scatter < 0.2, 'Streuung ' + r.scatter);
  }
});

test('Messen ohne Spielen: lauteres Echo von der Wand zählt nicht, der direkte Schall zählt', () => {
  seed = 6;
  const pings = loopPings(rnd);
  const r = run({ delay: 0.06, pings, echoes: [[0.004, 0.8], [0.011, 1.4], [0.03, 0.9], [0.09, 0.6]] });
  assert.equal(r.ok, true);
  assert.equal(r.offset, 60);
});

test('Messen ohne Spielen: große Verzögerung (Bluetooth) wird nicht um einen Abstand verkürzt', () => {
  seed = 7;
  const pings = loopPings(rnd);
  for (const delay of [0.38, 0.52, 0.72, 0.95]) {
    const r = run({ delay, pings });
    assert.equal(r.ok, true, delay + ' s');
    assert.equal(r.offset, Math.round(delay * 1000), delay + ' s');
  }
});

test('Messen ohne Spielen: leise und verrauscht noch richtig, in Stille nichts', () => {
  seed = 8;
  const pings = loopPings(rnd);
  const quiet = run({ delay: 0.1, pings, gain: 0.02, noise: 0.01 });
  assert.equal(quiet.ok, true, JSON.stringify(quiet.dbs.map((d) => Math.round(d))));
  assert.equal(quiet.offset, 100);
  const none = run({ delay: 0.1, pings, gain: 0, noise: 0.01 });
  assert.equal(none.ok, false);
  assert.equal(none.reason, 'nichts');
});

test('Messen ohne Spielen: Störgeräusche und fehlende Töne', () => {
  seed = 9;
  const pings = loopPings(rnd);
  // Knall kurz vor dem ersten Ton und mitten in der Messung
  const r = run({ delay: 0.075, pings, extra: [[-0.1, 0.5], [pings[4] + 0.07, 0.5], [pings[7] + 0.2, 0.8]] });
  assert.equal(r.ok, true);
  assert.equal(r.offset, 75);
  // erster Ton fehlt: grobe Verzögerung vom zweiten
  const r2 = run({ delay: 0.075, pings, drop: [0] });
  assert.equal(r2.ok, true);
  assert.equal(r2.offset, 75);
  assert.equal(r2.n, LOOP_N - 1);
  // zu viele fehlen
  const r3 = run({ delay: 0.075, pings, drop: [0, 2, 3, 4, 5, 6] });
  assert.equal(r3.reason, 'wenige');
  assert.ok(r3.n < LOOP_MIN);
});

test('Messen ohne Spielen: einzelne Ausreißer fallen heraus, viele gleichmäßig verteilte nicht', () => {
  const r = (lags) => evaluateLoop(lags.map((l) => ({ lag: l / 1000, db: 30 })));
  const glitch = r([50, 50.1, 49.9, 50, 62, 50.2, 50, 38, 50.1, 49.9, 75, 50]);
  assert.equal(glitch.ok, true);
  assert.equal(glitch.offset, 50);
  assert.equal(glitch.outliers, 3);
  assert.equal(glitch.n, 9);
  // wirklich unruhig: kein klarer Kern, wird abgelehnt
  const wild = r([40, 47, 53, 44, 58, 50, 61, 39, 55, 46, 52, 43]);
  assert.equal(wild.ok, false);
  assert.equal(wild.reason, 'streuung');
  // zu viele Ausreißer: zu wenige bleiben
  assert.equal(r([50, 50, 50, 50, 50, 50, 50, 70, 80, 90, 30, 20]).reason, 'wenige');
});

test('Messen ohne Spielen: bei 44,1, 96 und 192 kHz', () => {
  seed = 10;
  const pings = loopPings(rnd);
  for (const rate of [44100, 96000, 192000]) {
    const r = run({ delay: 0.0457, pings, rate });
    assert.equal(r.ok, true, String(rate));
    assert.ok(Math.abs(r.offset - 45.7) <= 1, rate + ': ' + r.offset);
  }
});

test('Messen ohne Spielen: Bereich außerhalb der Aufnahme liefert nichts statt Unsinn', () => {
  const rec = joinCapture([{ data: new Float32Array(4800), from: 1 }], 48000);
  assert.equal(findArrival(rec, makeChirp(48000), 5, 0, 0.5), null);
  assert.equal(joinCapture([], 48000).data.length, 0);
});

test('Selbstmessung beim Einzählen: drei hohe Töne, Verzögerung weicht von der gespeicherten ab', async () => {
  const { measureRound, CHIRP_HIGH } = await import('../public/js/loopback.js');
  const rate = 48000;
  const tpl = makeChirp(rate, CHIRP_HIGH);
  const from = 9.7;
  const data = new Float32Array(Math.round(3 * rate));
  seed = 12;
  for (let i = 0; i < data.length; i++) data[i] = 0.003 * gauss();
  const pings = [10.3, 10.9, 11.5];
  const truth = 0.1162; // gespeichert waren 146 ms, heute sind es 116
  for (const p of pings) {
    const st = Math.round((p + truth - from) * rate);
    for (let i = 0; i < tpl.length; i++) data[st + i] += 0.1 * tpl[i];
  }
  const rec = { data, from, rate };
  const r = measureRound(rec, pings, tpl, 0.146);
  assert.equal(r.ok, true);
  assert.equal(r.n, 3);
  assert.ok(Math.abs(r.lag - truth) < 0.0005, String(r.lag));
  // Kopfhörer: nichts zu hören
  const quiet = { data: data.map(() => 0.003 * gauss()), from, rate };
  const q = measureRound(quiet, pings, tpl, 0.146);
  assert.equal(q.ok, false);
  assert.equal(q.lag, null);
});

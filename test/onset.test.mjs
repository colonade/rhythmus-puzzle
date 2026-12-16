// Aufruf: node --test test/onset.test.mjs
// Prüft die Anschlag-Erkennung. Die Hörweise "Bass" läuft über Aufnahmen eines echten
// E-Basses (test/fixtures, siehe LIESMICH.txt dort), die zu Tonfolgen zusammengesetzt
// werden; die Töne der App, Rauschen und Klatschen sind künstlich erzeugt. Das ersetzt
// keinen Test mit dem eigenen Instrument im eigenen Raum.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { SENSITIVITY as SENS } from '../public/js/sensitivity.js';

const FS = 48000;
const source = readFileSync(new URL('../public/js/onset-worklet.js', import.meta.url), 'utf8');

let lastInfo = []; // Zusatzmeldungen des letzten Laufs
let lastLevels = []; // Pegel der Anschläge des letzten Laufs

let lastPending = []; // vorläufige Meldungen des letzten Laufs

// Lässt den Prozessor außerhalb des Browsers über ein Signal laufen und sammelt die Anschläge.
// reference: Lautstärke der Töne des Spielers, wie sie die App aus der Kalibrierung mitgibt.
// rate: Abtastrate des Signals.
function detect(signal, kind, sens = 'mittel', reference = 0, rate = FS, expect = [], bpm = 0) {
  const onsets = [];
  const levels = [];
  const pending = [];
  const info = []; // erkannt, aber nicht gewertet: Abdämpfen, zu schwache Ansätze
  const post = (m) => {
    if (m.t !== undefined) { onsets.push(m.t); levels.push(m.level); }
    else if (m.pending !== undefined) pending.push(m.pending);
    else info.push(m);
  };
  const sandbox = {
    sampleRate: rate,
    currentTime: 0,
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage: post, onmessage: null }; } },
    registerProcessor: (name, cls) => { sandbox.Processor = cls; },
    Math,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  const proc = new sandbox.Processor({ processorOptions: { kind, ...SENS[kind][sens], reference } });
  for (const e of expect) proc.port.onmessage({ data: { expect: e } }); // hier erwartet der Takt einen Ton
  if (bpm) proc.port.onmessage({ data: { bpm } }); // Tempo der Runde
  for (let i = 0; i + 128 <= signal.length; i += 128) {
    sandbox.currentTime = i / rate;
    proc.process([[signal.subarray(i, i + 128)]]);
  }
  lastInfo = info;
  lastLevels = levels;
  lastPending = pending;
  return onsets;
}

// ---------- künstliche Klänge ----------

let seed = 12345;
// Jeder Test beginnt mit demselben Zufall, egal in welcher Reihenfolge die Tests laufen.
beforeEach(() => { seed = 12345; });
function rand() { // fester Zufall, damit die Tests immer gleich laufen
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296 * 2 - 1;
}

function silence(seconds, noise = 0.002) {
  const s = new Float32Array(Math.floor(seconds * FS));
  for (let i = 0; i < s.length; i++) s[i] = rand() * noise;
  return s;
}

// Gezupfter Basston: Grundton mit Obertönen, die schneller ausklingen als der Grundton,
// dazu ein kurzes Anschlaggeräusch. Beim nächsten Ton (nextAt) wird die Saite kurz vorher
// gedämpft, wie beim Zupfen derselben Saite.
function bassNote(s, at, f0, amp, nextAt = Infinity, damp = true) {
  const parts = [1, 0.7, 0.5, 0.35, 0.25, 0.18, 0.12, 0.08];
  const start = Math.floor(at * FS);
  for (let i = start; i < s.length; i++) {
    const t = (i - start) / FS;
    let gate = Math.min(1, t / 0.003);
    if (damp && at + t > nextAt - 0.012) gate *= Math.exp(-(at + t - (nextAt - 0.012)) / 0.004);
    if (t > 2.5) break;
    let v = 0;
    for (let h = 0; h < parts.length; h++) v += parts[h] * Math.exp(-t * (h + 1) / 0.9) * Math.sin(2 * Math.PI * f0 * (h + 1) * t);
    if (t < 0.006) v += 0.5 * rand() * (1 - t / 0.006); // Finger oder Plektrum
    s[i] += amp * gate * v * 0.4;
  }
}

// Die Töne der App klingen bis auf ein Fünfhundertstel aus, bevor sie enden: Ein Ton, der
// mittendrin abbricht, knackt, und das Knacken reicht bis in die Tiefen.
const FADE = 0.002;

// Hochpass 2. Ordnung wie der BiquadFilter des Browsers.
function highpass(fc) {
  const w = (2 * Math.PI * fc) / FS;
  const alpha = Math.sin(w) / (2 * Math.SQRT1_2);
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  const f = { b0: (1 + cos) / 2 / a0, b1: -(1 + cos) / a0, b2: (1 + cos) / 2 / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0, z1: 0, z2: 0 };
  return (x) => {
    const y = f.b0 * x + f.z1;
    f.z1 = f.b1 * x - f.a1 * y + f.z2;
    f.z2 = f.b2 * x - f.a2 * y;
    return y;
  };
}

function hat(s, at, amp) { // Rauschen oberhalb von 7 kHz, 30 ms, wie die Hi-Hat der App
  const start = Math.floor(at * FS);
  const f1 = highpass(7000);
  const f2 = highpass(7000);
  for (let i = start; i < start + 0.03 * FS && i < s.length; i++) {
    const t = (i - start) / FS;
    const rise = t < 0.0015 ? 0.5 - 0.5 * Math.cos((Math.PI * t) / 0.0015) : 1; // setzt weich ein, wie in der App
    s[i] += amp * rise * f2(f1(rand())) * FADE ** (t / 0.03);
  }
}

function beep(s, at, freq, dur, amp) { // Klick oder hoher Ton der App, weich einsetzend
  const start = Math.floor(at * FS);
  for (let i = start; i < start + dur * FS && i < s.length; i++) {
    const t = (i - start) / FS;
    const rise = t < 0.008 ? 0.5 - 0.5 * Math.cos((Math.PI * t) / 0.008) : 1; // wie in der App
    s[i] += amp * rise * Math.sin(2 * Math.PI * freq * t) * FADE ** (Math.max(0, t - 0.008) / (dur - 0.008));
  }
}

function clap(s, at, amp) { // breitbandiger Knall, 40 ms
  const start = Math.floor(at * FS);
  for (let i = start; i < start + 0.04 * FS && i < s.length; i++) {
    const t = (i - start) / FS;
    s[i] += amp * rand() * Math.min(1, t / 0.001) * Math.exp(-t / 0.01);
  }
}

// Was die App in der Hörweise "Bass" selbst abspielt: Klick, Hi-Hat auf Sechzehnteln, Vorspielen.
function appSounds(s, bpm, beats, amp) {
  const bd = 60 / bpm;
  for (let b = 0; b < beats; b++) {
    beep(s, 0.5 + b * bd, b % 4 === 0 ? 3951 : 3136, 0.04, amp);
    for (let k = 0; k < 4; k++) {
      hat(s, 0.5 + (b + k / 4) * bd, amp * (k === 0 ? 1 : 0.5));
      beep(s, 0.5 + (b + k / 4) * bd, 2349, 0.035, amp); // Vorspielen: Holzblock, zwei Teiltöne
      beep(s, 0.5 + (b + k / 4) * bd, 3729, 0.02, amp * 0.4);
    }
  }
}

// Vergleicht erkannte mit gespielten Anschlägen.
function compare(onsets, played) {
  const delays = [];
  const used = new Set();
  for (const p of played) {
    const j = onsets.findIndex((o, k) => !used.has(k) && o >= p - 0.03 && o <= p + 0.045);
    if (j >= 0) { used.add(j); delays.push(onsets[j] - p); }
  }
  return {
    found: delays.length,
    extra: onsets.length - used.size,
    spread: delays.length ? Math.max(...delays) - Math.min(...delays) : 0,
    maxDelay: delays.length ? Math.max(...delays) : 0,
  };
}

// ---------- echte Aufnahmen ----------

function fixture(name) {
  const b = readFileSync(new URL('./fixtures/' + name + '.s16', import.meta.url));
  const out = new Float32Array(b.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = b.readInt16LE(i * 2) / 32768;
  return out;
}

// Setzt Aufnahmen zu einer Folge zusammen. Ein neuer Ton stoppt den vorigen 15 ms vorher,
// wie der Finger, der die Saite zum Zupfen berührt. { daempfen } stoppt den Ton und legt
// das aufgenommene Geräusch der abgedämpften Saite darüber.
// { ton, klingt: true } lässt den vorigen Ton weiterklingen (andere Saite, nicht abgedämpft);
// { ton, stopp: true } stoppt ihn erst im Moment des neuen Anschlags.
function folge(events, seconds, gain = 0.5) {
  const out = silence(seconds, 0.0005);
  const voices = [];
  for (const e of events) {
    if (!e.klingt) for (const v of voices) if (v.end === Infinity) v.end = e.ton && !e.stopp ? e.t - 0.015 : e.t;
    voices.push({ s: fixture(e.ton || e.daempfen), start: Math.floor(e.t * FS), end: Infinity });
  }
  for (const v of voices) {
    const endI = v.end === Infinity ? Infinity : Math.floor(v.end * FS);
    for (let i = 0; i < v.s.length && v.start + i < out.length; i++) {
      const o = v.start + i;
      let g = gain;
      if (o > endI) {
        g *= Math.exp(-(o - endI) / FS / 0.005);
        if (g < 1e-5) break;
      }
      out[o] += g * v.s[i];
    }
  }
  return out;
}

// Rechnet ein Signal auf eine andere Abtastrate um (lineare Zwischenwerte; für die tiefen Töne,
// auf die es hier ankommt, genau genug).
function resample(s, rate) {
  const n = Math.floor((s.length * rate) / FS);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * FS) / rate;
    const j = Math.floor(x);
    const f = x - j;
    out[i] = (s[j] || 0) * (1 - f) + (s[j + 1] || 0) * f;
  }
  return out;
}

const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];

// Zeitfehler jedes erkannten Tons in ms (erkannt − gespielt)
function errors(onsets, played) {
  return played.map((p) => {
    const o = onsets.find((x) => Math.abs(x - p) < 0.06);
    return o === undefined ? null : (o - p) * 1000;
  }).filter((e) => e !== null);
}

// Der Takt aus der Diagnose: 51 BPM, 1100 0000 1100 0000. Zweimal derselbe Ton im
// Sechzehntel-Abstand, auf der Pause wird abgedämpft.
function paare(gain) {
  const bd = 60 / 51;
  const events = [];
  const played = [];
  const damped = [];
  for (let k = 0; k < 4; k++) {
    const t = 0.6 + k * 2 * bd;
    events.push({ t, ton: 'a-1' }, { t: t + bd / 4, ton: 'a-2' }, { t: t + bd, daempfen: k % 2 ? 'daempfen-2' : 'daempfen-1' });
    played.push(t, t + bd / 4);
    damped.push(t + bd);
  }
  return { signal: folge(events, 0.6 + 8 * bd + 0.5, gain), played, damped };
}

// ---------- Hörweise "Bass" ----------

test('Bass: derselbe Ton zweimal kurz hintereinander, dann abgedämpft (echte Aufnahme)', () => {
  const { signal, played, damped } = paare(0.5);
  const r = compare(detect(signal, 'bass'), played);
  assert.equal(r.found, played.length);
  assert.ok(r.extra <= 1, r.extra + ' Anschläge zu viel');
  assert.ok(r.spread < 0.008, 'Streuung ' + Math.round(r.spread * 1000) + ' ms');
  const rejected = lastInfo.filter((m) => m.damped !== undefined && damped.some((d) => Math.abs(m.damped - d) < 0.06));
  assert.ok(rejected.length >= 3, 'nur ' + rejected.length + ' von 4 Abdämpf-Geräuschen aussortiert');
});

test('Bass: dasselbe 18 dB leiser, und mit hoher Empfindlichkeit noch einmal 12 dB leiser', () => {
  const quiet = paare(0.015);
  assert.equal(compare(detect(quiet.signal, 'bass', 'hoch'), quiet.played).found, quiet.played.length);
  const { signal, played } = paare(0.06);
  const r = compare(detect(signal, 'bass'), played);
  assert.equal(r.found, played.length);
  assert.ok(r.extra <= 1, r.extra + ' Anschläge zu viel');
  assert.ok(r.spread < 0.008, 'Streuung ' + Math.round(r.spread * 1000) + ' ms');
});

test('Bass: tiefes E in Sechzehnteln bei 120 BPM, bei sechs verschiedenen Rauschmustern (echte Aufnahme)', () => {
  const step = 60 / 120 / 4;
  const played = Array.from({ length: 12 }, (_, i) => 0.6 + i * step);
  for (const s0 of [1, 2, 3, 4, 5, 6]) {
    seed = s0;
    const signal = folge(played.map((t, i) => ({ t, ton: i % 2 ? 'e-2' : 'e-1' })), 0.6 + 12 * step + 0.8);
    for (const sens of ['mittel', 'hoch']) {
      const r = compare(detect(signal, 'bass', sens), played);
      assert.equal(r.found, played.length, 'Rauschmuster ' + s0 + ', ' + sens);
      assert.equal(r.extra, 0, 'Rauschmuster ' + s0 + ', ' + sens);
      assert.ok(r.spread < 0.008, 'Streuung ' + Math.round(r.spread * 1000) + ' ms');
    }
  }
});

test('Bass: schnell wiederholte tiefe Töne nach der Kalibrierung gelten nicht als zu leise', () => {
  // Kalibrierung wie in der App: 16 Viertel bei 72 BPM, Bezug = Median der Lautstärken
  const bd = 60 / 72;
  const cal = Array.from({ length: 16 }, (_, i) => 0.6 + i * bd);
  detect(folge(cal.map((t, i) => ({ t, ton: i % 2 ? 'e-2' : 'e-1' })), 0.6 + 16 * bd + 0.8), 'bass');
  assert.equal(lastLevels.length, 16);
  const reference = median(lastLevels);
  for (const bpm of [60, 80, 100, 120]) {
    const step = 60 / bpm / 4;
    const played = Array.from({ length: 16 }, (_, i) => 0.6 + i * step);
    const signal = folge(played.map((t, i) => ({ t, ton: i % 2 ? 'e-2' : 'e-1' })), 0.6 + 16 * step + 0.8);
    for (const sens of ['mittel', 'hoch']) {
      const r = compare(detect(signal, 'bass', sens, reference), played);
      assert.equal(r.found, played.length, bpm + ' BPM, ' + sens + ': ' + lastInfo.filter((m) => m.why === 'leise').length + '× zu leise');
    }
  }
});

test('Bass: genaue Zeit, wenn der vorige Ton erst im Moment des neuen Anschlags endet', () => {
  // A und E abwechselnd; die alte Saite klingt bis zum neuen Anschlag. Ihr Pulsieren sah für das
  // alte Verfahren (bis 0.20) wie ein Anschlag aus: 26 % der Töne lagen mehr als 5 ms daneben.
  const played = [];
  let t = 0.6;
  for (let i = 0; i < 120; i++) { played.push(t); t += 0.3 + (rand() + 1) * 0.05; }
  const names = ['a-1', 'e-1', 'a-2', 'e-2'];
  const signal = folge(played.map((p, i) => ({ t: p, ton: names[i % 4], stopp: true })), t + 1, 0.3);
  const e = errors(detect(signal, 'bass'), played);
  assert.ok(e.length >= 118, 'nur ' + e.length + ' von 120 erkannt');
  const off5 = e.filter((x) => Math.abs(x) > 5).length;
  assert.ok(off5 <= 0.15 * e.length, off5 + ' von ' + e.length + ' Tönen mehr als 5 ms daneben');
  assert.ok(Math.abs(median(e)) < 3, 'im Mittel ' + median(e).toFixed(1) + ' ms daneben');
});

test('Bass: Zeit bleibt im Mittel richtig, wenn alle Saiten weiterklingen', () => {
  // Schwerster Fall: kein Ton wird abgedämpft. Einzelne Töne liegen hier noch deutlich daneben.
  const played = [];
  let t = 0.6;
  for (let i = 0; i < 120; i++) { played.push(t); t += 0.3 + (rand() + 1) * 0.05; }
  const names = ['a-1', 'e-1', 'a-2', 'e-2'];
  const signal = folge(played.map((p, i) => ({ t: p, ton: names[i % 4], klingt: true })), t + 1, 0.3);
  const e = errors(detect(signal, 'bass'), played);
  assert.ok(e.length >= 116, 'nur ' + e.length + ' von 120 erkannt');
  assert.ok(Math.abs(median(e)) < 3, 'im Mittel ' + median(e).toFixed(1) + ' ms daneben');
  const off20 = e.filter((x) => Math.abs(x) > 20).length;
  assert.ok(off20 <= 0.12 * e.length, off20 + ' von ' + e.length + ' Tönen mehr als 20 ms daneben');
});

test('Bass: vor jedem gewerteten Ton kommt eine vorläufige Meldung', () => {
  const { signal, played } = paare(0.5);
  const onsets = detect(signal, 'bass');
  assert.equal(compare(onsets, played).found, played.length);
  for (const o of onsets) assert.ok(lastPending.some((p) => Math.abs(p - o) < 0.04), 'keine vorläufige Meldung zu ' + o.toFixed(3));
});

test('Bass: nach Stille liegt schon die vorläufige Meldung auf der genauen Zeit', () => {
  // Der erste Ton jedes Paars kommt nach dem Abdämpfen aus der Stille.
  const { signal, played } = paare(0.5);
  const onsets = detect(signal, 'bass');
  const first = played.filter((_, i) => i % 2 === 0);
  for (const p of first) {
    const o = onsets.find((x) => Math.abs(x - p) < 0.04);
    const pre = lastPending.find((x) => Math.abs(x - p) < 0.06);
    assert.ok(o !== undefined && pre !== undefined, 'Ton bei ' + p.toFixed(3));
    assert.ok(Math.abs(pre - o) < 0.004, 'vorläufig ' + Math.round((pre - o) * 1000) + ' ms neben der genauen Zeit');
  }
});

test('Bass: arbeitet bei 44,1, 96 und 192 kHz wie bei 48 kHz', () => {
  const { signal, played } = paare(0.5);
  const step = 60 / 120 / 4;
  const fast = Array.from({ length: 12 }, (_, i) => 0.6 + i * step);
  const fastSignal = folge(fast.map((t, i) => ({ t, ton: i % 2 ? 'e-2' : 'e-1' })), 0.6 + 12 * step + 0.8);
  for (const rate of [44100, 96000, 192000]) {
    for (const [s, p] of [[signal, played], [fastSignal, fast]]) {
      const r = compare(detect(resample(s, rate), 'bass', 'mittel', 0, rate), p);
      assert.equal(r.found, p.length, rate + ' Hz');
      assert.ok(r.extra <= 1, rate + ' Hz: ' + r.extra + ' zu viel');
      assert.ok(r.spread < 0.008, rate + ' Hz: Streuung ' + Math.round(r.spread * 1000) + ' ms');
    }
  }
});

test('Bass und Klatschen: ein ungültiger Abtastwert legt die Erkennung nicht lahm', () => {
  const { signal, played } = paare(0.5);
  signal[Math.floor(1.0 * FS)] = NaN;
  signal[Math.floor(2.0 * FS)] = Infinity;
  assert.equal(compare(detect(signal, 'bass'), played).found, played.length);
  const claps = Array.from({ length: 8 }, (_, i) => 0.5 + i * 0.25);
  const s = silence(3);
  claps.forEach((p) => clap(s, p, 0.5));
  s[Math.floor(0.3 * FS)] = NaN;
  assert.equal(compare(detect(s, 'hell'), claps).found, claps.length);
});

test('Bass: gespielte Töne werden trotz lauter App-Töne aus dem Lautsprecher richtig erkannt', () => {
  const { signal, played } = paare(0.2);
  appSounds(signal, 102, 16, 0.5); // Hi-Hat, Klick und hoher Ton, lauter als der Bass
  const r = compare(detect(signal, 'bass'), played);
  assert.equal(r.found, played.length);
  // Neben so lauten App-Tönen rutscht das Abdämpfen gelegentlich als Anschlag durch.
  assert.ok(r.extra <= 2, r.extra + ' Anschläge zu viel');
  assert.ok(r.spread < 0.008, 'Streuung ' + Math.round(r.spread * 1000) + ' ms');
});

test('Bass: was viel leiser ist als die Töne beim Kalibrieren, zählt erst nicht, nach wenigen Sekunden wieder', () => {
  const { signal, played } = paare(0.03);
  assert.equal(compare(detect(signal, 'bass'), played).found, played.length, 'ohne Bezug werden die leisen Töne gewertet');
  const usual = lastLevels.slice().sort((a, b) => a - b)[Math.floor(lastLevels.length / 2)];
  const got = detect(signal, 'bass', 'mittel', usual * 10);
  const early = played.filter((t) => t < 2);
  const late = played.filter((t) => t > 5.5);
  assert.equal(compare(got.filter((t) => t < 2), early).found, 0, 'mit zehnmal lauterem Bezug anfangs nicht');
  const quiet = lastInfo.filter((m) => m.why === 'leise');
  assert.ok(quiet.length >= early.length, 'nur ' + quiet.length + ' Meldungen „zu leise"');
  assert.ok(quiet.every((m) => m.level < m.gate), 'Pegel und nötiger Pegel werden mitgemeldet');
  // Früher blieb der zu hohe Bezug 15 Sekunden und mehr: Dann schien die Erkennung eingefroren.
  assert.equal(compare(got.filter((t) => t > 5.5), late).found, late.length, 'der zu hohe Bezug klingt in wenigen Sekunden ab');
  assert.equal(compare(detect(signal, 'bass', 'mittel', usual), played).found, played.length, 'mit passendem Bezug wieder alle');
});

test('Bass: nach lauten ersten Tönen werden leisere weiter gewertet (Handy regelt nach)', () => {
  // Erst zwei laute Töne, dann zwanzigmal leiser (Mikrofon-Regelung nach der Stille, -26 dB)
  const played = [];
  const s = silence(13);
  for (let k = 0; k < 24; k++) {
    const t = 0.5 + k * 0.5;
    played.push(t);
    bassNote(s, t, [55, 73.4, 82.4, 98][k % 4], k < 2 ? 0.6 : 0.03, t + 0.5, true); // jeder Ton endet beim nächsten
  }
  const plain = compare(detect(s, 'bass'), played).found;
  const hinted = compare(detect(s, 'bass', 'mittel', 0, FS, played.map((t) => t + 0.005)), played).found;
  // Vorher (lautester Ton als Bezug, 15 s Halbwertszeit) waren es in beiden Fällen nur die zwei lauten.
  assert.ok(plain >= 10, 'ohne Erwartung nach einigen Sekunden wieder: ' + plain); // -26 dB brauchen etwa 8 s
  assert.ok(hinted >= played.length - 1, 'mit erwarteten Tönen fast alle: ' + hinted);
});

test('Bass: die Empfindlichkeit „niedrig" verlangt deutlichere Anschläge als „hoch"', () => {
  const { signal, played } = paare(0.008); // sehr leise gespielt
  assert.equal(compare(detect(signal, 'bass', 'hoch'), played).found, played.length);
  assert.deepEqual(detect(signal, 'bass', 'niedrig'), []);
  assert.ok(lastInfo.some((m) => m.why === 'leise'), 'gemeldet wird, dass es zu leise war');
});

test('Bass: neuer Ton auf anderer Saite, während der vorige weiterklingt', () => {
  const played = [0.5, 0.75, 1.0, 1.25];
  const s = silence(2.5);
  [55, 82.4, 110, 73.4].forEach((f, i) => bassNote(s, played[i], f, 0.3, Infinity, false));
  const r = compare(detect(s, 'bass'), played);
  assert.equal(r.found, 4);
  assert.equal(r.extra, 0);
});

test('Bass: Klick, Hi-Hat und hoher Ton der App lösen nichts aus, auch laut', () => {
  const s = silence(5);
  appSounds(s, 100, 6, 0.5);
  assert.deepEqual(detect(s, 'bass'), []);
  assert.deepEqual(detect(s, 'bass', 'hoch'), [], 'auch bei hoher Empfindlichkeit');
});

test('Bass: was von lauten App-Tönen verzerrt in den Tiefen ankommt, zählt nicht als Anschlag', () => {
  // Lautsprecher und Mikrofon verzerren leicht; aus einem hohen Ton wird dabei auch ein tiefer Stoß.
  const s = silence(5);
  appSounds(s, 100, 6, 0.5);
  for (let i = 0; i < s.length; i++) s[i] += 0.03 * s[i] * s[i];
  for (const sens of ['mittel', 'hoch']) {
    assert.deepEqual(detect(s, 'bass', sens), [], sens);
    assert.ok(lastInfo.some((m) => m.why === 'leise' && m.gate > 0.005), sens + ': gemeldet als zu leise neben den App-Tönen');
  }
});

test('Bass: leises Rauschen allein löst nichts aus', () => {
  assert.deepEqual(detect(silence(3, 0.004), 'bass'), []);
});

// ---------- Hörweise "hell" ----------

test('Bass: erwartete Töne – derselbe Ton noch einmal angeschlagen zählt, Klingen allein nicht', () => {
  // Ein Ton klingt durch; an den erwarteten Stellen passiert nichts: kein zweiter Anschlag.
  const ring = silence(3);
  bassNote(ring, 0.5, 55, 1, Infinity, false);
  assert.equal(detect(ring, 'bass', 'hoch', 0, FS, [0.5, 0.794, 1.088, 1.382]).length, 1);
  // Rauschen und App-Töne lösen auch an erwarteten Stellen nichts aus
  const quiet = silence(3);
  appSounds(quiet, 51, 4, 0.3);
  assert.equal(detect(quiet, 'bass', 'hoch', 0, FS, [0.5, 0.794, 1.676, 1.97]).length, 0);
  // Derselbe Ton leiser nachgeschlagen, ohne abzudämpfen: mit Erwartung erkannt, genau genug
  const re = silence(3);
  bassNote(re, 0.5, 55, 1, Infinity, false);
  bassNote(re, 0.794, 55, 0.35, Infinity, false);
  const got = detect(re, 'bass', 'hoch', 0, FS, [0.5, 0.794]);
  assert.equal(got.length, 2, 'zwei Töne: ' + got.map((t) => t.toFixed(3)));
  assert.ok(Math.abs(got[1] - 0.794) < 0.03, 'Zeit ' + got[1].toFixed(3));
});

// Fuß, der mitklopft: dumpfer Schlag auf den Boden, schwingt kurz bei gut 100 Hz nach (so in einer
// echten Aufnahme: nach 60–90 ms schon 10 bis 12 dB leiser)
function thump(s, at, amp) {
  const start = Math.floor(at * FS);
  for (let i = start; i < start + 0.25 * FS && i < s.length; i++) {
    const t = (i - start) / FS;
    s[i] += amp * Math.min(1, t / 0.002) * Math.exp(-t / 0.025) * (Math.sin(2 * Math.PI * 110 * t) + 0.6 * Math.sin(2 * Math.PI * 170 * t) + 0.4 * rand());
  }
}

test('Bass: ein Fuß, der mitklopft, zählt nicht; Töne auf denselben Schlägen schon', () => {
  const s = silence(4);
  const played = [0.5, 1.7, 2.9];
  for (const at of played) bassNote(s, at, 55, 1, at + 0.45); // nach knapp einer halben Sekunde abgedämpft
  for (const at of [1.1, 2.3, 3.5]) thump(s, at, 0.5); // auf den leeren Schlägen
  for (const at of played) thump(s, at, 0.5); // und gleichzeitig mit den Tönen
  const r = compare(detect(s, 'bass', 'hoch'), played);
  assert.equal(r.found, played.length);
  assert.equal(r.extra, 0, r.extra + ' zu viel');
  assert.ok(lastInfo.filter((m) => m.why === 'kurz').length >= 2, 'Fußschläge als kurz gemeldet');
  // auch während ein Ton noch klingt (Viertel, dann Pause, der Ton klingt in die Pause hinein)
  const ring = silence(4);
  const notes = [0.5, 2.9];
  for (const at of notes) bassNote(ring, at, 55, 0.4, at + 1.5); // leiser Ton, kräftiger Fuß
  for (const at of [1.1, 1.7, 2.3, 3.5]) thump(ring, at, 0.8);
  const r2 = compare(detect(ring, 'bass', 'hoch'), notes);
  assert.equal(r2.found, notes.length);
  assert.equal(r2.extra, 0, r2.extra + ' zu viel, während der Ton klingt');
});

test('Bass: bei schnellem Tempo ist das Nachklang-Fenster kürzer; verworfene Nachklänge werden gemeldet', () => {
  // 150 BPM, Sechzehntel (100 ms), laut und etwas leiser im Wechsel, verschiedene Töne
  const s = silence(3);
  const played = [];
  const tones = [55, 73.4, 82.4, 61.7];
  for (let k = 0; k < 12; k++) {
    const at = 0.5 + k * 0.1;
    played.push(at);
    bassNote(s, at, tones[k % 4], k % 2 ? 0.55 : 1, at + 0.1);
  }
  const slow = compare(detect(s, 'bass', 'hoch'), played);
  const echoSlow = lastInfo.filter((m) => m.why === 'echo').length;
  const fast = compare(detect(s, 'bass', 'hoch', 0, FS, [], 150), played);
  const echoFast = lastInfo.filter((m) => m.why === 'echo').length;
  assert.ok(echoSlow >= 1, 'ohne Tempo als Nachklang verworfen und gemeldet: ' + echoSlow);
  assert.equal(echoFast, 0, 'mit Tempo 150 kein Nachklang bei 100 ms Abstand');
  assert.ok(fast.found > slow.found, fast.found + ' gegen ' + slow.found);
  assert.ok(fast.extra <= 1, fast.extra + ' zu viel');
});

test('Hell: Klatschen in Achteln bei 120 BPM', () => {
  const played = Array.from({ length: 12 }, (_, i) => 0.5 + i * 0.25);
  const s = silence(4);
  played.forEach((p) => clap(s, p, 0.5));
  const r = compare(detect(s, 'hell'), played);
  assert.equal(r.found, 12);
  assert.equal(r.extra, 0);
  assert.ok(r.spread < 0.006, 'Streuung ' + Math.round(r.spread * 1000) + ' ms');
});

test('Hell: hört die App-Töne mit, deshalb sind hier Kopfhörer nötig', () => {
  const s = silence(3);
  appSounds(s, 100, 2, 0.5);
  assert.ok(detect(s, 'hell').length >= 4);
});

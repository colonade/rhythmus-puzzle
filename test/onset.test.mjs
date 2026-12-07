// Aufruf: node --test test/onset.test.mjs
// Prüft die Anschlag-Erkennung. Die Hörweise "Bass" läuft über Aufnahmen eines echten
// E-Basses (test/fixtures, siehe LIESMICH.txt dort), die zu Tonfolgen zusammengesetzt
// werden; die Töne der App, Rauschen und Klatschen sind künstlich erzeugt. Das ersetzt
// keinen Test mit dem eigenen Instrument im eigenen Raum.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const FS = 48000;
const source = readFileSync(new URL('../public/js/onset-worklet.js', import.meta.url), 'utf8');

let lastInfo = []; // Zusatzmeldungen des letzten Laufs
let lastLevels = []; // Pegel der Anschläge des letzten Laufs

// Lässt den Prozessor außerhalb des Browsers über ein Signal laufen und sammelt die Anschläge.
// Dieselben Stufen wie in public/js/mic.js.
const SENS = {
  bass: { niedrig: { threshold: 0.002, fluxMin: 9, breadthMin: 6 }, mittel: { threshold: 0.0007, fluxMin: 6.5, breadthMin: 5 }, hoch: { threshold: 0.0003, fluxMin: 5, breadthMin: 4 } },
  hell: { mittel: { threshold: 0.012 } },
};

// reference: Lautstärke der Töne des Spielers, wie sie die App aus der Kalibrierung mitgibt.
function detect(signal, kind, sens = 'mittel', reference = 0) {
  const onsets = [];
  const levels = [];
  const info = []; // erkannt, aber nicht gewertet: Abdämpfen, zu schwache Ansätze
  const sandbox = {
    sampleRate: FS,
    currentTime: 0,
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage: (m) => (m.t !== undefined ? (onsets.push(m.t), levels.push(m.level)) : info.push(m)), onmessage: null }; } },
    registerProcessor: (name, cls) => { sandbox.Processor = cls; },
    Math,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  const proc = new sandbox.Processor({ processorOptions: { kind, ...SENS[kind][sens], reference } });
  for (let i = 0; i + 128 <= signal.length; i += 128) {
    sandbox.currentTime = i / FS;
    proc.process([[signal.subarray(i, i + 128)]]);
  }
  lastInfo = info;
  lastLevels = levels;
  return onsets;
}

// ---------- künstliche Klänge ----------

let seed = 12345;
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

// Was die App in der Hörweise "Bass" selbst abspielt: Klick, Hi-Hat auf Sechzehnteln, hoher Ton.
function appSounds(s, bpm, beats, amp) {
  const bd = 60 / bpm;
  for (let b = 0; b < beats; b++) {
    beep(s, 0.5 + b * bd, b % 4 === 0 ? 3951 : 3136, 0.04, amp);
    for (let k = 0; k < 4; k++) {
      hat(s, 0.5 + (b + k / 4) * bd, amp * (k === 0 ? 1 : 0.5));
      beep(s, 0.5 + (b + k / 4) * bd, 2637, 0.1, amp);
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
function folge(events, seconds, gain = 0.5) {
  const out = silence(seconds, 0.0005);
  const voices = [];
  for (const e of events) {
    for (const v of voices) if (v.end === Infinity) v.end = e.ton ? e.t - 0.015 : e.t;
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

test('Bass: tiefes E in Sechzehnteln bei 120 BPM (echte Aufnahme)', () => {
  const step = 60 / 120 / 4;
  const played = Array.from({ length: 12 }, (_, i) => 0.6 + i * step);
  const signal = folge(played.map((t, i) => ({ t, ton: i % 2 ? 'e-2' : 'e-1' })), 0.6 + 12 * step + 0.8);
  const r = compare(detect(signal, 'bass'), played);
  assert.equal(r.found, played.length);
  assert.equal(r.extra, 0);
  assert.ok(r.spread < 0.008, 'Streuung ' + Math.round(r.spread * 1000) + ' ms');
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

test('Bass: was viel leiser ist als die Töne beim Kalibrieren, zählt nicht und wird als zu leise gemeldet', () => {
  const { signal, played } = paare(0.03);
  assert.equal(compare(detect(signal, 'bass'), played).found, played.length, 'ohne Bezug werden die leisen Töne gewertet');
  const usual = lastLevels.slice().sort((a, b) => a - b)[Math.floor(lastLevels.length / 2)];
  assert.deepEqual(detect(signal, 'bass', 'mittel', usual * 10), [], 'mit zehnmal lauterem Bezug nicht');
  const quiet = lastInfo.filter((m) => m.why === 'leise');
  assert.ok(quiet.length >= played.length, 'nur ' + quiet.length + ' Meldungen „zu leise"');
  assert.ok(quiet.every((m) => m.level < m.gate), 'Pegel und nötiger Pegel werden mitgemeldet');
  assert.equal(compare(detect(signal, 'bass', 'mittel', usual), played).found, played.length, 'mit passendem Bezug wieder alle');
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

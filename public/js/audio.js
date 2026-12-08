// SPDX-License-Identifier: GPL-3.0-or-later
// Audio-Ausgabe über Web Audio. Töne werden auf der Audio-Uhr vorausgeplant,
// nie per setTimeout ausgelöst.
//
// Zeitmessung: Es gibt genau eine Uhr für alles, was bewertet wird, nämlich die
// geglättete Audio-Uhr (now, at). Sie enthält bewusst keine vom Browser gemeldete
// Verzögerung. Wie viel später man einen Ton hört und ein Schlag ankommt, misst
// allein die Kalibrierung.

import { makeChirp } from './loopback.js?v=0.27';

let ctx = null;
const live = new Set();

// ctx.currentTime springt in Blöcken vorwärts, je nach Gerät um wenige oder viele
// Millisekunden. Direkt nach einem Sprung stimmt es; dazwischen bleibt es stehen.
// Die Differenz zur Systemuhr, über die letzte Sekunde nach oben begrenzt, ergibt
// deshalb eine glatte Uhr, egal wie grob die Blöcke sind.
// Fällt die Audio-Uhr einmal zurück (Aussetzer: ein Block geht verloren), wäre dieser Höchstwert
// eine Sekunde lang zu groß. Deshalb gilt: Liegt alles aus der letzten Viertelsekunde deutlich
// unter dem Höchstwert, werden die älteren Messpunkte verworfen.
const WINDOW_MS = 1000;
const RECENT_MS = 250;
let samples = []; // [Systemzeit in ms, currentTime minus Systemzeit in s]
let base = 0;
let raster = 0;
let resets = 0; // wie oft die Uhr nach einem Aussetzer neu aufgesetzt wurde (für die Diagnose)

// iPhone und iPad behandeln den Ton einer Webseite als Nebengeräusch: Der Stummschalter an der
// Seite schaltet ihn ab. Mit dieser Angabe gilt er als Wiedergabe wie bei einer Musik-App.
// Für das Mikrofon braucht es 'play-and-record'. Andere Browser kennen die Angabe nicht.
export function audioSession(type) {
  try {
    if (navigator.audioSession && navigator.audioSession.type !== type) navigator.audioSession.type = type;
  } catch (err) { /* dann bleibt es bei der Vorgabe des Browsers */ }
}

export function getCtx() {
  if (!ctx) {
    audioSession('playback');
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('Web Audio wird von diesem Browser nicht unterstützt.');
    // Großer Puffer: Mit 'interactive' und auch mit 'balanced' riss der Ton auf einem Android-Handy
    // ab, sobald das Gerät kurz beschäftigt war, und knackte; nach jedem Aussetzer war außerdem die
    // Verzögerung eine andere. Die Verzögerung selbst misst die App und rechnet sie heraus; Töne
    // werden 0,3 s im Voraus geplant, das reicht auch für einen großen Puffer.
    ctx = new AC({ latencyHint: 'playback' });
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => { /* startet beim nächsten Klick */ });
  return ctx;
}

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Vor jeder Runde: warten, bis der Ton wirklich läuft, und die Uhr neu aufsetzen.
// Solange der Audio-Kontext noch anläuft, steht seine Zeit still; eine vorher
// gemessene Differenz wäre um die Anlaufzeit falsch. Nichts hier darf hängen bleiben.
export async function ready() {
  const c = getCtx();
  if (c.state !== 'running') {
    await Promise.race([c.resume().catch(() => {}), wait(1500)]);
  }
  const start = c.currentTime;
  const until = performance.now() + 500;
  while (c.currentTime === start && performance.now() < until) await wait(10);
  samples = [];
  for (let i = 0; i < 12; i++) {
    sync();
    await wait(5);
  }
  return c;
}

// Uhr nachführen. Wird beim Planen der Töne und bei jeder Zeitabfrage aufgerufen.
export function sync() {
  const p = performance.now();
  const d = ctx.currentTime - p / 1000;
  while (samples.length && p - samples[0][0] > WINDOW_MS) samples.shift();
  samples.push([p, d]);
  let max = -Infinity;
  let min = Infinity;
  let recentMax = -Infinity;
  let recentMin = Infinity;
  let recentN = 0;
  for (const s of samples) {
    if (s[1] > max) max = s[1];
    if (s[1] < min) min = s[1];
    if (p - s[0] <= RECENT_MS) {
      recentN++;
      if (s[1] > recentMax) recentMax = s[1];
      if (s[1] < recentMin) recentMin = s[1];
    }
  }
  // Aussetzer: Die letzte Viertelsekunde liegt geschlossen tiefer als der Höchstwert, und zwar um
  // fast so viel wie das übliche Springen der Uhr (90 % davon, mindestens 3 ms). In einer Simulation
  // mit Blöcken von 3 bis 43 ms setzte das ohne Aussetzer höchstens einmal in zwei Minuten falsch an,
  // und nach einem Aussetzer lag die Uhr nur noch ein Viertel so lange daneben wie vorher.
  if (recentN >= 6 && max - recentMax > Math.max(0.003, 0.9 * (recentMax - recentMin)) && samples[0][0] < p - RECENT_MS) {
    samples = samples.filter((s) => p - s[0] <= RECENT_MS);
    max = recentMax;
    min = recentMin;
    resets++;
  }
  base = max;
  raster = max - min;
}

// Audio-Uhr jetzt, in derselben Zeitrechnung wie die geplanten Töne.
export function now() {
  sync();
  return performance.now() / 1000 + base;
}

// Audio-Uhr zum Zeitpunkt eines Eingabe-Ereignisses (event.timeStamp).
// Der Zeitstempel des Browsers ist genauer als der Moment, in dem das Programm drankommt. Er muss
// aber auf derselben Uhr laufen wie performance.now(). In Safari weichen die beiden nach längerer
// Zeit (Gerät im Ruhezustand) teils auseinander. Deshalb wird geprüft, wie weit die Stempel der
// letzten Tipps hinter „jetzt" lagen: normal sind 0 bis 10 ms. Liegen sie alle weiter weg oder in
// der Zukunft, gilt für diese Sitzung der Moment, in dem das Programm drankommt.
const STAMP_KEEP = 20;
const STAMP_MAX_MS = 40;
let stampLags = []; // performance.now() minus timeStamp der letzten Tipps, ms
let stampSource = 'Browser';
export function at(stamp) {
  sync();
  const p = performance.now();
  const lag = p - stamp;
  if (stamp > 0 && Number.isFinite(lag)) {
    stampLags.push(lag);
    if (stampLags.length > STAMP_KEEP) stampLags.shift();
  }
  // Schon ein einzelner passender Stempel zeigt, dass beide Uhren zusammenpassen.
  const best = stampLags.reduce((m, v) => (Math.abs(v) < Math.abs(m) ? v : m), Infinity);
  const trusted = stampLags.length < 3 || (best >= -2 && best <= STAMP_MAX_MS);
  stampSource = trusted ? 'Browser' : 'Programm (Zeitstempel des Browsers unbrauchbar)';
  // Passen die Uhren zusammen, gilt der Stempel auch dann, wenn das Programm erst spät drankommt
  // (Seite hing kurz): Gerade dann ist er genauer als „jetzt". Nur mehr als eine Sekunde alte
  // Stempel sind verdächtig.
  const usable = trusted && stamp > 0 && lag >= -2 && lag < 1000;
  return (usable ? stamp : p) / 1000 + base;
}

export function outputLatency() {
  return ctx ? ctx.outputLatency || ctx.baseLatency || 0 : 0;
}

// Wie lange ein Ton von der Audio-Uhr bis zum Lautsprecher braucht, für die Anzeige. Meldet der
// Browser keine Tonverzögerung (Safari), sagt getOutputTimestamp, welcher Zeitpunkt der Audio-Uhr
// gerade zu hören ist. Einzelne Werte schwanken um einige Millisekunden; es gilt der Median der
// letzten. Unplausible Werte zählen nicht. null: nichts bekannt.
const lagRing = [];
export function heardLag() {
  if (!ctx) return null;
  if (ctx.outputLatency > 0) return ctx.outputLatency;
  try {
    const o = ctx.getOutputTimestamp ? ctx.getOutputTimestamp() : null;
    if (o && o.performanceTime > 0 && o.contextTime > 0) {
      const d = ctx.currentTime - (o.contextTime + (performance.now() - o.performanceTime) / 1000);
      if (d > -0.005 && d < 0.5) {
        lagRing.push(d);
        if (lagRing.length > 31) lagRing.shift();
      }
    }
  } catch (err) { /* nicht verfügbar */ }
  if (lagRing.length >= 5) return Math.max(0, lagRing.slice().sort((a, b) => a - b)[lagRing.length >> 1]);
  return ctx.baseLatency > 0 ? ctx.baseLatency : null;
}

// Angaben des Browsers, nur für die Diagnose.
export function info() {
  if (!ctx) return null;
  const out = { state: ctx.state, sampleRate: ctx.sampleRate, baseLatency: ctx.baseLatency, outputLatency: ctx.outputLatency, raster, resets, stampSource, stampOk: stampLags.length < 3 ? null : stampSource === 'Browser' };
  try {
    const o = ctx.getOutputTimestamp();
    if (o && o.performanceTime > 0) out.positionBehind = ctx.currentTime - (o.contextTime + (performance.now() - o.performanceTime) / 1000);
  } catch (err) { /* nicht verfügbar */ }
  return out;
}

// In der Mikrofon-Hörweise "Bass" spielt die App alle eigenen Töne oberhalb von 2 kHz
// und lässt sie weich einsetzen. Dann liegt im Bereich, auf den das Mikrofon hört
// (bis etwa 1,3 kHz), nichts von der App, auch wenn sie über Lautsprecher läuft.
let high = false;
export function setHigh(on) {
  high = !!on;
}

// Anstieg in Form einer halben Kosinuswelle
const RISE = Float32Array.from({ length: 33 }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * i) / 32));
const SOFT_LEAD = 0.004;

function blip(t, freq, dur, vol, type, soft) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  if (soft) {
    // 8 ms weicher Anstieg: Ein hart einsetzender Ton knackt, und das Knacken reicht bis in die Tiefen.
    // Er beginnt 4 ms früher, damit die halbe Lautstärke (der Einsatz, den man hört) auf t liegt.
    t -= SOFT_LEAD;
    g.gain.setValueCurveAtTime(RISE.map((x) => x * vol), t, 0.008);
  } else {
    g.gain.setValueAtTime(vol, t);
  }
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g);
  g.connect(ctx.destination);
  o.onended = () => { live.delete(o); g.disconnect(); };
  live.add(o);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export function click(t, accent) {
  if (high) blip(t, accent ? 3951 : 3136, 0.04, 0.2, 'sine', true);
  else blip(t, accent ? 2000 : 1500, 0.03, 0.2, 'sine');
}

// Vorspielen: kurz und perkussiv wie ein Holzblock. Ein langer, weicher Ton wird später gehört,
// als er beginnt (bei bassartigen Tönen 12 bis 23 ms), und gibt neben dem Klick einen zweiten,
// verschobenen Anker; mit ihm wurde ungenauer gespielt. Zwei Teiltöne in nicht harmonischem
// Verhältnis klingen nach Holz und unterscheiden sich vom Klick (ein reiner Sinus).
export function tone(t) {
  if (high) {
    // Hörweise Bass: alles über 2 kHz, damit das Mikrofon es nicht für einen Basston hält.
    // Der weiche Einsatz (halbe Lautstärke auf t) verhindert ein Knacken bis in die Tiefen.
    blip(t, 2349, 0.035, 0.3, 'sine', true);
    blip(t, 3729, 0.02, 0.12, 'sine', true);
  } else {
    blip(t, 1047, 0.035, 0.32, 'sine');
    blip(t, 2794, 0.018, 0.14, 'sine');
  }
}

// Messton für die Kalibrierung ohne Spielen: setzt schlagartig ein, damit das Mikrofon
// seinen Beginn auf die Millisekunde trifft, und ist lauter als der Klick.
// Messton für „Messen ohne Spielen": kurzer Gleitton, beginnt genau bei t (siehe loopback.js)
// band: Frequenzbereich (Standard: loopback.js CHIRP_F); vol: Lautstärke
const chirpBufs = new Map();
export function chirp(t, band, vol = 0.6) {
  const key = (band || []).join('-') + '@' + ctx.sampleRate;
  if (!chirpBufs.has(key)) {
    const d = makeChirp(ctx.sampleRate, band || undefined);
    const b = ctx.createBuffer(1, d.length, ctx.sampleRate);
    b.copyToChannel(d, 0);
    chirpBufs.set(key, b);
  }
  const src = ctx.createBufferSource();
  const g = ctx.createGain();
  src.buffer = chirpBufs.get(key);
  g.gain.value = vol;
  src.connect(g);
  g.connect(ctx.destination);
  src.onended = () => { live.delete(src); g.disconnect(); };
  live.add(src);
  src.start(t);
}

// Rauschen als Grundlage für Hi-Hat und Snare
let noise = null;
function noiseBuffer() {
  if (!noise) {
    const n = Math.floor(ctx.sampleRate * 0.5);
    noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
  }
  return noise;
}

// Rauschen oberhalb von freq. Zwei Hochpässe hintereinander, damit darunter fast nichts übrig bleibt.
function burst(t, dur, vol, freq) {
  const src = ctx.createBufferSource();
  const f1 = ctx.createBiquadFilter();
  const f2 = ctx.createBiquadFilter();
  const g = ctx.createGain();
  src.buffer = noiseBuffer();
  f1.type = 'highpass';
  f2.type = 'highpass';
  f1.frequency.value = freq;
  f2.frequency.value = freq;
  // Über 1,5 ms einblenden statt schlagartig einsetzen. Zu hören ist das nicht, aber ein harter
  // Einsatz streut Energie bis in die Tiefen, auf die das Mikrofon in der Hörweise „Bass" achtet.
  g.gain.setValueCurveAtTime(RISE.map((x) => x * vol), t, 0.0015);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f1);
  f1.connect(f2);
  f2.connect(g);
  g.connect(ctx.destination);
  src.onended = () => { live.delete(src); g.disconnect(); };
  live.add(src);
  // jedes Mal ein anderer Ausschnitt, damit es nicht maschinell klingt
  src.start(t, Math.random() * 0.3, dur + 0.02);
}

// Hi-Hat: kurzes, helles Rauschen. accent markiert die Zählzeit.
export function hat(t, accent) {
  burst(t, accent ? 0.05 : 0.03, accent ? 0.3 : 0.14, 7000);
}

// Snare: Rauschen plus kurzer Kessel-Ton. In der hohen Klangfarbe ohne den tiefen Kessel-Ton.
export function snare(t) {
  if (high) {
    burst(t, 0.14, 0.45, 3000);
  } else {
    burst(t, 0.14, 0.45, 1500);
    blip(t, 190, 0.09, 0.4, 'triangle');
  }
}

// Bricht alles ab, was schon geplant, aber noch nicht verklungen ist.
export function stopAll() {
  for (const o of live) {
    try { o.stop(); } catch (err) { /* schon beendet */ }
  }
  live.clear();
}

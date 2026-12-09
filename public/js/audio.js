// SPDX-License-Identifier: GPL-3.0-or-later
// Audio-Ausgabe über Web Audio. Töne werden auf der Audio-Uhr vorausgeplant,
// nie per setTimeout ausgelöst.
//
// Zeitmessung: Es gibt genau eine Uhr für alles, was bewertet wird, nämlich die
// geglättete Audio-Uhr (now, at). Sie enthält bewusst keine vom Browser gemeldete
// Verzögerung. Wie viel später man einen Ton hört und ein Schlag ankommt, misst
// allein die Kalibrierung.

import { makeChirp } from './loopback.js?v=0.37';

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

// Tonpuffer. Vorgabe 0,03 s: Auf einem Android-Handy (Chrome 156) knackte es mit 'interactive' und
// 'balanced'; 'playback' lief sauber, schickt den Ton auf Android aber über den Energiespar-Weg
// (240 statt 49 ms Tonverzögerung, 334 statt 162 ms vom Lautsprecher zum Mikrofon). 0,03 s bleibt
// auf dem schnellen Weg und lief dort ohne Aussetzer. Über die Adresse lässt sich der Puffer
// ändern, etwa ?puffer=0.05 (Sekunden) oder ?puffer=playback; die Wahl bleibt gespeichert, auch
// für die installierte App. ?puffer=standard nimmt sie zurück.
const PUFFER_KEY = 'rhythmus-puzzle.puffer';
const DEFAULT_HINT = 0.03;
const HINTS = ['interactive', 'balanced', 'playback'];
function readHint(v) {
  if (HINTS.includes(v)) return v;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0.003 && n <= 0.5 ? n : null;
}
export const LATENCY_HINT = (() => {
  try {
    const q = new URLSearchParams(window.location.search).get('puffer');
    if (q === 'standard') localStorage.removeItem(PUFFER_KEY);
    else if (q !== null && readHint(q) !== null) localStorage.setItem(PUFFER_KEY, q);
    const stored = readHint(localStorage.getItem(PUFFER_KEY));
    if (stored !== null) return stored;
  } catch (err) { /* ohne Speicher: Vorgabe */ }
  return DEFAULT_HINT;
})();

export function getCtx() {
  if (!ctx) {
    audioSession('playback');
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('Web Audio wird von diesem Browser nicht unterstützt.');
    ctx = new AC({ latencyHint: LATENCY_HINT });
    prerender(); // Klänge einmal fertig berechnen, siehe unten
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
  out.hint = LATENCY_HINT;
  out.prerendered = bank !== null;
  out.stats = playbackStats();
  return out;
}

// Aussetzer, wie Chrome sie selbst zählt (AudioContext.playbackStats, seit Chrome 146; andere
// Browser: null). Zeiten in Sekunden. Ob Chrome Sekunden oder Millisekunden liefert, ist nicht
// sicher dokumentiert: Eine Gesamtdauer, die länger wäre als die Seite offen ist, waren Millisekunden.
export function playbackStats() {
  try {
    const p = ctx && (ctx.playbackStats || ctx.playoutStats);
    if (!p || typeof p.underrunEvents !== 'number') return null;
    const scale = p.totalDuration > performance.now() / 1000 + 5 ? 0.001 : 1;
    const sec = (v) => (typeof v === 'number' ? v * scale : null);
    return {
      events: p.underrunEvents,
      underrun: sec(p.underrunDuration),
      total: sec(p.totalDuration),
      avg: sec(p.averageLatency),
      min: sec(p.minimumLatency),
      max: sec(p.maximumLatency),
    };
  } catch (err) {
    return null;
  }
}

// In der Mikrofon-Hörweise "Bass" spielt die App alle eigenen Töne oberhalb von 2 kHz
// und lässt sie weich einsetzen. Dann liegt im Bereich, auf den das Mikrofon hört
// (bis etwa 1,3 kHz), nichts von der App, auch wenn sie über Lautsprecher läuft.
let high = false;
export function setHigh(on) {
  high = !!on;
}

// Klang des Klicks: Woodblock, Snare oder Hi-Hat
const SOUNDS = ['wood', 'snare', 'hat'];
let clickSound = 'wood';
export function setClickSound(k) {
  if (SOUNDS.includes(k)) clickSound = k;
}

// Anstieg in Form einer halben Kosinuswelle
const RISE = Float32Array.from({ length: 33 }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * i) / 32));
const SOFT_LEAD = 0.004;

// Die Klänge werden einmal in einem OfflineAudioContext berechnet (prerender) und dann je Note
// als ein einziger Knoten abgespielt. Vorher entstanden je Note zwei bis vier neue Knoten; das
// belastet den Audio-Thread und die Speicherbereinigung, eine Ursache für Aussetzer.
// blip und burst bauen den Klang in einem beliebigen Kontext c auf, in das Ziel dest.
function blip(t, freq, dur, vol, type, soft, c = ctx, dest = c.destination) {
  const o = c.createOscillator();
  const g = c.createGain();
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
  g.connect(dest);
  if (c === ctx) {
    o.onended = () => { live.delete(o); g.disconnect(); };
    live.add(o);
  }
  o.start(t);
  o.stop(t + dur + 0.02);
}

// Fertig berechnete Klänge: Name → AudioBuffer (bei Hi-Hat und Snare mehrere Fassungen, damit
// das Rauschen nicht maschinell gleich klingt). Jeder beginnt LEAD Sekunden nach Pufferbeginn;
// weiche Klänge setzen 4 ms davor ein (SOFT_LEAD), wie beim direkten Abspielen.
const LEAD = 0.005;
const VARIANTS = 4;
let bank = null;
let out = null; // ein fester Ausgang für alle fertigen Klänge

const RECIPES = {
  'tone-l': (c, d, t = LEAD) => { blip(t, 1047, 0.035, 0.32, 'sine', false, c, d); blip(t, 2794, 0.018, 0.14, 'sine', false, c, d); },
  'tone-h': (c, d, t = LEAD) => { blip(t, 2349, 0.035, 0.3, 'sine', true, c, d); blip(t, 3729, 0.02, 0.12, 'sine', true, c, d); },
  // Klick als Woodblock: zwei nicht harmonische Teiltöne, höher als der Holzblock beim Vorspielen
  'wood-a-l': (c, d, t = LEAD) => { blip(t, 1661, 0.04, 0.32, 'sine', false, c, d); blip(t, 4186, 0.02, 0.12, 'sine', false, c, d); },
  'wood-n-l': (c, d, t = LEAD) => { blip(t, 1319, 0.035, 0.24, 'sine', false, c, d); blip(t, 3322, 0.018, 0.09, 'sine', false, c, d); },
  'wood-a-h': (c, d, t = LEAD) => { blip(t, 3136, 0.04, 0.3, 'sine', true, c, d); blip(t, 5274, 0.02, 0.12, 'sine', true, c, d); },
  'wood-n-h': (c, d, t = LEAD) => { blip(t, 2637, 0.035, 0.22, 'sine', true, c, d); blip(t, 4435, 0.018, 0.09, 'sine', true, c, d); },
  // Klick als Snare und als Hi-Hat (betont auf der Eins)
  'snr-a-l': (c, d, t = LEAD) => { burst(t, 0.12, 0.42, 1500, c, d); blip(t, 190, 0.08, 0.35, 'triangle', false, c, d); },
  'snr-n-l': (c, d, t = LEAD) => { burst(t, 0.09, 0.26, 1500, c, d); blip(t, 190, 0.06, 0.2, 'triangle', false, c, d); },
  'snr-a-h': (c, d, t = LEAD) => burst(t, 0.12, 0.45, 3000, c, d),
  'snr-n-h': (c, d, t = LEAD) => burst(t, 0.09, 0.28, 3000, c, d),
  'hck-a': (c, d, t = LEAD) => burst(t, 0.06, 0.4, 7000, c, d),
  'hck-n': (c, d, t = LEAD) => burst(t, 0.04, 0.25, 7000, c, d),
  'hat-a': (c, d, t = LEAD) => burst(t, 0.05, 0.3, 7000, c, d),
  'hat-n': (c, d, t = LEAD) => burst(t, 0.03, 0.14, 7000, c, d),
  'snare-h': (c, d, t = LEAD) => burst(t, 0.14, 0.45, 3000, c, d),
  'snare-l': (c, d, t = LEAD) => { burst(t, 0.14, 0.45, 1500, c, d); blip(t, 190, 0.09, 0.4, 'triangle', false, c, d); },
};
const NOISY = new Set(['hat-a', 'hat-n', 'snare-h', 'snare-l', 'snr-a-l', 'snr-n-l', 'snr-a-h', 'snr-n-h', 'hck-a', 'hck-n']);

async function prerender() {
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OAC) return; // dann eben direkt
  const rate = ctx.sampleRate;
  try {
    const made = new Map();
    for (const [name, build] of Object.entries(RECIPES)) {
      const list = [];
      for (let v = 0; v < (NOISY.has(name) ? VARIANTS : 1); v++) {
        const oc = new OAC(1, Math.ceil(0.2 * rate), rate);
        build(oc, oc.destination);
        list.push(await oc.startRendering());
      }
      made.set(name, list);
    }
    out = ctx.createGain();
    out.connect(ctx.destination);
    bank = made;
  } catch (err) {
    bank = null; // dann eben direkt
  }
}

// Einen fertigen Klang abspielen; false, wenn es ihn (noch) nicht gibt.
function play(name, t) {
  if (!bank || !bank.has(name)) return false;
  const list = bank.get(name);
  const src = ctx.createBufferSource();
  src.buffer = list[(Math.random() * list.length) | 0];
  src.connect(out);
  src.onended = () => { live.delete(src); src.disconnect(); };
  live.add(src);
  src.start(Math.max(0, t - LEAD));
  return true;
}

export function click(t, accent) {
  const a = accent ? 'a' : 'n';
  const name = clickSound === 'hat' ? 'hck-' + a : (clickSound === 'snare' ? 'snr-' : 'wood-') + a + '-' + (high ? 'h' : 'l');
  if (play(name, t)) return;
  RECIPES[name](ctx, ctx.destination, t); // noch nicht fertig berechnet: direkt
}

// Vorspielen: kurz und perkussiv wie ein Holzblock. Ein langer, weicher Ton wird später gehört,
// als er beginnt (bei bassartigen Tönen 12 bis 23 ms), und gibt neben dem Klick einen zweiten,
// verschobenen Anker; mit ihm wurde ungenauer gespielt. Zwei Teiltöne in nicht harmonischem
// Verhältnis klingen nach Holz und unterscheiden sich vom Klick (ein reiner Sinus).
export function tone(t) {
  if (play(high ? 'tone-h' : 'tone-l', t)) return;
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
const noises = new WeakMap();
function noiseBuffer(c) {
  if (!noises.has(c)) {
    const n = Math.floor(c.sampleRate * 0.5);
    const b = c.createBuffer(1, n, c.sampleRate);
    const data = b.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
    noises.set(c, b);
  }
  return noises.get(c);
}

// Rauschen oberhalb von freq. Zwei Hochpässe hintereinander, damit darunter fast nichts übrig bleibt.
function burst(t, dur, vol, freq, c = ctx, dest = c.destination) {
  const src = c.createBufferSource();
  const f1 = c.createBiquadFilter();
  const f2 = c.createBiquadFilter();
  const g = c.createGain();
  src.buffer = noiseBuffer(c);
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
  g.connect(dest);
  if (c === ctx) {
    src.onended = () => { live.delete(src); g.disconnect(); };
    live.add(src);
  }
  // jedes Mal ein anderer Ausschnitt, damit es nicht maschinell klingt
  src.start(t, Math.random() * 0.3, dur + 0.02);
}

// Hi-Hat: kurzes, helles Rauschen. accent markiert die Zählzeit.
export function hat(t, accent) {
  if (play(accent ? 'hat-a' : 'hat-n', t)) return;
  burst(t, accent ? 0.05 : 0.03, accent ? 0.3 : 0.14, 7000);
}

// Snare: Rauschen plus kurzer Kessel-Ton. In der hohen Klangfarbe ohne den tiefen Kessel-Ton.
export function snare(t) {
  if (play(high ? 'snare-h' : 'snare-l', t)) return;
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

// Für die Prüfung: wo jeder fertige Klang einsetzt (erster Wert über 1 % des Höchstwerts) und
// wo er die halbe Höhe erreicht, in Sekunden ab Pufferbeginn.
export function bankInfo() {
  if (!bank) return null;
  const res = {};
  for (const [name, list] of bank) {
    const d = list[0].getChannelData(0);
    let peak = 0;
    for (const v of d) peak = Math.max(peak, Math.abs(v));
    const first = d.findIndex((v) => Math.abs(v) > 0.01 * peak);
    let half = first;
    let run = 0;
    for (let i = first; i < d.length; i++) { run = Math.max(run, Math.abs(d[i])); if (run >= 0.5 * peak) { half = i; break; } }
    res[name] = { n: list.length, first: first / ctx.sampleRate, half: half / ctx.sampleRate, peak: Math.round(peak * 1000) / 1000 };
  }
  return res;
}

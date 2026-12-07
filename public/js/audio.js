// Audio-Ausgabe über Web Audio. Töne werden auf der Audio-Uhr vorausgeplant,
// nie per setTimeout ausgelöst.
//
// Zeitmessung: Es gibt genau eine Uhr für alles, was bewertet wird, nämlich die
// geglättete Audio-Uhr (now, at). Sie enthält bewusst keine vom Browser gemeldete
// Verzögerung. Wie viel später man einen Ton hört und ein Schlag ankommt, misst
// allein die Kalibrierung.

let ctx = null;
const live = new Set();

// ctx.currentTime springt in Blöcken vorwärts, je nach Gerät um wenige oder viele
// Millisekunden. Direkt nach einem Sprung stimmt es; dazwischen bleibt es stehen.
// Die Differenz zur Systemuhr, über die letzte Sekunde nach oben begrenzt, ergibt
// deshalb eine glatte Uhr, egal wie grob die Blöcke sind.
const WINDOW_MS = 1000;
let samples = []; // [Systemzeit in ms, currentTime minus Systemzeit in s]
let base = 0;
let raster = 0;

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
    ctx = new AC({ latencyHint: 'interactive' });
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
  for (const s of samples) {
    if (s[1] > max) max = s[1];
    if (s[1] < min) min = s[1];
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
export function at(stamp) {
  sync();
  const p = performance.now();
  const usable = stamp > 0 && stamp <= p + 5 && p - stamp < 1000;
  return (usable ? stamp : p) / 1000 + base;
}

export function outputLatency() {
  return ctx ? ctx.outputLatency || ctx.baseLatency || 0 : 0;
}

// Angaben des Browsers, nur für die Diagnose.
export function info() {
  if (!ctx) return null;
  const out = { state: ctx.state, sampleRate: ctx.sampleRate, baseLatency: ctx.baseLatency, outputLatency: ctx.outputLatency, raster };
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

function blip(t, freq, dur, vol, type, soft) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  if (soft) {
    // 8 ms weicher Anstieg: Ein hart einsetzender Ton knackt, und das Knacken reicht bis in die Tiefen.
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

export function tone(t) {
  if (high) blip(t, 2637, 0.1, 0.3, 'sine', true);
  else {
    // Zwei Lagen: Die tiefe trägt auf Kopfhörern und Boxen, die hohe ist auch auf dem
    // kleinen Lautsprecher eines Handys zu hören, der unter etwa 300 Hz kaum etwas abgibt.
    blip(t, 196, 0.16, 0.45, 'triangle');
    blip(t, 784, 0.12, 0.22, 'sine');
  }
}

// Messton für die Kalibrierung ohne Spielen: setzt schlagartig ein, damit das Mikrofon
// seinen Beginn auf die Millisekunde trifft, und ist lauter als der Klick.
export function ping(t) {
  blip(t, 2000, 0.03, 0.5, 'sine');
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

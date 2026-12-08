// SPDX-License-Identifier: GPL-3.0-or-later
// Messen ohne Spielen: Die App spielt kurze Gleittöne (Chirps) und sucht sie in der Aufnahme des
// Mikrofons per Kreuzkorrelation. Anders als ein einzelner Piepton mit Schwelle trifft das den
// Einsatz auf Bruchteile einer Millisekunde, auch wenn der Lautsprecher den Ton verfärbt, der Raum
// hallt oder es rauscht, und es meldet zu jeder Messung, wie verlässlich sie ist.
//
// Reine Rechnung ohne Browser-Schnittstellen, damit sie sich in Node prüfen lässt.

import { median, spread } from './judge.js?v=0.27';

export const CHIRP_DUR = 0.04; // Sekunden
export const CHIRP_F = [500, 8000]; // Hz, was auch ein Handylautsprecher wiedergibt
export const LOOP_N = 12; // Messtöne insgesamt
export const LOOP_FIRST_GAP = 1.2; // Stille nach dem ersten Ton, damit seine Antwort eindeutig ist
export const LOOP_GAP = [0.4, 0.65]; // Abstand der weiteren Töne, unregelmäßig
export const LOOP_MAX = 1.0; // so groß darf die Verzögerung höchstens sein
export const LOOP_FINE = 0.015; // so weit um die grobe Verzögerung wird bei den weiteren Tönen gesucht
export const LOOP_DB = 15; // so deutlich muss die Spitze aus der Korrelation herausragen (dB)
export const LOOP_MIN = 8; // so viele Töne müssen verlässlich gemessen sein
export const LOOP_REJECT = 3; // schwankt die Messung mehr (ms), wird nichts gespeichert

// Für die Messtöne beim Einzählen einer Runde: nur hoch, damit die Hörweise Bass sie überhört.
export const CHIRP_HIGH = [2000, 8000];

// Logarithmischer Gleitton mit weichen Rändern. Ton und Suchmuster sind dieselben Werte.
export function makeChirp(rate, band = CHIRP_F) {
  const n = Math.round(CHIRP_DUR * rate);
  const out = new Float32Array(n);
  const [f0, f1] = band;
  const k = Math.log(f1 / f0);
  const edge = Math.max(1, Math.round(0.003 * rate));
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const phase = ((2 * Math.PI * f0 * CHIRP_DUR) / k) * (Math.exp((t / CHIRP_DUR) * k) - 1);
    let w = 1;
    if (i < edge) w = 0.5 - 0.5 * Math.cos((Math.PI * i) / edge);
    else if (i >= n - edge) w = 0.5 - 0.5 * Math.cos((Math.PI * (n - 1 - i)) / edge);
    out[i] = w * Math.sin(phase);
  }
  return out;
}

// Zeiten der Messtöne relativ zum ersten. Unregelmäßig, damit Nachhall oder ein gleichmäßiges
// Störgeräusch nicht zufällig im selben Takt wiederkehrt. rnd: Zufallszahl 0..1.
export function loopPings(rnd = Math.random) {
  const out = [0];
  let t = LOOP_FIRST_GAP;
  for (let i = 1; i < LOOP_N; i++) {
    out.push(Math.round(t * 1000) / 1000);
    t += LOOP_GAP[0] + rnd() * (LOOP_GAP[1] - LOOP_GAP[0]);
  }
  return out;
}

// Komplexe FFT an Ort und Stelle, Länge eine Zweierpotenz. inverse: Rücktransformation mit 1/n.
function fft(re, im, inverse) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k;
        const b = a + half;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

// Hüllkurve der Kreuzkorrelation von seg mit tpl, für jede Verschiebung 0..seg.length-tpl.length.
// Die Hüllkurve (Betrag des analytischen Signals) springt nicht von Schwingung zu Schwingung wie
// die Korrelation selbst; ihre Spitze ist die Ankunft des Tons.
export function corrEnvelope(seg, tpl) {
  const lags = seg.length - tpl.length + 1;
  if (lags < 1) return new Float64Array(0);
  let n = 1;
  while (n < seg.length + tpl.length) n <<= 1;
  const ar = new Float64Array(n);
  const ai = new Float64Array(n);
  const br = new Float64Array(n);
  const bi = new Float64Array(n);
  ar.set(seg);
  br.set(tpl);
  fft(ar, ai, false);
  fft(br, bi, false);
  // Kreuzspektrum, nur positive Frequenzen (doppelt): ergibt das analytische Signal
  for (let k = 0; k < n; k++) {
    const r = ar[k] * br[k] + ai[k] * bi[k];
    const i = ai[k] * br[k] - ar[k] * bi[k];
    const f = k === 0 || k === n / 2 ? 1 : k < n / 2 ? 2 : 0;
    ar[k] = r * f;
    ai[k] = i * f;
  }
  fft(ar, ai, true);
  const env = new Float64Array(lags);
  for (let k = 0; k < lags; k++) env[k] = Math.hypot(ar[k], ai[k]);
  return env;
}

// Sucht die Ankunft eines Tons in der Aufnahme.
// rec: { data, from, rate } (from: Zeit des ersten Abtastwerts); tpl: der gespielte Ton;
// at: geplante Zeit des Tons; lo, hi: Suchbereich der Verzögerung in Sekunden.
// Zählt das Erste, was mindestens halb so stark ist wie die stärkste Spitze: Der direkte Schall
// kommt vor jedem Nachhall, auch wenn eine Wand den Ton lauter zurückwirft.
// Zurück: { lag (s), db } oder null, wenn der Bereich nicht aufgenommen ist.
export function findArrival(rec, tpl, at, lo, hi) {
  const { data, from, rate } = rec;
  const i0 = Math.round((at + lo - from) * rate);
  const i1 = Math.round((at + hi - from) * rate) + tpl.length;
  if (i0 < 0 || i1 > data.length || i1 - i0 <= tpl.length) return null;
  const env = corrEnvelope(data.subarray(i0, i1), tpl);
  let top = 0;
  for (let k = 0; k < env.length; k++) if (env[k] > top) top = env[k];
  if (!(top > 0)) return { lag: null, db: -Infinity };
  let k = 0;
  while (env[k] < 0.5 * top) k++;
  // von dort zur Spitze dieses ersten Gipfels
  const stop = Math.min(env.length - 1, k + Math.round(0.002 * rate));
  while (k < stop && env[k + 1] >= env[k]) k++;
  let frac = 0;
  if (k > 0 && k < env.length - 1) {
    const a = env[k - 1];
    const b = env[k];
    const c = env[k + 1];
    const d = a - 2 * b + c;
    if (d < 0) frac = Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d));
  }
  // Wie deutlich die Spitze herausragt: gegen den Effektivwert vor der Ankunft (bis 1 ms davor).
  // Danach kommt Nachhall, der ist kein Messfehler. Ist davor zu wenig, zählt, was 20 ms nach der
  // Spitze kommt.
  const guard = Math.round(0.001 * rate);
  let sum = 0;
  let cnt = 0;
  for (let j = 0; j < k - guard; j++) { sum += env[j] * env[j]; cnt++; }
  if (cnt < guard) {
    sum = 0;
    cnt = 0;
    for (let j = k + Math.round(0.02 * rate); j < env.length; j++) { sum += env[j] * env[j]; cnt++; }
  }
  const rms = cnt ? Math.sqrt(sum / cnt) : 0;
  const db = rms > 0 ? 20 * Math.log10(env[k] / rms) : 99;
  return { lag: lo + (k + frac) / rate, db };
}

// Misst alle Töne. pings: geplante Zeiten (Audio-Uhr). Die grobe Verzögerung kommt vom ersten Ton,
// nach dem lange Stille ist; ist er nicht verlässlich, vom zweiten. Die weiteren Töne werden nur
// nahe der groben Verzögerung gesucht, so stört auch der Nachhall des vorigen Tons nicht.
// Zurück: Liste { at, lag (s) oder null, db } je Ton.
export function measureLoop(rec, pings, tpl) {
  let coarse = null;
  for (const at of pings.slice(0, 2)) {
    const r = findArrival(rec, tpl, at, -0.005, LOOP_MAX);
    if (r && r.lag !== null && r.db >= LOOP_DB) { coarse = r.lag; break; }
  }
  return pings.map((at) => {
    if (coarse === null) return { at, lag: null, db: -Infinity };
    const r = findArrival(rec, tpl, at, coarse - LOOP_FINE, coarse + LOOP_FINE);
    return r ? { at, lag: r.lag, db: r.db } : { at, lag: null, db: -Infinity };
  });
}

// Ergebnis: Median der verlässlichen Messungen. Einzelne Ausreißer (ein Aussetzer im Eingang
// verschiebt ein Stück der Aufnahme) zählen nicht: Was weiter als das Dreifache der üblichen
// Abweichung vom Median liegt, mindestens aber 1,5 ms, fällt heraus.
// Zurück { ok, reason, offset (ms), scatter (ms), n, devs (ms, null für unbrauchbare Töne), dbs, outliers }
export function evaluateLoop(results) {
  const devs = results.map((r) => (r.lag !== null && r.db >= LOOP_DB ? r.lag * 1000 : null));
  const good = devs.filter((d) => d !== null);
  const mid = good.length ? median(good) : 0;
  const mad = good.length ? median(good.map((d) => Math.abs(d - mid))) : 0;
  const limit = Math.max(1.5, 3 * 1.4826 * mad);
  const kept = good.filter((d) => Math.abs(d - mid) <= limit);
  const n = kept.length;
  const scatter = n ? Math.round(spread(kept) * 10) / 10 : 0;
  const base = { devs, n, scatter, dbs: results.map((r) => r.db), outliers: good.length - n };
  if (good.length === 0) return { ...base, ok: false, reason: 'nichts' };
  if (n < LOOP_MIN) return { ...base, ok: false, reason: 'wenige' };
  if (scatter > LOOP_REJECT) return { ...base, ok: false, reason: 'streuung' };
  return { ...base, ok: true, offset: Math.round(median(kept)) };
}

// Fügt die Stücke der Aufnahme zu einem Stück zusammen. chunks: { data, from }; Lücken bleiben still.
export function joinCapture(chunks, rate) {
  if (!chunks.length) return { data: new Float32Array(0), from: 0, rate };
  const from = chunks[0].from;
  const last = chunks[chunks.length - 1];
  const len = Math.round((last.from - from) * rate) + last.data.length;
  const data = new Float32Array(Math.max(0, len));
  for (const c of chunks) {
    const i = Math.round((c.from - from) * rate);
    if (i >= 0 && i + c.data.length <= data.length) data.set(c.data, i);
  }
  return { data, from, rate };
}

// ---------- Selbstmessung einer Runde beim Einzählen ----------
//
// Auf manchen Geräten springt die Verzögerung des Mikrofons bei jedem Start um einige zehn
// Millisekunden. Deshalb spielt jede Runde mit Mikrofon beim Einzählen drei hohe Messtöne und
// sucht sie in der Aufnahme, nahe der gespeicherten Verzögerung (center, ±ROUND_WINDOW).
// Zurück { ok, lag (s), n, spread (ms), results } ; ok nur, wenn mindestens zwei Töne verlässlich
// gehört wurden und höchstens ROUND_SPREAD ms auseinanderliegen.
export const ROUND_N = 3;
export const ROUND_WINDOW = 0.08;
export const ROUND_SPREAD = 3;
export function measureRound(rec, pings, tpl, center) {
  const results = pings.map((at) => {
    const r = findArrival(rec, tpl, at, center - ROUND_WINDOW, center + ROUND_WINDOW);
    return r ? { at, lag: r.lag, db: r.db } : { at, lag: null, db: -Infinity };
  });
  const good = results.filter((r) => r.lag !== null && r.db >= LOOP_DB).map((r) => r.lag);
  const sp = good.length ? (Math.max(...good) - Math.min(...good)) * 1000 : 0;
  const ok = good.length >= 2 && sp <= ROUND_SPREAD;
  return { ok, lag: ok ? median(good) : null, n: good.length, spread: Math.round(sp * 10) / 10, results };
}

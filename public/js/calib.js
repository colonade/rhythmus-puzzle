// Auswertung der Kalibrierung. Reine Rechnungen ohne Oberfläche und ohne Audio, damit sie sich
// außerhalb des Browsers prüfen lassen (test/calib.test.mjs).
import { median, spread, phaseOffsets } from './judge.js?v=0.21';

export const CAL_BPM = 72; // Kalibrierung immer im selben, ruhigen Tempo
export const CAL_BARS = 8; // gewertete Takte nach dem Einzählen (32 Schläge)
export const CAL_MIN = 20; // so viele der 32 Schläge müssen mindestens ankommen
export const CAL_REJECT = 35; // streuen die Schläge mehr (ms, mittlere Abweichung), wird nichts gespeichert
export const CAL_WARN = 20; // ab hier gilt das Ergebnis als ungenau
export const CAL_REL = 0.25; // Hörweise Bass: Was nicht mindestens ein Viertel so laut ist wie die lauten Töne, war kein Ton

// Messen ohne Spielen: erst ein einzelner Ton mit langer Stille danach. Daran wird die Verzögerung
// grob bestimmt, bis zu einer Sekunde (Bluetooth). Danach weitere Töne, deren Echo jeweils nur
// rund um diese grobe Verzögerung gesucht wird. So kann kein Echo dem falschen Ton zugeordnet werden.
export const LOOP_FIRST_GAP = 1.2; // Sekunden Stille nach dem ersten Ton
export const LOOP_MAX = 1.0; // so groß darf die Verzögerung höchstens sein
export const LOOP_N = 12; // Messtöne insgesamt
export const LOOP_GAP = 0.45; // Abstand der weiteren Messtöne
export const LOOP_WINDOW = 0.06; // so weit um die grobe Verzögerung wird gesucht
export const LOOP_MIN = 8; // so viele Töne muss das Mikrofon mindestens hören
export const LOOP_REJECT = 12; // schwankt die Messung mehr (ms), wird nichts gespeichert

// Zeiten der Messtöne relativ zum ersten
export function loopPings() {
  const out = [0];
  for (let i = 1; i < LOOP_N; i++) out.push(LOOP_FIRST_GAP + (i - 1) * LOOP_GAP);
  return out;
}

// Wie genau ist ein Versatz aus n Schlägen mit dieser Streuung? Die Streuung ist die mittlere
// Abweichung vom Median; bei normal verteilten Schlägen ist die Standardabweichung gut das
// 1,25-Fache, und der Median von n Werten schwankt um das 1,25-Fache davon geteilt durch √n.
// Zurück kommt die Spanne, in der der wahre Versatz mit 95 % Wahrscheinlichkeit liegt.
export function uncertainty(scatter, n) {
  if (!n) return null;
  return Math.max(1, Math.round((2 * 1.57 * scatter) / Math.sqrt(n)));
}

// Welche Anschläge der Kalibrierung zählen. Gewertet wird ab kurz vor dem ersten Klick nach dem
// Einzählen bis kurz nach dem letzten. In der Hörweise Bass kennt die Erkennung beim Kalibrieren
// noch nicht, wie laut gespielt wird, und meldet auch leise Geräusche (Griff an die Saite, Stuhl).
// Hier, wo alle Anschläge vorliegen, fällt weg, was viel leiser ist als die lauten Töne. Maß ist
// der drittlauteste, damit ein einzelner Rumpler nichts verschiebt.
// notes: [{ t, level }]
export function selectHits(notes, tRun, tEnd, bass) {
  const inside = (t) => t >= tRun - 0.12 && t <= tEnd + 0.1;
  const all = notes.filter((k) => inside(k.t));
  if (!bass || !all.length) return { kept: all, dropped: [], need: 0 };
  const loud = all.map((k) => k.level).sort((a, b) => b - a);
  const need = loud[Math.min(2, loud.length - 1)] * CAL_REL;
  return { kept: all.filter((k) => k.level >= need), dropped: all.filter((k) => k.level < need), need };
}

// Ergebnis einer Kalibrierung durch Spielen oder Tippen.
// hits: Zeiten der gewerteten Anschläge; tRun: erster gewerteter Klick; beatDur: Abstand der Klicks.
// Zurück: { ok, reason, offset (ms), scatter (ms), unc (ms), n, devs }
export function evaluatePlayed(hits, tRun, beatDur) {
  const devs = phaseOffsets(hits, tRun, beatDur).map((d) => d * 1000);
  const n = devs.length;
  const scatter = n ? Math.round(spread(devs)) : 0;
  const base = { devs, n, scatter, unc: uncertainty(scatter, n) };
  if (n < CAL_MIN) return { ...base, ok: false, reason: 'wenige' };
  if (scatter > CAL_REJECT) return { ...base, ok: false, reason: 'streuung' };
  return { ...base, ok: true, offset: Math.round(median(devs)), warn: scatter > CAL_WARN };
}

// Ergebnis einer Messung ohne Spielen. heard: Zeiten, zu denen das Mikrofon etwas gehört hat
// (relativ zum ersten Messton). Zurück: { ok, reason, offset, scatter, n, devs }
export function evaluateLoop(heard) {
  const pings = loopPings();
  // grobe Verzögerung: das Erste nach dem ersten Ton, solange danach Stille ist
  const first = heard.find((t) => t >= -0.02 && t < LOOP_MAX);
  if (first === undefined) return { ok: false, reason: 'nichts', n: 0, devs: [] };
  const coarse = first;
  const devs = [];
  for (const p of pings) {
    const hit = heard.find((t) => t >= p + coarse - LOOP_WINDOW && t <= p + coarse + LOOP_WINDOW);
    if (hit !== undefined) devs.push((hit - p) * 1000);
  }
  const n = devs.length;
  const scatter = n ? Math.round(spread(devs)) : 0;
  const base = { devs, n, scatter };
  if (n < LOOP_MIN) return { ...base, ok: false, reason: 'wenige' };
  if (scatter > LOOP_REJECT) return { ...base, ok: false, reason: 'streuung' };
  return { ...base, ok: true, offset: Math.round(median(devs)) };
}

// Ist der Versatz ohne Spielen gemessen, kennt die App die Lautstärke des Spielers noch nicht.
// Sie übernimmt sie aus der ersten Runde mit genug Tönen, nach derselben Regel wie beim Kalibrieren.
export function learnedLoudness(levels) {
  if (!levels || levels.length < 8) return null;
  const loud = levels.slice().sort((a, b) => b - a);
  const need = loud[2] * CAL_REL;
  return median(loud.filter((v) => v >= need));
}

// Merkmale des Tonwegs, mit denen die Kalibrierung gespeichert wird. Ändert sich einer davon
// deutlich (andere Abtastrate, Bluetooth statt Lautsprecher, anderes Mikrofon), stimmt der
// gespeicherte Versatz vermutlich nicht mehr.
export function routeChanged(saved, now) {
  if (!saved || !now) return null;
  if (saved.rate && now.rate && saved.rate !== now.rate) return 'Abtastrate ' + saved.rate + ' → ' + now.rate + ' Hz';
  if (saved.out !== undefined && now.out !== undefined && Math.abs(saved.out - now.out) > 25) return 'Tonverzögerung laut Browser ' + saved.out + ' → ' + now.out + ' ms';
  if (saved.base !== undefined && now.base !== undefined && Math.abs(saved.base - now.base) > 10) return 'Puffer des Browsers ' + saved.base + ' → ' + now.base + ' ms';
  if (saved.mic && now.mic && saved.mic !== now.mic) return 'anderes Mikrofon';
  return null;
}

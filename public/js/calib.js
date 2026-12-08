// Auswertung der Kalibrierung. Reine Rechnungen ohne Oberfläche und ohne Audio, damit sie sich
// außerhalb des Browsers prüfen lassen (test/calib.test.mjs).
import { median, spread } from './judge.js?v=0.22';

export const CAL_BPM = 72; // Tempo der Kalibrierung, solange keins zum Üben eingestellt ist
export const CAL_BPM_RANGE = [50, 100]; // gemessen wird im Übe-Tempo, aber nicht schneller oder langsamer als das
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

// Tempo der Kalibrierung: Wer bei 90 übt, spielt bei 90 anders auf den Klick als bei 72. Deshalb
// wird im eingestellten Tempo gemessen, begrenzt auf einen Bereich, in dem jeder Schlag gut zu
// treffen ist.
export function calBpm(bpm) {
  const v = Number(bpm);
  if (!Number.isFinite(v) || v <= 0) return CAL_BPM;
  return Math.round(Math.max(CAL_BPM_RANGE[0], Math.min(CAL_BPM_RANGE[1], v)));
}

// Wie genau ist ein Versatz aus n Schlägen mit dieser Streuung? Die Streuung ist die mittlere
// Abweichung vom Median; bei normal verteilten Schlägen ist die Standardabweichung gut das
// 1,25-Fache, und der Median von n Werten schwankt um das 1,25-Fache davon geteilt durch √n.
// Zurück kommt die Spanne, in der der wahre Versatz mit 95 % Wahrscheinlichkeit liegt.
// rho: wie stark ein Schlag dem vorigen folgt (wer einmal hinten liegt, bleibt oft eine Weile
// hinten). Dann sind die Schläge nicht unabhängig, und es zählen weniger, als gespielt wurden.
export function uncertainty(scatter, n, rho = 0) {
  if (!n) return null;
  const r = Math.max(0, Math.min(0.9, rho || 0));
  const eff = Math.max(1, (n * (1 - r)) / (1 + r));
  return Math.max(1, Math.round((2 * 1.57 * scatter) / Math.sqrt(eff)));
}

// Wie stark hängt eine Abweichung von der des vorigen Klicks ab? devs nach Klick geordnet,
// clicks: die Nummer des Klicks zu jeder Abweichung. Nur direkt aufeinander folgende Klicks zählen.
export function lagCorrelation(devs, clicks) {
  if (devs.length < 8) return 0;
  const m = devs.reduce((a, b) => a + b, 0) / devs.length;
  let num = 0;
  let pairs = 0;
  for (let i = 1; i < devs.length; i++) {
    if (clicks[i] !== clicks[i - 1] + 1) continue;
    num += (devs[i] - m) * (devs[i - 1] - m);
    pairs++;
  }
  const den = devs.reduce((a, d) => a + (d - m) * (d - m), 0) / devs.length;
  if (pairs < 6 || !(den > 0)) return 0;
  return num / pairs / den;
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

// Lage eines Anschlags zum nächsten Klick, gefaltet um center (Sekunden): Ergebnis zwischen
// center − halber Abstand und center + halber Abstand, dazu die Nummer des Klicks.
const EARLY = 0.12;
function nearestClick(t, tRun, beatDur, center) {
  const k = Math.round((t - tRun - center) / beatDur);
  return { k, d: t - tRun - k * beatDur };
}

// Ergebnis einer Kalibrierung durch Spielen oder Tippen.
// hits: Zeiten der gewerteten Anschläge; tRun: erster gewerteter Klick; beatDur: Abstand der Klicks;
// clicks: Zahl der gewerteten Klicks.
// Jeder Klick zählt höchstens einmal: Meldet das Mikrofon zu einem Klick zwei Ereignisse (Anschlag
// und Nachschwingen, Doppeltipp), zählt das, das näher an der üblichen Lage liegt. Wo „die übliche
// Lage" ist, weiß man vorher nicht (mit Bluetooth kommt alles eine Drittelsekunde später). Deshalb
// wird erst der Schwerpunkt aller Anschläge auf dem Kreis eines Klickabstands bestimmt und um ihn
// herum gefaltet, dann noch einmal um den Median.
// Zurück: { ok, reason, offset (ms), scatter (ms), unc (ms), n, devs, rho, dupes }
export function evaluatePlayed(hits, tRun, beatDur, clicks = Infinity) {
  let center = 0;
  if (hits.length) {
    let c = 0;
    let s = 0;
    for (const t of hits) {
      const a = (2 * Math.PI * (t - tRun)) / beatDur;
      c += Math.cos(a);
      s += Math.sin(a);
    }
    center = (Math.atan2(s, c) / (2 * Math.PI)) * beatDur;
    // Auf dem Kreis ist +550 ms dasselbe wie −283 ms. Ton und Mikrofon kommen aber immer später an,
    // und zu früh spielt kaum jemand um mehr als ein Achtel: Der Schwerpunkt liegt zwischen
    // −EARLY und einem Klickabstand minus EARLY.
    center -= Math.floor((center + EARLY) / beatDur) * beatDur;
    for (let pass = 0; pass < 2; pass++) {
      const ds = hits.map((t) => nearestClick(t, tRun, beatDur, center).d);
      center = median(ds);
    }
  }
  const per = new Map();
  for (const t of hits) {
    const { k, d } = nearestClick(t, tRun, beatDur, center);
    if (k < 0 || k >= clicks) continue;
    const had = per.get(k);
    if (had === undefined || Math.abs(d - center) < Math.abs(had - center)) per.set(k, d);
  }
  const order = [...per.keys()].sort((a, b) => a - b);
  const devs = order.map((k) => per.get(k) * 1000);
  const n = devs.length;
  const dupes = hits.length - n;
  const scatter = n ? Math.round(spread(devs)) : 0;
  const rho = lagCorrelation(devs, order);
  const base = { devs, n, scatter, rho, dupes, unc: uncertainty(scatter, n, rho) };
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
  if (saved.stamp && now.stamp && saved.stamp !== now.stamp) return now.stamp === 'p' ? 'Zeitstempel der Tipps unbrauchbar, die Zeit kommt jetzt vom Programm' : 'Zeitstempel der Tipps wieder vom Browser';
  return null;
}

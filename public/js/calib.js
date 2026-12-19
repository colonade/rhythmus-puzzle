// SPDX-License-Identifier: GPL-3.0-or-later
// Auswertung der Messungen (Tippen, Tonweg, mitgehörter Klick). Reine Rechnungen ohne Oberfläche
// und ohne Audio, damit sie sich außerhalb des Browsers prüfen lassen (test/calib.test.mjs).
import { median, spread } from './judge.js?v=0.50.2';

export const CAL_REL = 0.25; // Hörweise Bass: Was nicht mindestens ein Viertel so laut ist wie die lauten Töne, war kein Ton

// Messen ohne Spielen: siehe loopback.js

// Wie genau ist ein Versatz aus n Messungen mit dieser Streuung? Die Streuung ist die mittlere
// Abweichung vom Median; bei normal verteilten Werten ist die Standardabweichung gut das
// 1,25-Fache, und der Median von n Werten schwankt um das 1,25-Fache davon geteilt durch √n.
// Zurück kommt die Spanne, in der der wahre Versatz mit 95 % Wahrscheinlichkeit liegt.
// rho: wie stark ein Wert dem vorigen folgt; dann zählen weniger als unabhängig.
export function uncertainty(scatter, n, rho = 0) {
  if (!n) return null;
  const r = Math.max(0, Math.min(0.9, rho || 0));
  const eff = Math.max(1, (n * (1 - r)) / (1 + r));
  return Math.max(1, Math.round((2 * 1.57 * scatter) / Math.sqrt(eff)));
}

// Ist der Versatz ohne Spielen gemessen, kennt die App die Lautstärke des Spielers noch nicht.
// Sie übernimmt sie aus der ersten Runde mit genug Tönen.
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
  if (saved.hint !== undefined && now.hint !== undefined && saved.hint !== now.hint) return 'Puffer ' + hintName(saved.hint) + ' → ' + hintName(now.hint);
  if (saved.rate && now.rate && saved.rate !== now.rate) return 'Abtastrate ' + saved.rate + ' → ' + now.rate + ' Hz';
  if (saved.out !== undefined && now.out !== undefined && Math.abs(saved.out - now.out) > 25) return 'Tonverzögerung laut Browser ' + saved.out + ' → ' + now.out + ' ms';
  if (saved.base !== undefined && now.base !== undefined && Math.abs(saved.base - now.base) > 10) return 'Puffer des Browsers ' + saved.base + ' → ' + now.base + ' ms';
  if (saved.mic && now.mic && saved.mic !== now.mic) return 'anderes Mikrofon';
  if (saved.stamp && now.stamp && saved.stamp !== now.stamp) return now.stamp === 'p' ? 'Zeitstempel der Tipps unbrauchbar, die Zeit kommt jetzt vom Programm' : 'Zeitstempel der Tipps wieder vom Browser';
  return null;
}

// Puffer-Einstellung in Worten: Zahlen in Sekunden, die Stufen beim Namen
export function hintName(h) {
  return typeof h === 'number' ? String(h).replace('.', ',') + ' s' : String(h);
}

// ---------- Tippen messen: Das Mikrofon hört das Klopfen des Fingers ----------
//
// Ein Tipp aufs Glas ist zugleich ein Geräusch. Das Mikrofon hört es um seine Eingangsverzögerung
// später, der Bildschirm meldet den Tipp um seine Verzögerung später. Der Abstand beider Meldungen
// (Tipp minus Klopfen) plus die ohne Spielen gemessene Verzögerung von Lautsprecher und Mikrofon
// ergibt genau den Versatz, den Tippen beim Bewerten braucht: Verzögerung des Bildschirms plus die
// des Lautsprechers. Kein Klick, kein Spielgefühl.
export const KNOCK_N = 16; // so oft tippen
export const KNOCK_MIN = 10; // so viele Tipps müssen ein Klopfen haben
export const KNOCK_SPAN = 0.3; // so weit dürfen Tipp und Klopfen auseinanderliegen (s)
export const KNOCK_REJECT = 10; // streuen die Abstände mehr (ms), wird nichts gespeichert
export const KNOCK_WARN = 6;

// taps, knocks: Zeiten auf der Audio-Uhr. Zurück { ok, reason, diff (ms, Tipp minus Klopfen),
// scatter, unc, n, outliers, pairs: [{ tap, knock | null }] }
export function evaluateKnock(taps, knocks) {
  // Der übliche Abstand: der dichteste Haufen aller möglichen Abstände (±10 ms)
  const all = [];
  for (const t of taps) for (const k of knocks) if (Math.abs(t - k) <= KNOCK_SPAN) all.push(t - k);
  let center = null;
  let best = 0;
  for (const d of all) {
    const near = all.filter((x) => Math.abs(x - d) <= 0.01);
    if (near.length > best) { best = near.length; center = median(near); }
  }
  const pairs = taps.map((tap) => ({ tap, knock: null }));
  if (center !== null) {
    const used = new Set();
    for (const p of pairs) {
      let pick = null;
      for (const k of knocks) {
        if (used.has(k) || Math.abs(p.tap - k - center) > 0.06) continue; // weit genug, dass echtes Streuen sichtbar bleibt
        if (pick === null || Math.abs(p.tap - k - center) < Math.abs(p.tap - pick - center)) pick = k;
      }
      if (pick !== null) { used.add(pick); p.knock = pick; }
    }
  }
  const diffs = pairs.filter((p) => p.knock !== null).map((p) => (p.tap - p.knock) * 1000);
  const mid = diffs.length ? median(diffs) : 0;
  const mad = diffs.length ? median(diffs.map((d) => Math.abs(d - mid))) : 0;
  const kept = diffs.filter((d) => Math.abs(d - mid) <= Math.max(3, 3 * 1.4826 * mad));
  const n = kept.length;
  const scatter = n ? Math.round(spread(kept) * 10) / 10 : 0;
  const base = { pairs, n, scatter, outliers: diffs.length - n, unc: uncertainty(scatter, n) };
  if (n === 0) return { ...base, ok: false, reason: 'nichts' };
  if (n < KNOCK_MIN) return { ...base, ok: false, reason: 'wenige' };
  if (scatter > KNOCK_REJECT) return { ...base, ok: false, reason: 'streuung' };
  return { ...base, ok: true, diff: median(kept), warn: scatter > KNOCK_WARN };
}

// ---------- Mitgehörter Klick der App ----------
//
// Läuft der Klick über den Lautsprecher, hört das Mikrofon ihn in der Hörweise „Klatschen" mit. Er
// kommt immer im selben Abstand zum geplanten Klick an, auf Bruchteile einer Millisekunde gleich.
// So gleichmäßig spielt kein Mensch. Ein Haufen von Ereignissen, die bei mindestens 40 % der Klicks
// innerhalb von ±1,5 ms im selben Abstand liegen, ist deshalb der Klick selbst.
export const ECHO_SHARE = 0.4;
export const ECHO_WIDTH = 0.0015;
// offs = [{ d: Abstand zum Klick (s), k: Nummer des Klicks }], clicks = wie viele Klicks es bisher
// gab. Zurück { at, count } oder null.
export function lockedCluster(offs, clicks) {
  let best = null;
  for (const o of offs) {
    const near = offs.filter((x) => Math.abs(x.d - o.d) <= ECHO_WIDTH);
    const ks = new Set(near.map((x) => x.k)).size;
    if (!best || ks > best.ks) best = { ks, near };
  }
  if (!best || best.ks < Math.max(4, Math.ceil(ECHO_SHARE * clicks))) return null;
  return { at: median(best.near.map((x) => x.d)), count: best.ks };
}

// SPDX-License-Identifier: GPL-3.0-or-later
// Dauerhaft lernen: Fälligkeit je Teil. Gezählt wird der erste („kalte") Versuch eines Teils an
// einem Tag, an dem es fällig ist. Gelingt er, wandert das Teil ein Fach weiter und kommt nach
// längerer Pause wieder; misslingt er, geht es zurück. Reine Rechenregeln plus ein eigener
// Speicherplatz (die ältere Fassung auf derselben Adresse kennt diese Daten nicht).
//
// Alle Zahlen hier sind begründete Startwerte, keine Messwerte.

const KEY = 'rhythmus-puzzle.learn.v1';

export const MODES = ['played', 'heard']; // Üben (mit Bewertung) und Erkennen
export const INTERVALS = [1, 2, 4, 8, 16]; // Tage bis zur nächsten Fälligkeit nach Fach 1 bis 5
export const BOX_MAX = INTERVALS.length; // Fächer 0 (neu oder zurückgefallen) bis 5
export const PLAY_MIN = 8; // so viele Töne eines Teils braucht eine Runde, damit sie als Versuch zählt
export const PLAY_PCT = 90; // ab so viel Prozent sauber gilt der Versuch als gelungen
export const BAD_PCT = 60; // darunter geht es zwei Fächer zurück statt eines
export const MISS_DAYS = 3; // so lange gilt ein Fehler als „zuletzt fehlerhaft"
export const WEIGHT = { due: 3, missed: 3, other: 1 }; // Gewichte für den Zufall

const DAY = 86400000;

// Kalendertag (Ortszeit) als fortlaufende Zahl
export function dayOf(ts) {
  const d = new Date(ts);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
}

export function fresh() {
  return { played: {}, heard: {} };
}

function entry(L, mode, code) {
  return L[mode][code] || (L[mode][code] = { box: 0, last: 0, tried: 0, miss: 0 });
}

// Nur Erwartetes übernehmen; isPiece prüft, ob ein Schlüssel ein Teil ist.
export function sanitize(raw, isPiece) {
  const L = fresh();
  if (!raw || typeof raw !== 'object') return L;
  const num = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  for (const mode of MODES) {
    const src = raw[mode];
    if (!src || typeof src !== 'object') continue;
    for (const code of Object.keys(src)) {
      const e = src[code];
      if (!isPiece(code) || !e || typeof e !== 'object') continue;
      L[mode][code] = { box: Math.min(BOX_MAX, num(e.box)), last: num(e.last), tried: num(e.tried), miss: num(e.miss) };
    }
  }
  return L;
}

export function load(isPiece) {
  try {
    return sanitize(JSON.parse(localStorage.getItem(KEY) || 'null'), isPiece);
  } catch (err) {
    return fresh();
  }
}

export function save(L) {
  try {
    localStorage.setItem(KEY, JSON.stringify(L));
  } catch (err) {
    // Speicher voll oder gesperrt: weiter ohne Merken
  }
}

// In wie vielen Tagen das Teil wieder fällig ist (0 = heute, auch für Neues und Überfälliges)
export function dueIn(L, mode, code, now) {
  const e = L[mode][code];
  if (!e || !e.box || !e.last) return 0;
  return Math.max(0, dayOf(e.last) + INTERVALS[e.box - 1] - dayOf(now));
}

// Fällig und heute noch nicht versucht: Nur dann zählt ein Versuch.
export function isDue(L, mode, code, now) {
  const e = L[mode][code];
  if (e && e.tried === dayOf(now)) return false;
  return dueIn(L, mode, code, now) === 0;
}

export function dueList(L, mode, codes, now) {
  return codes.filter((c) => isDue(L, mode, c, now));
}

// Reihenfolge zum Abarbeiten: erst was schon einmal saß und überfällig ist (am längsten zuerst),
// dann Zurückgefallenes, dann ganz Neues in der gegebenen Reihenfolge.
export function dueOrder(L, mode, codes, now) {
  const rank = (c) => {
    const e = L[mode][c];
    if (!e || (!e.last && !e.miss)) return [2, 0];
    if (e.box && e.last) return [0, dayOf(e.last) + INTERVALS[e.box - 1]];
    return [1, 0];
  };
  return dueList(L, mode, codes, now)
    .map((c, i) => ({ c, i, r: rank(c) }))
    .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || a.i - b.i)
    .map((x) => x.c);
}

// Zuletzt fehlerhaft: Fehler in den letzten Tagen und seither kein gezählter Erfolg
export function recentMiss(L, mode, code, now) {
  const e = L[mode][code];
  return !!e && e.miss > e.last && dayOf(now) - dayOf(e.miss) <= MISS_DAYS;
}

// Einen Versuch verbuchen. ok: gelungen; bad: deutlich misslungen (zwei Fächer zurück).
// Liefert, was passiert ist: 'up', 'down' oder 'none' (nicht fällig oder heute schon versucht),
// dazu das neue Fach und in wie vielen Tagen das Teil wieder fällig ist.
export function attempt(L, mode, code, ok, now, bad = false) {
  const e = entry(L, mode, code);
  const counts = isDue(L, mode, code, now);
  if (!ok) e.miss = now;
  let result = 'none';
  if (counts) {
    e.tried = dayOf(now);
    if (ok) {
      e.box = Math.min(BOX_MAX, e.box + 1);
      e.last = now;
      result = 'up';
    } else {
      e.box = Math.max(0, e.box - (bad ? 2 : 1));
      result = 'down';
    }
  }
  return { code, result, box: e.box, next: nextFor(L, mode, code, now) };
}

// Eine bewertete Runde beim Üben: perPiece wie in game.js ({code: {ok,total,extra}}).
// Teile mit zu wenigen Tönen zählen nicht als Versuch.
export function settleRound(L, perPiece, now) {
  const out = [];
  for (const code of Object.keys(perPiece)) {
    const p = perPiece[code];
    if (p.total < PLAY_MIN) continue;
    const pct = (100 * p.ok) / (p.total + p.extra);
    out.push(attempt(L, 'played', code, pct >= PLAY_PCT, now, pct < BAD_PCT));
  }
  return out;
}

// Gewichteter Zufall: Fälliges und zuletzt Fehlerhaftes bevorzugt, nie das Teil von eben (avoid).
// rnd: Zufallszahl 0 bis 1 (für Tests ersetzbar).
export function pick(L, mode, codes, now, avoid = null, rnd = Math.random) {
  const pool = codes.length > 1 ? codes.filter((c) => c !== avoid) : codes;
  const weights = pool.map((c) => (isDue(L, mode, c, now) ? WEIGHT.due : recentMiss(L, mode, c, now) ? WEIGHT.missed : WEIGHT.other));
  let x = rnd() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) {
    x -= weights[i];
    if (x < 0) return pool[i];
  }
  return pool[pool.length - 1];
}

// In wie vielen Tagen ein Versuch mit diesem Teil wieder zählt (0 = heute). Wer heute schon
// versucht hat, ist frühestens morgen wieder dran.
export function nextFor(L, mode, code, now) {
  const e = L[mode][code];
  const d = dueIn(L, mode, code, now);
  return e && e.tried === dayOf(now) ? Math.max(1, d) : d;
}

// Wann das nächste Teil fällig wird (Tage); null ohne Teile
export function nextDue(L, mode, codes, now) {
  let best = null;
  for (const c of codes) {
    const d = nextFor(L, mode, c, now);
    if (best === null || d < best) best = d;
  }
  return best;
}

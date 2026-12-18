// SPDX-License-Identifier: GPL-3.0-or-later
// Spielelemente: Serie in der Runde, Sterne je Teil, Punkte mit Stufen und Abzeichen.
// Reine Rechenregeln plus ein eigener Speicherplatz. Der Spielstand liegt bewusst nicht im
// gemeinsamen Speicher der App: Die ältere Fassung auf derselben Adresse kennt ihn nicht und
// würde ihn beim Speichern wegwerfen.

const KEY = 'rhythmus-puzzle.game.v1';

export const POINTS = { hit: 10, round: 20, heard: 20 }; // je genauem Treffer, je fertiger Runde, je richtig Erkanntem
export const STREAK_BONUS = 10; // je so viele Treffer in Folge gibt jeder weitere Treffer einen Punkt mehr
export const STREAK_MARKS = [10, 25, 50, 100]; // Marken, bei denen die Serie kurz aufleuchtet
export const STAR_MIN = 8; // so viele Töne eines Teils braucht eine Runde, damit sie für Sterne zählt
export const STAR_PCT = [70, 85, 95]; // Anteil genau für einen, zwei, drei Sterne
export const STAR_BPM = 80; // drei Sterne gibt es erst ab diesem Tempo
export const LEVEL_STEP = 500; // Stufe n braucht n mal so viele Punkte
export const ROUND_MIN = 8; // so viele Töne muss eine Runde haben, damit sie als fertige Runde zählt

export const BADGES = [
  { id: 'erste', name: 'Erste Runde', text: 'Eine bewertete Runde gespielt', icon: 'check' },
  { id: 'hundert', name: '100 %', text: 'Eine Runde ohne Fehler', icon: 'target' },
  { id: 'serie25', name: 'Serie 25', text: '25 genau in Folge', icon: 'flame' },
  { id: 'serie50', name: 'Serie 50', text: '50 genau in Folge', icon: 'flame' },
  { id: 'bpm80', name: '80 BPM frei', text: 'Tempo bis 80 freigeschaltet', icon: 'speed' },
  { id: 'bpm100', name: '100 BPM frei', text: 'Tempo bis 100 freigeschaltet', icon: 'speed' },
  { id: 'allestern', name: 'Alle mit Stern', text: 'Jedes Teil hat mindestens einen Stern', icon: 'star' },
  { id: 'zehn3', name: '10 × 3 Sterne', text: 'Zehn Teile mit drei Sternen', icon: 'star' },
];

export function fresh() {
  return { points: 0, stars: {}, best: 0, badges: [] };
}

// Nur Erwartetes übernehmen; isPiece prüft, ob ein Schlüssel ein Teil ist.
export function sanitize(raw, isPiece) {
  const g = fresh();
  if (!raw || typeof raw !== 'object') return g;
  const count = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  g.points = count(raw.points);
  g.best = count(raw.best);
  if (raw.stars && typeof raw.stars === 'object') {
    for (const code of Object.keys(raw.stars)) {
      const n = Math.min(3, count(raw.stars[code]));
      if (n && isPiece(code)) g.stars[code] = n;
    }
  }
  if (Array.isArray(raw.badges)) {
    for (const b of BADGES) if (raw.badges.includes(b.id)) g.badges.push(b.id);
  }
  return g;
}

export function load(isPiece) {
  try {
    return sanitize(JSON.parse(localStorage.getItem(KEY) || 'null'), isPiece);
  } catch (err) {
    return fresh();
  }
}

export function save(g) {
  try {
    localStorage.setItem(KEY, JSON.stringify(g));
  } catch (err) {
    // Speicher voll oder gesperrt: weiter ohne Merken
  }
}

// Stufe zu einem Punktestand: Stufe 1 beginnt bei 0, jede Stufe n braucht n * LEVEL_STEP Punkte.
export function levelOf(points) {
  let level = 1;
  let base = 0;
  while (points >= base + level * LEVEL_STEP) {
    base += level * LEVEL_STEP;
    level++;
  }
  return { level, have: points - base, need: level * LEVEL_STEP };
}

// Punkte für einen genauen Treffer bei dieser Serie (die Serie schon mitgezählt)
export function hitPoints(streak) {
  return POINTS.hit + Math.floor(streak / STREAK_BONUS);
}

// Sterne für ein Teil aus einer Runde: ok von total Tönen genau (extra = Schläge zu viel), beim Tempo bpm.
export function starsFor(ok, total, extra, bpm) {
  if (total < STAR_MIN) return 0;
  const pct = (100 * ok) / (total + extra);
  if (pct >= STAR_PCT[2] && bpm >= STAR_BPM) return 3;
  if (pct >= STAR_PCT[1]) return 2;
  if (pct >= STAR_PCT[0]) return 1;
  return 0;
}

export function starTotal(g) {
  let n = 0;
  for (const code of Object.keys(g.stars)) n += g.stars[code];
  return n;
}

// Eine bewertete Runde abrechnen. round: { perPiece: {code: {ok,total,extra}}, ok, total, extra,
// points (Treffer samt Serienbonus), bestStreak, bpm, bpmLimit, aborted }. pieces: alle Teile (ohne Pause).
// Verändert g und liefert, was neu ist.
export function settle(g, round, pieces) {
  const before = levelOf(g.points).level;
  const out = { hitPoints: round.points, roundPoints: 0, points: 0, newStars: {}, newBadges: [], levelUp: 0 };
  const counts = !round.aborted && round.total >= ROUND_MIN;
  if (counts) out.roundPoints = POINTS.round;
  out.points = out.hitPoints + out.roundPoints;
  g.points += out.points;
  if (round.bestStreak > g.best) g.best = round.bestStreak;
  for (const code of Object.keys(round.perPiece)) {
    const p = round.perPiece[code];
    const n = starsFor(p.ok, p.total, p.extra, round.bpm);
    const had = g.stars[code] || 0;
    if (n > had) {
      g.stars[code] = n;
      out.newStars[code] = n - had;
    }
  }
  const earn = (id, yes) => {
    if (yes && !g.badges.includes(id)) {
      g.badges.push(id);
      out.newBadges.push(id);
    }
  };
  earn('erste', counts);
  earn('hundert', counts && round.ok === round.total && !round.extra);
  earn('serie25', g.best >= 25);
  earn('serie50', g.best >= 50);
  earnLimit(g, round.bpmLimit, out.newBadges);
  earn('allestern', pieces.every((c) => g.stars[c] >= 1));
  earn('zehn3', pieces.filter((c) => g.stars[c] === 3).length >= 10);
  const after = levelOf(g.points).level;
  if (after > before) out.levelUp = after;
  return out;
}

// Abzeichen fürs freigeschaltete Tempo (auch für Stände von vor den Spielelementen)
export function earnLimit(g, bpmLimit, news = []) {
  for (const [id, need] of [['bpm80', 80], ['bpm100', 100]]) {
    if (bpmLimit >= need && !g.badges.includes(id)) {
      g.badges.push(id);
      news.push(id);
    }
  }
  return news;
}

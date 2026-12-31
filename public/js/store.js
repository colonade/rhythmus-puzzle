// SPDX-License-Identifier: GPL-3.0-or-later
// Alles bleibt lokal auf dem Gerät (localStorage). Keine Konten, kein Server.
import { isSlot, isPiece, BEATS } from './pieces.js?v=0.66.0';

const KEY = 'rhythmus-puzzle.v1';
const FORMAT = 3;
export const BPM_MIN = 30; // Tempo-Bereich
export const BPM_MAX = 160;
// Schneller wird es Schritt für Schritt: Anfangs geht es bis 60 BPM. Wer dreimal eine Runde mit
// mindestens 90 % nahe an der Grenze schafft, bekommt 20 BPM dazu (80, 100 … 160).
export const BPM_START = 60;
export const BPM_STEP = 20;
export const UNLOCK = { rounds: 3, pct: 90, near: 10, notes: 8 };
export const RUNS_MAX = 30; // so viele fertige Durchgänge beim Erkennen bleiben im Fortschritt
export const MIX_MAX = 40; // so viele Verwechslungen merkt sich die App höchstens

export function defaults() {
  return {
    format: FORMAT,
    bar: ['1000', '1010', '1101', '0100'],
    fullBar: null, // der ganze Takt, solange „Ein Teil" geübt wird
    single: false, // true: ein einzelnes Teil im Wechsel mit Pause üben
    bpm: 50,
    bpmLimit: BPM_START, // bis hierher ist das Tempo frei
    unlock: 0, // Runden mit mindestens 90 % an der Grenze, seit sie zuletzt stieg
    notes: false, // den Takt zusätzlich in Noten zeigen
    clickMode: 'beat', // Stützklick: 'off', 'beat' (Viertel) oder 'sub' (Hi-Hat auf der Unterteilung, Snare auf der 1)
    tone: true, // Takt vorspielen
    cover: false, // beim Bewerten den Takt verdecken
    evalMode: 'off', // Bewerten beim Üben: 'off', 'tap' oder 'mic'
    setup: false, // Einrichtung beim ersten Start erledigt (oder übersprungen)
    tol: 45, // Toleranz in ms
    sens: 'mittel', // Mikrofon-Empfindlichkeit
    micKind: null, // worauf das Mikrofon hört: 'bass' oder 'hell'; null = noch nicht gewählt
    micRise: null, // wie laut die Töne beim Kalibrieren des Mikrofons waren (Hörweise Bass)
    micLeak: 0, // Hörweise Bass: wie viel der App-Töne über Lautsprecher in den Tiefen ankommt (beim Einzählen gelernt)
    micAuto: false, // Mikrofon-Versatz ohne Spielen gemessen (die App hört ihren eigenen Klick)
    tapAuto: false, // Tipp-Versatz mit dem Mikrofon gemessen (es hört das Klopfen der Tipps)
    calHand: { tap: 0, mic: 0 }, // was vom Versatz von Hand nachgestellt ist, in ms
    cal: { tap: null, mic: null }, // gemessener Versatz in ms je Eingabe, null = noch nicht kalibriert
    calUnc: { tap: null, mic: null }, // wie genau der Versatz gemessen ist (± ms, 95 %)
    calRoute: { tap: null, mic: null }, // Tonweg beim Kalibrieren: { rate, base, out, mic, stamp, bpm }
    stats: {}, // je Teil: { total, ok, n, sumAbs, best }
    // Erkennen: Vorrat ('alle' = Zufall, 'durchgang' = alle einmal, 'auswahl'), die eigene Auswahl und wie viele Teile je Aufgabe
    quiz: { pool: 'alle', pick: ['1000', '1010', '1100', '1111'], len: 1 },
    heard: {}, // je Teil beim Erkennen: { total, ok }
    // Beim Erkennen verwechselt: { right, wrong, n }, neueste zuerst. wrong ist null, wenn nichts geantwortet wurde.
    mix: [],
    // Erkennen, „Alle einmal": laufender Durchgang { order, pos, ok, start, wrong } oder null
    run: null,
    runs: [], // fertige Durchgänge, neueste zuerst: { start, end, ok, total, wrong }
  };
}

const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const count = (v) => Math.max(0, Math.min(1e9, Math.round(num(v, 0)))); // ganze Anzahl, nie negativ

// Tonweg beim Kalibrieren; nur plausible Werte
function cleanRoute(r) {
  if (!r || typeof r !== 'object') return null;
  const out = {};
  const ms = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 5000 ? Math.round(v) : undefined);
  if (typeof r.rate === 'number' && r.rate >= 8000 && r.rate <= 384000) out.rate = Math.round(r.rate);
  if (ms(r.base) !== undefined) out.base = ms(r.base);
  if (ms(r.out) !== undefined) out.out = ms(r.out);
  if (typeof r.mic === 'string' && r.mic) out.mic = r.mic.slice(0, 40);
  if (r.stamp === 'b' || r.stamp === 'p') out.stamp = r.stamp; // Tipp-Zeit vom Browser oder vom Programm
  if (typeof r.bpm === 'number' && r.bpm >= 30 && r.bpm <= 300) out.bpm = Math.round(r.bpm); // Tempo der Kalibrierung
  // Puffer-Einstellung beim Messen ('interactive', 'balanced', 'playback' oder Sekunden)
  if (['interactive', 'balanced', 'playback'].includes(r.hint) || (typeof r.hint === 'number' && r.hint >= 0.003 && r.hint <= 0.5)) out.hint = r.hint;
  return Object.keys(out).length ? out : null;
}

// Nimmt gespeicherte Daten nur an, soweit sie plausibel sind.
export function sanitize(raw) {
  const d = defaults();
  if (!raw || typeof raw !== 'object') return d;
  const s = { ...d };
  if (Array.isArray(raw.bar) && raw.bar.length === BEATS && raw.bar.every(isSlot)) s.bar = raw.bar.slice();
  if (Array.isArray(raw.fullBar) && raw.fullBar.length === BEATS && raw.fullBar.every(isSlot)) s.fullBar = raw.fullBar.slice();
  s.single = raw.single === true;
  const lim = Number(raw.bpmLimit);
  // Wer schon vor der Grenze schneller geübt hat, behält sein Tempo (aufgerundet auf die nächste Stufe)
  const had = Math.min(BPM_MAX, Math.max(BPM_START, BPM_START + Math.ceil((num(raw.bpm, d.bpm) - BPM_START) / BPM_STEP) * BPM_STEP));
  s.bpmLimit = lim >= BPM_START && lim <= BPM_MAX && (lim - BPM_START) % BPM_STEP === 0 ? lim : had;
  s.unlock = Math.min(UNLOCK.rounds - 1, count(raw.unlock));
  s.bpm = Math.min(s.bpmLimit, Math.max(BPM_MIN, Math.round(num(raw.bpm, d.bpm))));
  if (['off', 'beat', 'sub'].includes(raw.clickMode)) s.clickMode = raw.clickMode;
  else if (raw.click === false) s.clickMode = 'off';
  s.notes = raw.notes === true;
  s.tone = raw.tone !== false;
  s.cover = raw.cover === true;
  s.evalMode = ['off', 'tap', 'mic'].includes(raw.evalMode) ? raw.evalMode : d.evalMode;
  s.setup = raw.setup === true;
  s.tol = [30, 45, 70].includes(Number(raw.tol)) ? Number(raw.tol) : d.tol;
  s.sens = ['niedrig', 'mittel', 'hoch'].includes(raw.sens) ? raw.sens : d.sens;
  s.micKind = ['bass', 'hell'].includes(raw.micKind) ? raw.micKind : null;
  s.micRise = s.micKind === 'bass' && Number(raw.micRise) > 0 && Number(raw.micRise) < 2 ? Number(raw.micRise) : null;
  s.micLeak = s.micKind === 'bass' && Number(raw.micLeak) > 0 && Number(raw.micLeak) <= 0.5 ? Number(raw.micLeak) : 0;
  for (const mode of ['tap', 'mic']) {
    const v = raw.cal ? raw.cal[mode] : null; // nur eine echte Zahl; '' oder false wären sonst 0 ms
    // Ältere Fassungen haben den Versatz gegen eine andere Uhr gemessen: neu kalibrieren.
    // Ohne gewählte Hörweise gibt es auch keine gültige Mikrofon-Kalibrierung, und in der Hörweise
    // Bass keine ohne die dabei gemessene Lautstärke (bis 0.17 gab es sie nicht oder anders gemessen),
    // es sei denn, der Versatz ist ohne Spielen gemessen: Dann lernt die App die Lautstärke beim Üben.
    const unset = typeof v !== 'number' || !Number.isFinite(v) || raw.format !== FORMAT || (mode === 'mic' && (!s.micKind || (s.micKind === 'bass' && s.micRise === null && raw.micAuto !== true)));
    s.cal[mode] = unset ? null : Math.max(-500, Math.min(1000, Math.round(v)));
    const hand = raw.calHand ? raw.calHand[mode] : 0;
    s.calHand = { ...s.calHand, [mode]: s.cal[mode] !== null && typeof hand === 'number' && Number.isFinite(hand) ? Math.max(-1500, Math.min(1500, Math.round(hand))) : 0 };
    const unc = raw.calUnc ? raw.calUnc[mode] : null;
    s.calUnc = { ...s.calUnc, [mode]: s.cal[mode] !== null && typeof unc === 'number' && unc >= 1 && unc <= 500 ? Math.round(unc) : null };
    s.calRoute = { ...s.calRoute, [mode]: s.cal[mode] !== null ? cleanRoute(raw.calRoute && raw.calRoute[mode]) : null };
  }
  // Bis 0.20 wurde die Zeit eines Basstons anders bestimmt, im Mittel rund 4 ms anders: Eine damit
  // gespielte Kalibrierung passt nicht mehr. Erkennbar daran, dass ihr der Tonweg fehlt (den gibt
  // es seit 0.21). Ohne Spielen gemessene Kalibrierungen hängen nicht davon ab.
  if (s.cal.mic !== null && s.micKind === 'bass' && raw.micAuto !== true && !s.calRoute.mic) {
    s.cal.mic = null;
    s.calHand = { ...s.calHand, mic: 0 };
    s.calUnc = { ...s.calUnc, mic: null };
  }
  s.micAuto = raw.micAuto === true && s.cal.mic !== null;
  s.tapAuto = raw.tapAuto === true && s.cal.tap !== null;
  if (raw.stats && typeof raw.stats === 'object') {
    for (const [code, st] of Object.entries(raw.stats)) {
      if (!isSlot(code) || !st || typeof st !== 'object') continue;
      const total = count(st.total);
      s.stats[code] = {
        total,
        ok: Math.min(total, count(st.ok)), // nie mehr Treffer als Schläge
        n: Math.min(total, count(st.n)),
        sumAbs: Math.max(0, num(st.sumAbs, 0)),
        best: Math.min(200, count(st.best)), // Tempo in BPM
      };
    }
  }
  const q = raw.quiz && typeof raw.quiz === 'object' ? raw.quiz : {};
  s.quiz = {
    pool: ['auswahl', 'durchgang'].includes(q.pool) ? q.pool : 'alle',
    pick: Array.isArray(q.pick) ? [...new Set(q.pick.filter(isPiece))] : d.quiz.pick.slice(),
    len: [1, 2, 4].includes(Number(q.len)) ? Number(q.len) : 1,
  };
  if (raw.heard && typeof raw.heard === 'object') {
    for (const [code, h] of Object.entries(raw.heard)) {
      if (!isPiece(code) || !h || typeof h !== 'object') continue;
      const total = count(h.total);
      s.heard[code] = { total, ok: Math.min(total, count(h.ok)) };
    }
  }
  if (Array.isArray(raw.mix)) {
    const seen = new Set();
    for (const m of raw.mix) {
      if (!m || typeof m !== 'object' || !isPiece(m.right)) continue;
      const wrong = isPiece(m.wrong) && m.wrong !== m.right ? m.wrong : null;
      if (m.wrong !== null && m.wrong !== undefined && wrong === null) continue;
      const key = m.right + '>' + wrong;
      if (seen.has(key) || s.mix.length >= MIX_MAX) continue;
      seen.add(key);
      s.mix.push({ right: m.right, wrong, n: Math.max(1, Math.round(num(m.n, 1))) });
    }
  }
  const r = raw.run;
  if (r && typeof r === 'object' && Array.isArray(r.order) && r.order.length > 0 && r.order.every(isPiece)
      && new Set(r.order).size === r.order.length) {
    const pos = Math.min(r.order.length, count(r.pos));
    if (pos < r.order.length) {
      s.run = {
        order: r.order.slice(),
        pos,
        ok: Math.min(pos, count(r.ok)),
        start: num(r.start, Date.now()),
        wrong: Array.isArray(r.wrong) ? r.wrong.filter(isPiece) : [],
      };
    }
  }
  if (Array.isArray(raw.runs)) {
    for (const x of raw.runs) {
      if (!x || typeof x !== 'object' || s.runs.length >= RUNS_MAX) continue;
      const total = count(x.total);
      if (!total) continue;
      s.runs.push({
        start: num(x.start, 0),
        end: num(x.end, 0),
        ok: Math.min(total, count(x.ok)),
        total,
        wrong: Array.isArray(x.wrong) ? x.wrong.filter(isPiece) : [],
      });
    }
  }
  // Eine freie Grenze über dem Anfang ist nur mit eigenem Spielen zu haben: erspielt, oder aus der
  // Zeit vor der Grenze übernommen. Wer keine einzige bewertete Runde im Fortschritt hat, fängt wie
  // ein neuer Nutzer an (sonst stünde ein früher Besucher ohne Fortschritt bei Tempo 160).
  const hasPlayed = Object.keys(s.stats).some((c) => s.stats[c].total > 0);
  if (!hasPlayed && s.bpmLimit > BPM_START) {
    s.bpmLimit = BPM_START;
    s.unlock = 0;
    s.bpm = d.bpm;
  }
  return s;
}

export function load() {
  try {
    return sanitize(JSON.parse(localStorage.getItem(KEY) || 'null'));
  } catch (err) {
    return defaults();
  }
}

// Schlägt das Speichern fehl (Speicher voll, gesperrt, vom Browser verworfen), läuft die App weiter,
// merkt sich aber nichts. Das soll man sehen: Die App meldet sich über onSaveFail.
let failHook = null;
export function onSaveFail(cb) {
  failHook = cb;
}

export function save(state) {
  try {
    const json = JSON.stringify(state);
    localStorage.setItem(KEY, json);
    if (localStorage.getItem(KEY) !== json) throw new Error('nicht übernommen');
    return true;
  } catch (err) {
    if (failHook) failHook(err);
    return false;
  }
}

// Kann der Browser hier überhaupt speichern? 'ok' oder ein kurzer Grund (für Hinweis und Diagnose).
export function storageState() {
  try {
    const k = KEY + '.probe';
    localStorage.setItem(k, '1');
    const ok = localStorage.getItem(k) === '1';
    localStorage.removeItem(k);
    return ok ? 'ok' : 'nimmt nichts an';
  } catch (err) {
    return (err && err.name) || 'gesperrt';
  }
}

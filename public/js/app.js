// SPDX-License-Identifier: GPL-3.0-or-later
// Rhythmus-Puzzle: Oberfläche und Ablauf.
import { P4, P3, ALL, BEATS, REST, onsets, isPiece, singleBar, gridOf } from './pieces.js?v=0.66.0';
import { barSvg } from './notation.js?v=0.66.0';
import * as audio from './audio.js?v=0.66.0';
import { median, robustSd, score, targetWindows, LiveJudge, MAX_WINDOW } from './judge.js?v=0.66.0';
import { KNOCK_N, KNOCK_REJECT, lockedCluster, uncertainty, evaluateKnock, learnedLoudness, routeChanged, hintName } from './calib.js?v=0.66.0';
import { LOOP_N, LOOP_MAX, CHIRP_DUR, LOOP_DB, LOOP_REJECT, loopPings, makeChirp, measureLoop, evaluateLoop, joinCapture } from './loopback.js?v=0.66.0';
import { startMic, SENSITIVITY } from './mic.js?v=0.66.0';
import { load, save, onSaveFail, storageState, MIX_MAX, RUNS_MAX, BPM_MIN, BPM_MAX, BPM_START, BPM_STEP, UNLOCK } from './store.js?v=0.66.0';
import * as game from './game.js?v=0.66.0';
import * as learn from './learn.js?v=0.66.0';

const VERSION = '0.66.0';
const NUDGE = 5; // Schritt in ms beim Nachstellen von Hand
const SETTLE = 0.15; // so lange nach dem erwarteten Eintreffen wird ein Schlag noch angenommen
const SETTLE_BASS = 0.28; // Hörweise Bass meldet einen Anschlag erst nach gut 0,15 s: dann steht die genaue Zeit fest und dass danach ein Ton klingt
const AHEAD = 0.3; // so weit im Voraus werden Töne und Soll-Schläge geplant
const METER_MS = 200; // Skala der Anzeige „Letzter Schlag"
const MODE_NAME = { tap: 'Tippen', mic: 'Mikrofon' };
const CLICK_NAME = { off: 'aus', beat: 'Viertel', sub: 'Hi-Hat' };
const VIEW_NAME = { ueben: 'Üben', erkennen: 'Erkennen', fortschritt: 'Fortschritt' };
const KIND_NAME = { bass: 'Bass', hell: 'Klatschen' };
const KIND_HINT = {
  none: 'Bitte wählen, bevor du das Mikrofon kalibrierst.',
  bass: 'Die App hört nur auf tiefe Töne und spielt Klick, Hi-Hat und Ton hoch. So darf der Ton über Lautsprecher laufen. In der ersten Runde merkt sie sich, wie laut du spielst: Griffgeräusche und das Abdämpfen einer Saite, die viel leiser sind, zählen dann nicht als Anschlag. Am besten liegt das Handy 30 bis 60 cm vom Verstärker, der Verstärker auf Sprechlautstärke.',
  hell: 'Für Klatschen und helle Schläge. Nur mit Kopfhörern, sonst hört das Mikrofon Klick und Hi-Hat mit.',
};


// Passen Seite und Programm zusammen? Wenn nicht, hat der Browser alte und neue
// Dateien gemischt: einmal neu laden, sonst deutlich melden.
const pageVersion = (document.querySelector('meta[name="rp-version"]') || {}).content;
if (pageVersion !== VERSION) {
  const key = 'rp-neu-geladen-' + VERSION;
  let tried = true;
  try { tried = !!sessionStorage.getItem(key); sessionStorage.setItem(key, '1'); } catch (err) { /* ohne Speicher nicht neu laden */ }
  if (!tried) window.location.reload();
  throw new Error('Alte und neue Dateien sind gemischt (Seite ' + (pageVersion || 'alt') + ', Programm ' + VERSION + '). Bitte „Neu laden“ drücken.');
}

const S = load(); // dauerhaft gespeichert
const ui = { view: 'ueben', prev: 'ueben', compare: null, active: 0, filter: 'alle', slots: [], last: null, summary: null, done: false, barNo: 0, agg: [], calReturn: false, recArm: false, error: null, calResult: null, diag: null, calDiag: null };
const loop = { timer: null, nextT: 0, beat: 0, queue: [], history: [] };
const liveCache = {};
let session = null; // laufende Bewertung beim Üben
let cal = null; // laufende Kalibrierung
let starting = false; // Start läuft (Audio anwerfen, Mikrofon-Freigabe)
let startingFor = ''; // was gerade startet: 'loop', 'quiz' oder 'cal:<Art>'
let startToken = 0;

// Bricht einen Start ab, der noch auf Ton oder Mikrofon wartet. Beantwortet der Browser die
// Mikrofon-Abfrage nie (Abfrage weggeklickt), hinge die App sonst bis zum Neuladen fest. Kommt die
// Freigabe später doch noch, merkt der Start am geänderten Zähler, dass er nicht mehr gilt, und
// gibt das Mikrofon gleich wieder frei.
function cancelStart() {
  startToken++;
  if (!starting) return;
  starting = false;
  startingFor = '';
  renderControls();
  renderEval();
  renderSettings();
  renderQuizStatus();
}

function beginStart(what) {
  starting = true;
  startingFor = what;
  return ++startToken;
}

function endStart(token) {
  if (token !== startToken) return false; // abgebrochen oder überholt
  starting = false;
  startingFor = '';
  return true;
}
let ticking = false;

// ---------- kleine Helfer ----------

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

// Art eines Teils, für die Farbe: Sechzehntel, Triole oder Pause.
function kind(code) {
  return code === REST ? 'rest' : code.length === 3 ? 'k3' : 'k4';
}

function cells(code) {
  const wrap = el('span', 'cells ' + kind(code));
  for (const ch of code) wrap.append(el('span', ch === '1' ? 'dot on' : 'dot rest'));
  return wrap;
}

function fmtMs(ms) {
  if (ms === null || ms === undefined) return 'fehlt';
  const r = Math.round(ms);
  return (r > 0 ? '+' : r < 0 ? '−' : '±') + Math.abs(r) + ' ms';
}

function label(code) {
  return code === REST ? 'Pause' : code;
}

function pool() {
  if (ui.filter === 'vier') return P4;
  if (ui.filter === 'drei') return P3;
  return ALL;
}

function setLive(sel, index) {
  if (liveCache[sel] === index) return;
  liveCache[sel] = index;
  $$(sel + ' .slot').forEach((n, k) => n.classList.toggle('live', k === index));
  if (sel === '#bar') $$('#bar-notes .nb').forEach((n, k) => n.classList.toggle('live', k === index));
}

// Noten: SVG nur neu zeichnen, wenn sich der Inhalt geändert hat
function showNotes(box, codes) {
  box.hidden = !codes;
  const key = codes ? codes.join() : '';
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.innerHTML = codes ? barSvg(codes) : '';
}

function startError(err) {
  return err && err.name === 'NotAllowedError'
    ? 'Mikrofon nicht freigegeben.\nErlaube den Zugriff im Browser und starte erneut.'
    : 'Start nicht möglich: ' + (err && err.message ? err.message : 'unbekannter Fehler');
}

// Für die Anzeige: Wann hört man, was geplant wurde? Am besten weiß das der Browser
// (outputLatency). Meldet er nichts, ist der Tipp-Versatz die beste Schätzung; er enthält aber
// auch die Verzögerung des Bildschirms und die eigene Spielweise und ist deshalb eher zu groß.
// Was jetzt gezeichnet wird, erscheint erst ein bis zwei Bilder später: so viel voraus.
const PAINT_AHEAD = 0.025;
function heardNow() {
  const known = audio.heardLag();
  const lag = known !== null ? known : S.cal.tap !== null ? Math.min(0.4, Math.max(0, S.cal.tap / 1000)) : 0;
  return audio.now() - lag + PAINT_AHEAD;
}

// ---------- Anzeige: Üben ----------

// Baut Knöpfe neu und gibt danach dem Knopf mit demselben data-Wert den Fokus zurück,
// sonst landet er nach jeder Auswahl ganz oben.
function keepFocus(sel, attr, build) {
  const a = document.activeElement;
  const box = $(sel);
  const key = a && box && box.contains(a) && a.dataset ? a.dataset[attr] : undefined;
  build();
  if (key === undefined) return;
  const n = $(sel).querySelector('[data-' + attr + '="' + key + '"]');
  if (n) n.focus({ preventScroll: true });
}

// Spielstand: Punkte, Sterne je Teil, beste Serie, Abzeichen (eigener Speicherplatz, siehe game.js)
let G = game.load(isPiece);
if (game.earnLimit(G, S.bpmLimit).length) game.save(G);

// Fälligkeit je Teil (Fächer und Abstände, siehe learn.js)
let L = learn.load(isPiece);
const days = (n) => (n <= 0 ? 'heute' : n === 1 ? 'morgen' : 'in ' + n + ' Tagen');
const dueNow = (mode = 'played') => learn.dueOrder(L, mode, mode === 'heard' ? QUIZ_ALL : ALL, Date.now());
// Läuft gerade das Abarbeiten der fälligen Teile (ein fälliges Teil allein im Takt)?
const dueRunning = () => !!ui.dueCode && S.single && S.bar.includes(ui.dueCode) && !ui.compare;

function renderDue() {
  const n = dueNow().length;
  const b = $('#due-go');
  b.textContent = n ? 'Fällig: ' + n : 'Nichts fällig';
  b.disabled = !n;
  b.classList.toggle('on', n > 0);
  const next = learn.nextDue(L, 'played', ALL, Date.now());
  const say = n ? 'Fällige Teile üben (' + n + '). Es zählt der erste bewertete Versuch des Tages.'
    : 'Heute ist nichts mehr fällig. Das nächste Teil ist ' + days(next) + ' dran.';
  b.title = say;
  b.setAttribute('aria-label', say);
}

// Das nächste fällige Teil allein in den Takt legen
function goDue() {
  const list = dueNow();
  if (!list.length) return;
  stopLoop(true);
  ui.dueCode = list[0];
  enterSingle(list[0]);
  ui.active = 0;
  ui.compare = null;
  ui.done = false;
  renderPractice();
  barChanged();
  window.scrollTo(0, 0);
}

// Drei Sterne, n davon voll; fresh: so viele davon sind eben erst dazugekommen
function starsEl(n, fresh = 0) {
  const box = el('span', 'stars');
  box.setAttribute('aria-hidden', 'true');
  for (let k = 0; k < 3; k++) box.append(el('i', 'star' + (k < n ? ' on' : '') + (k < n && k >= n - fresh ? ' new' : '')));
  return box;
}
const starSay = (c) => ', ' + (G.stars[c] || 0) + ' von 3 Sternen';

function renderBars() {
  $$('[data-bar-code]').forEach((n) => { n.textContent = S.bar.join(' '); });
  const evaluating = S.evalMode !== 'off';
  const done = isDone();
  keepFocus('#bar', 'slot', () => $('#bar').replaceChildren(...S.bar.map((c, i) => {
    const b = el('button', 'slot');
    b.type = 'button';
    b.dataset.slot = String(i);
    // Der Schreib-Cursor nur beim Bauen, nicht in der Runde und nicht im Ergebnis
    b.setAttribute('aria-pressed', String(!S.single && !session && !isDone() && i === ui.active));
    b.setAttribute('aria-label', 'Schlag ' + (i + 1) + ': ' + label(c) + (isPiece(c) ? starSay(c) : ''));
    b.append(el('span', 'num', String(i + 1)), cells(c), el('span', 'code', label(c)));
    // Sterne des Teils: beim Bauen und im Ergebnis (dort mit den neu gewonnenen), nicht in der Runde
    if (!session) {
      const news = done && ui.summary.game ? ui.summary.game.newStars[c] || 0 : 0;
      if (isPiece(c)) b.append(starsEl(G.stars[c] || 0, news));
      else b.append(el('span', 'stars'));
      if (news) b.classList.add('won');
    }
    if (evaluating && (session || done)) { // Befund nur in der Runde und im Ergebnis, nicht beim Bauen
      // Ergebnis vom letzten Mal, als dieser Schlag gespielt wurde
      const info = slotText((session ? session.slots : ui.slots)[i]);
      if (info.cls) b.classList.add(info.cls);
      b.append(el('span', 'dev', info.text));
    }
    return b;
  })));
  showNotes($('#bar-notes'), S.notes ? S.bar : null);
  $$('.notes-toggle').forEach((b) => b.setAttribute('aria-checked', String(S.notes)));
  const live = liveCache['#bar'];
  liveCache['#bar'] = -2;
  if (live >= 0) setLive('#bar', live);
  renderTray();
}

// Ergebnis eines Schlags in Worten.
function slotText(st) {
  if (!st) return { text: '\u00a0', cls: '' };
  const clean = st.ok === st.total && !st.extra;
  if (st.total === 1 && st.n === 1 && !st.extra) {
    const ms = shownMs(st.sum, st.ok === st.total);
    return { text: clean ? 'genau' : Math.abs(ms) + ' ms ' + (ms < 0 ? 'früh' : 'spät'), cls: clean ? 'clean' : 'off' };
  }
  const parts = [];
  if (st.total - st.n) parts.push((st.total - st.n) + (st.total - st.n === 1 ? ' fehlt' : ' fehlen'));
  if (st.n - st.ok) parts.push((st.n - st.ok) + ' daneben');
  if (st.extra) parts.push(st.extra + ' zu viel');
  return { text: parts.length ? parts.join('\n') : 'genau', cls: clean ? 'clean' : 'off' };
}

// Ein Teil als kleiner Knopf: nur die Punkte, die Ziffern stehen in der Beschriftung für Vorleser.
function pieceButton(c, withStars = false) {
  const b = el('button', 'piece ' + kind(c));
  b.type = 'button';
  b.dataset.code = c;
  b.title = label(c);
  b.setAttribute('aria-label', c === REST ? 'Pause, ein Schlag ohne Anschlag' : (c.length === 3 ? 'Triole ' : 'Teil ') + c + (withStars ? starSay(c) : ''));
  b.append(cells(c));
  if (withStars && c !== REST) b.append(starsEl(G.stars[c] || 0));
  return b;
}

function renderTray() {
  const used = new Set(S.single ? [] : S.bar);
  const mark = (b) => { if (used.has(b.dataset.code)) b.classList.add('used'); return b; };
  keepFocus('.tray-card', 'code', () => {
    $('#tray4').replaceChildren(...(S.single ? P4 : [...P4, REST]).map((c) => mark(pieceButton(c, true))));
    $('#tray3').replaceChildren(...P3.map((c) => mark(pieceButton(c, true))));
  });
  $('#tray-used').textContent = used.size && !S.single ? 'umrandet: schon im Takt' : '';
}

function renderPractice() {
  $$('#practice-mode button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.single === '1') === S.single)));
  const c = ui.compare;
  $('#compare-back').hidden = !c;
  renderDue();
  const dueLeft = dueRunning() ? dueNow().length : 0;
  $('#bar-hint').textContent = dueRunning()
    ? (S.evalMode === 'off' ? 'Fällig: ' + ui.dueCode + '. Zählt nur mit Bewertung.'
      : dueLeft ? 'Fällig: ' + ui.dueCode + '. Die erste Runde heute zählt.' : ui.dueCode + ' ist für heute gezählt.')
    : c
    ? (c.wrong
      ? 'Im Wechsel: Schlag 1 ist die richtige Lösung (' + c.right + '), Schlag 3 deine Antwort (' + c.wrong + ').'
      : 'Dieses Teil hast du beim Hören nicht erkannt. Es wechselt sich mit einem Schlag Pause ab.')
    : S.single
      ? 'Teil wählen. Es wechselt sich mit einem Schlag Pause ab.'
      : 'Schlag antippen, dann ein Teil wählen.';
}

function renderControls() {
  $$('[data-bpm-val]').forEach((n) => { n.textContent = String(S.bpm); });
  const r = $('#bpm-range');
  r.setAttribute('aria-valuenow', String(S.bpm));
  r.setAttribute('aria-valuetext', S.bpm + ' BPM');
  r.style.setProperty('--p', String((S.bpm - BPM_MIN) / (BPM_MAX - BPM_MIN)));
  r.style.setProperty('--lim', String((S.bpmLimit - BPM_MIN) / (BPM_MAX - BPM_MIN)));
  r.setAttribute('aria-valuemax', String(S.bpmLimit));
  $('#bpm-unlock').textContent = unlockText();
  const playing = !!loop.timer || startingFor === 'loop';
  const play = $('#play');
  const done = isDone();
  const measure = !playing && needsCal();
  play.classList.toggle('playing', playing);
  play.classList.toggle('again', !playing && done);
  play.classList.toggle('measure', measure);
  const text = loop.timer ? 'Stopp' : playing ? 'Abbrechen' : measure ? 'Erst messen' : done ? 'Nochmal' : 'Los';
  const sub = playing ? '' : measure ? 'etwa 30 Sekunden' : playLine();
  $('#play-text').textContent = text;
  $('#play-sub').textContent = sub;
  play.setAttribute('aria-label', sub ? text + ', ' + sub : text);
  $('#tone-toggle').setAttribute('aria-checked', String(S.tone));
  $('#cover-toggle').setAttribute('aria-checked', String(S.cover));
  $('#click-cycle-text').textContent = 'Klick: ' + { off: 'Aus', beat: 'Viertel', sub: 'Hi-Hat' }[S.clickMode];
  $('#click-cycle').classList.toggle('on', S.clickMode !== 'off');
  renderTop();
}

// Was „Los" spielt: Tempo und wie bewertet wird
function playLine() {
  if (ui.compare) return 'nur anhören';
  const mode = S.evalMode; // das Tempo steht gleich links neben dem Knopf
  return mode === 'off' ? 'ohne Bewertung' : mode === 'mic' ? KIND_NAME[S.micKind] || 'Mikrofon' : 'Tippen';
}

// Bewerten gewählt, aber dafür noch nicht gemessen: Dann misst „Los" erst.
function needsCal() {
  const mode = S.evalMode;
  if (ui.compare || mode === 'off') return false;
  return (mode === 'mic' && !S.micKind) || S.cal[mode] === null;
}

// Messen, danach zurück zum Üben
function startMeasure() {
  ui.calReturn = true;
  gotoCal();
  if (!cal && !starting) $('[data-cal="knock"]').click();
}

// Ansicht nach einer bewerteten Runde: Ergebnis und nächste Schritte statt Takt bauen
function isDone() {
  return !session && ui.done && !!ui.summary;
}

// Kopfzeile: Name des Bereichs; beim Bewerten welcher Takt läuft, danach „Runde fertig".
function renderTop() {
  let title = VIEW_NAME[ui.view] || 'Einstellungen';
  let info = '';
  const how = (mode) => (mode === 'mic' ? KIND_NAME[S.micKind] || 'Mikrofon' : MODE_NAME[mode]);
  if (ui.view === 'ueben' && session) {
    title = session.countIn > 0 || !ui.barNo ? 'Einzählen' : 'Takt ' + ui.barNo;
    info = S.bpm + ' BPM, ' + how(session.mode);
  } else if (ui.view === 'ueben' && isDone()) {
    title = 'Runde fertig';
    const n = ui.summary.bars || 0;
    info = ui.summary.bpm + ' BPM' + (n ? ', ' + n + (n === 1 ? ' Takt' : ' Takte') : '');
  }
  $('#view-title').textContent = title;
  $('#top-info').textContent = info;
  // Beim Bauen steht oben die Stufe; ein Tipp führt zum Fortschritt
  const ready = ui.view === 'ueben' && !session && !isDone();
  $('#level-chip').hidden = !ready;
  $('#top-info').hidden = ready;
  if (ready) {
    renderPractice(); // Hinweis und „Fällig" stimmen auch nach einer Runde
    const lv = game.levelOf(G.points);
    $('#level-name').textContent = 'Stufe ' + lv.level;
    $('#level-fill').style.width = Math.round((100 * lv.have) / lv.need) + '%';
    $('#level-pts').textContent = lv.have + '/' + lv.need;
    $('#level-chip').setAttribute('aria-label', 'Stufe ' + lv.level + ', ' + lv.have + ' von ' + lv.need + ' Punkten. Zum Fortschritt');
  }
  $('#open-opts').hidden = !(ui.view === 'erkennen' || (ui.view === 'ueben' && !session && !isDone()));
}

// Gerundete Abweichung zur Anzeige. 45,3 ms bei ±45 ms ist daneben, gerundet aber „45 ms": Dann
// wird 46 angezeigt, damit Zahl und Urteil zusammenpassen.
function shownMs(v, ok) {
  const ms = Math.round(v);
  if (!ok && Math.abs(ms) <= S.tol) return (v < 0 ? -1 : 1) * (S.tol + 1);
  return ms;
}

// Wo im Schlag eine Note liegt, für die Tendenz je Lage
function posKey(frac) {
  const f = Math.round((frac || 0) * 12); // Zwölftel: Sechzehntel und Triolen sind darin ganz
  if (f === 0) return 'zz';
  if (f === 6) return 'und';
  return f === 3 || f === 9 ? 's16' : 'tri';
}
const POS_NAME = { zz: 'auf der Zählzeit', und: 'auf dem Und', s16: 'auf den Sechzehnteln dazwischen', tri: 'auf den Triolen dazwischen' };
const POS_SHORT = { zz: 'Zählzeit', und: 'Und', s16: 'Sechzehntel', tri: 'Triolen' }; // für das kurze Ergebnis

// ---------- Hinweise zum Mikrofon-Pegel ----------
const CLIP_LEVEL = 0.98; // so voll ausgesteuert gilt als übersteuert
const CLIP_MIN = 5; // ab so vielen übersteuerten Stellen (je ~11 ms) in einer Runde ein Hinweis
const QUIET_LEVEL = 0.02; // lauter war nichts in der Runde: das Mikrofon hört kaum etwas (−34 dB)

// So viele Töne nahe dem Soll hintereinander „zu leise": Dann regelt vermutlich das Handy nach.
const QUIET_RUN = 4;
const QUIET_TEXT = 'Viele Töne wurden als zu leise verworfen. Vermutlich regelt das Handy die Mikrofon-Lautstärke nach: gleichmäßig kräftig spielen, Handy näher an den Verstärker oder Empfindlichkeit „hoch".';

function inputNote(s) {
  if (s.mode !== 'mic') return null;
  if (s.quietHint) return QUIET_TEXT;
  if (s.clips >= CLIP_MIN) return 'Das Mikrofon war übersteuert (' + s.clips + ' Stellen). Dann stimmen die Zeiten nicht: Handy weiter weg vom Verstärker legen oder leiser spielen.';
  if (s.loudest > 0 && s.loudest < QUIET_LEVEL) return 'Das Mikrofon hört kaum etwas. Handy näher an den Verstärker legen (30 bis 60 cm) oder lauter spielen.';
  return null;
}

// ---------- Tempo Schritt für Schritt ----------
function unlockNeed() {
  return S.bpmLimit - UNLOCK.near; // ab diesem Tempo zählt eine Runde
}

function unlockText() {
  if (S.bpmLimit >= BPM_MAX) return '';
  const left = UNLOCK.rounds - S.unlock;
  return 'Frei bis ' + S.bpmLimit + ' BPM. Für ' + (S.bpmLimit + BPM_STEP) + ': noch ' + left + (left === 1 ? ' Runde' : ' Runden')
    + ' mit mindestens ' + UNLOCK.pct + ' % ab ' + unlockNeed() + ' BPM.';
}

// Nach einer bewerteten Runde: zählt sie für die nächste Stufe? Gibt { counted, left, freed } oder null.
function countUnlock(t) {
  if (S.bpmLimit >= BPM_MAX || t.total < UNLOCK.notes || S.bpm < unlockNeed()) return null;
  if (score(t.ok, t.total, t.extra) < UNLOCK.pct) return null;
  S.unlock++;
  if (S.unlock < UNLOCK.rounds) return { left: UNLOCK.rounds - S.unlock };
  S.unlock = 0;
  S.bpmLimit = Math.min(BPM_MAX, S.bpmLimit + BPM_STEP);
  return { freed: S.bpmLimit };
}

// Zusammenfassung einer Runde: Treffer, dann getrennt Tendenz (wo du im Mittel liegst) und
// Streuung (wie stark du darum streust). Beides ist etwas anderes: Wer gleichmäßig 20 ms
// hinter dem Klick spielt, hat ein Gefühl, keinen Wackler. Kurz gehalten: Die Karte soll neben
// Takt und Knöpfen auf den Bildschirm passen.
function summaryText(t, withUnlock = true) {
  // Median statt Mittelwert: Ein einzelner weit daneben gegangener Schlag verschiebt ihn kaum.
  const devs = t.devs || [];
  const mid = devs.length ? median(devs) : t.n ? t.sum / t.n : null;
  let first = t.ok + ' von ' + t.total + ' genau';
  if (t.total - t.n) first += ' · ' + (t.total - t.n) + ' nicht gespielt';
  if (t.extra) first += ' · ' + t.extra + ' zu viel';
  let sub = first;
  if (mid === null) {
    if (t.extra) return sub + '\nAlle Schläge lagen außerhalb der Toleranz.';
    return sub + (t.mode === 'mic' ? '\nDas Mikrofon hat keinen Schlag erkannt.' : '\nNoch kein Schlag erkannt.');
  }
  sub += '\n' + (Math.abs(mid) < 3 ? 'Genau auf dem Klick' : tendText(mid).replace(/^./, (c) => c.toUpperCase()));
  if (devs.length >= 4) sub += ', Streuung ±' + Math.round(robustSd(devs)) + ' ms';
  // Tendenz je Lage im Schlag, wenn sie sich deutlich unterscheidet (z. B. Offbeats später)
  const groups = Object.keys(POS_NAME).filter((k) => t.byPos && t.byPos[k] && t.byPos[k].length >= 4);
  if (groups.length >= 2) {
    const meds = groups.map((k) => median(t.byPos[k]));
    if (Math.max(...meds) - Math.min(...meds) >= 8) {
      sub += '\n' + groups.map((k, i) => POS_SHORT[k] + ' ' + fmtMs(meds[i])).join(', ');
    }
  }
  if (devs.length >= 8 && Math.abs(mid) > 40) sub += '\nDauerhaft daneben? Dann in den Einstellungen neu messen.';
  if (withUnlock && t.unlock && t.unlock.freed) sub += '\nNeu frei: Tempo bis ' + t.unlock.freed + ' BPM.';
  else if (withUnlock && t.unlock) sub += '\nDiese Runde zählt: noch ' + t.unlock.left + (t.unlock.left === 1 ? ' Runde' : ' Runden') + ' bis ' + (S.bpmLimit + BPM_STEP) + ' BPM.';
  if (t.input) sub += '\n' + t.input;
  if (t.echo) sub += '\nDas Mikrofon hört den Klick der App mit (immer ' + Math.round(t.echo * 1000) + ' ms nach dem Klick). Er zählt dann als Schlag: Beim Klatschen Kopfhörer verwenden.';
  return sub.replace(/ ms\b/g, '\u00a0ms'); // Zahl und Einheit nicht trennen
}

// Worauf das Mikrofon hört: wählbar in den Einstellungen und beim Üben (bei „Bewerten: Mikrofon")
function renderKind() {
  $$('.mic-kind button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.kind === S.micKind));
    b.disabled = starting || !!cal || !!session;
  });
}

function renderEval() {
  const mode = S.evalMode;
  renderKind();
  $$('#eval-mode button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.eval === mode && (mode !== 'mic' || b.dataset.kind === S.micKind)));
    b.disabled = starting || (!!b.dataset.kind && (!!cal || !!session) && b.dataset.kind !== S.micKind);
  });
  const done = isDone();
  $('#eval-panel').hidden = mode === 'off' || (!session && !done && !starting && !ui.error);
  document.body.classList.toggle('done', done);
  renderDone(done);
  document.body.classList.toggle('tapping', !!session && session.mode === 'tap');
  document.body.classList.toggle('listening', !!session && session.mode === 'mic');
  document.body.classList.toggle('judging', !!session); // die Ansicht schaltet auf „nur was beim Spielen zählt"
  document.body.classList.toggle('covered', !!session && S.cover && !session.peek); // Takt verdeckt: aus dem Kopf spielen
  if (!session) {
    document.body.style.removeProperty('--shown');
    ui.coverShown = undefined;
  }

  let big = '–';
  let sub = 'Abspielen starten: ein Takt Einzählen,\ndann wird jeder Schlag sofort bewertet.';
  renderMeter();
  if (ui.error) {
    sub = ui.error;
  } else if (starting) {
    sub = mode === 'mic' ? 'Warte auf die Freigabe des Mikrofons …\n„Abbrechen" unten bricht ab.' : 'Startet …';
  } else if (session) {
    const t = session.totals;
    if (session.countIn > 0) {
      big = '';
      sub = '';
    } else if (t.total + t.extra > 0) {
      big = score(t.ok, t.total, t.extra) + ' %';
      sub = summaryText(t);
    } else {
      big = 'Los';
      sub = session.mode === 'mic' ? 'Spiel den Takt mit.' : 'Tippe den Takt mit.';
    }
    if (session.routeWarn) sub += '\nSeit dem Kalibrieren hat sich der Tonweg geändert (' + session.routeWarn + '). Stimmt die Bewertung nicht, in den Einstellungen neu messen.';
    if (session.mode === 'mic' && session.countIn === 0) {
      sub += '\nMikrofon hört zu · ' + session.heard + ' Anschläge erkannt' + (session.damped ? ' · ' + session.damped + '× Abdämpfen nicht gewertet' : '');
      if (session.quietHint) sub = QUIET_TEXT + '\n' + sub;
      if (session.early >= 3) sub += '\nSchon im Einzählen ' + session.early + ' Anschläge erkannt. Wenn du da noch nicht gespielt hast, hört das Mikrofon den Lautsprecher mit.';
    }
  } else if (ui.summary) {
    big = score(ui.summary.ok, ui.summary.total, ui.summary.extra) + ' %';
    sub = summaryText(ui.summary, false);
  }
  $('#result-big').textContent = big;
  $('#result-sub').textContent = sub;
  $('#result-big').parentElement.hidden = !!session && session.countIn > 0 && !ui.error;
  renderStreak();
  renderControls();
}

// Serie: genaue Treffer in Folge. Bei den Marken leuchtet sie kurz auf.
let streakShown = -1;
function renderStreak() {
  const box = $('#streak');
  box.hidden = !session;
  if (!session) { streakShown = -1; return; }
  const n = session.streak;
  if (n === streakShown) return;
  const grew = n > streakShown;
  streakShown = n;
  $('#streak-n').textContent = '×' + n;
  box.classList.toggle('hot', n >= game.STREAK_MARKS[0]);
  const next = game.STREAK_MARKS.find((m) => m > n);
  const best = Math.max(G.best, session.bestStreak);
  $('#streak-text').textContent = (next ? 'noch ' + (next - n) + ' bis ×' + next : 'stark!') + (best ? ' · beste ' + best : '');
  if (grew && game.STREAK_MARKS.includes(n)) {
    box.classList.remove('pop');
    void box.offsetWidth; // Animation neu starten
    box.classList.add('pop');
  }
}

const ICONS = {
  check: 'M5 12l5 5L20 7',
  target: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8',
  flame: 'M12 22c4 0 7-2.8 7-7 0-3.5-2.5-6-4-8-.4 2-1.6 3.4-3 4 0-3-1.5-6-4-9 .3 3.4-3 6-3 11 0 5 3 9 7 9z',
  speed: 'M12 3a9 9 0 1 0 9 9M12 12l5-5',
  star: 'M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 20.9l1.6-7L2 9.2l7.1-.6z',
};
function iconEl(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}
function badgeEl(b, on) {
  const box = el('div', 'badge' + (on ? ' on' : ''));
  const disc = el('span', 'badge-disc');
  disc.append(iconEl(b.icon));
  box.append(disc, el('span', 'badge-name', b.name));
  box.title = b.text;
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', b.name + ': ' + b.text + (on ? ' (erreicht)' : ' (noch offen)'));
  return box;
}

// Punkte, Stufe, neue Sterne und Abzeichen der eben gespielten Runde
function renderDoneGame(t) {
  const g = t.game;
  $('#done-game').hidden = !g;
  if (!g) return;
  const bonus = g.hitPoints - game.POINTS.hit * t.ok;
  $('#done-points').textContent = '+' + g.points;
  $('#done-points-text').textContent = [game.POINTS.hit * t.ok + ' Treffer', bonus > 0 ? bonus + ' Serie' : '', g.roundPoints ? g.roundPoints + ' Runde' : ''].filter(Boolean).join(', ')
    + (t.bestStreak ? ' · beste Serie ×' + t.bestStreak : '');
  const lv = game.levelOf(G.points);
  $('#done-level-fill').style.width = Math.round((100 * lv.have) / lv.need) + '%';
  $('#done-level-text').textContent = (g.levelUp ? 'Aufgestiegen! ' : '') + 'Stufe ' + lv.level + ': ' + lv.have + ' von ' + lv.need + '. Noch ' + (lv.need - lv.have) + ' bis Stufe ' + (lv.level + 1) + '.';
  const news = [];
  const stars = Object.values(g.newStars).reduce((a, b) => a + b, 0);
  if (stars) {
    const row = el('div', 'news-row');
    const disc = el('span', 'badge-disc');
    disc.append(iconEl('star'));
    row.append(disc, el('span', '', '+' + stars + (stars === 1 ? ' Stern' : ' Sterne') + ' für ' + Object.keys(g.newStars).join(', ')));
    news.push(row);
  }
  for (const id of g.newBadges) {
    const b = game.BADGES.find((x) => x.id === id);
    const row = el('div', 'news-row');
    const disc = el('span', 'badge-disc');
    disc.append(iconEl(b.icon));
    const text = el('span', '');
    text.append(el('small', '', 'Neues Abzeichen'), el('b', '', b.name + ': ' + b.text));
    row.append(disc, text);
    news.push(row);
  }
  // Fälligkeit: was der gezählte Versuch gebracht hat
  for (const r of t.learn || []) {
    if (r.result === 'none') continue;
    const row = el('div', 'news-row' + (r.result === 'down' ? ' soft' : ''));
    const disc = el('span', 'badge-disc');
    disc.append(iconEl(r.result === 'up' ? 'check' : 'speed'));
    const text = el('span', '');
    text.append(el('small', '', r.result === 'up' ? 'Sitzt, Fach ' + r.box + ' von ' + learn.BOX_MAX : 'Noch nicht sicher, Fach ' + r.box + ' von ' + learn.BOX_MAX),
      el('b', '', r.code + ': wieder fällig ' + days(r.next)));
    row.append(disc, text);
    news.push(row);
  }
  $('#done-news').replaceChildren(...news);
}

// Nach einer bewerteten Runde: Freischalten des Tempos und die nächsten Schritte.
function renderDone(done) {
  $('#done-panel').hidden = !done;
  if (!done) return;
  const t = ui.summary;
  renderDoneGame(t);
  const box = $('#done-unlock');
  const freed = t.unlock && t.unlock.freed;
  box.hidden = S.bpmLimit >= BPM_MAX && !freed;
  if (!box.hidden) {
    const got = freed ? UNLOCK.rounds : S.unlock;
    $('#done-unlock-title').textContent = freed ? 'Neu frei: Tempo bis ' + freed + ' BPM'
      : t.unlock ? 'Diese Runde zählt für ' + (S.bpmLimit + BPM_STEP) + ' BPM'
        : 'Nächste Stufe: ' + (S.bpmLimit + BPM_STEP) + ' BPM';
    $('#done-unlock-steps').replaceChildren(...Array.from({ length: UNLOCK.rounds }, (_, k) => el('i', k < got ? 'on' : '')));
    const left = UNLOCK.rounds - S.unlock;
    $('#done-unlock-text').textContent = freed ? UNLOCK.rounds + ' Runden mit mindestens ' + UNLOCK.pct + ' % geschafft.'
      : 'Noch ' + left + (left === 1 ? ' Runde' : ' Runden') + ' mit mindestens ' + UNLOCK.pct + ' %. Es zählen Runden ab ' + unlockNeed() + ' BPM.';
  }
  // Was als Nächstes passt, hängt vom Ergebnis ab: sicher → schneller, wackelig → langsamer,
  // gar nichts gehört → erst das Mikrofon prüfen.
  const pct = score(t.ok, t.total, t.extra);
  const micDead = t.mode === 'mic' && !t.n && !t.extra;
  const tb = $('#done-tempo');
  let to = null;
  if (!micDead && pct >= UNLOCK.pct && S.bpm < S.bpmLimit) to = Math.min(S.bpmLimit, S.bpm + 4);
  else if (!micDead && pct < 60 && S.bpm > BPM_MIN) to = Math.max(BPM_MIN, S.bpm - 4);
  tb.hidden = to === null;
  if (to !== null) {
    tb.dataset.bpm = String(to);
    tb.querySelector('b').textContent = to > S.bpm ? 'Schneller' : 'Langsamer';
    tb.querySelector('span').textContent = 'gleich weiter mit ' + to + ' BPM';
  }
  const weak = micDead || S.single ? null : weakestSlot();
  const wb = $('#done-weak');
  wb.hidden = !weak;
  if (weak) {
    wb.dataset.code = weak;
    wb.querySelector('b').textContent = weak + ' allein üben';
  }
  $('#done-mic').hidden = !micDead;
  const dueLeft = dueNow().length;
  const nb = $('#done-next');
  nb.hidden = micDead || !dueLeft;
  nb.querySelector('span').textContent = dueLeft === 1 ? 'noch eines heute' : 'noch ' + dueLeft + ' heute';
  const shown = [nb, tb, wb, $('#done-mic')].filter((n) => !n.hidden).length;
  $('.done-acts').hidden = !shown;
  $('.done-acts').classList.toggle('one', shown === 1);
}

// Das Teil im Takt, das in der ganzen Runde am häufigsten daneben ging; null, wenn alles saß.
function weakestSlot() {
  let best = null;
  let worst = 0.9;
  S.bar.forEach((c, i) => {
    const st = ui.agg[i];
    if (!isPiece(c) || !st || !st.total) return;
    const share = st.ok / (st.total + st.extra);
    if (share < worst) { worst = share; best = c; }
  });
  return best;
}

// Anzeige „Letzter Schlag": Punkt links der Mitte = zu früh, rechts = zu spät.
function renderMeter() {
  const share = S.tol / METER_MS;
  const zone = $('#meter-zone');
  zone.style.left = (50 - share * 50) + '%';
  zone.style.width = (share * 100) + '%';
  $('#meter-tol').textContent = 'genau = ±' + S.tol + ' ms';
  const last = session ? session.last : ui.last;
  const dot = $('#meter-dot');
  let text = '–';
  const counting = !!session && session.countIn > 0;
  $('#meter-text').classList.toggle('count', counting);
  $('.meter-head').textContent = counting ? 'Einzählen' : 'Letzter Schlag';
  if (counting) {
    dot.hidden = true;
    $('#meter-text').textContent = String(session.countIn);
    return;
  }
  const pending = session && session.pending;
  dot.classList.toggle('pending', !!pending);
  dot.hidden = !pending && (!last || !!last.extra || !!last.miss);
  if (pending) {
    // vorläufig, bis die genaue Zeit feststeht (Hörweise Bass)
    const ms = Math.round(pending.ms);
    dot.classList.remove('off');
    dot.style.left = (50 + Math.max(-1, Math.min(1, ms / METER_MS)) * 50) + '%';
    text = 'etwa ' + Math.abs(ms) + ' ms zu ' + (ms < 0 ? 'früh' : 'spät') + ' …';
  } else if (last && last.extra) {
    text = 'Schlag zu viel';
  } else if (last && last.miss) {
    text = 'nicht gehört';
  } else if (last) {
    const ms = shownMs(last.ms, last.ok);
    dot.classList.toggle('off', !last.ok);
    dot.style.left = (50 + Math.max(-1, Math.min(1, ms / METER_MS)) * 50) + '%';
    const where = Math.abs(ms) + ' ms zu ' + (ms < 0 ? 'früh' : 'spät');
    text = Math.abs(ms) < 5 ? 'genau auf dem Punkt' : (last.ok ? 'genau · ' + where : where);
  }
  $('#meter-text').textContent = text;
}

// ---------- Anzeige: Fortschritt und Einstellungen ----------

// Ein Abschnitt je Teil: was gezählt wurde, als Balken, und eine Zeile Einzelheiten.
function statPart(name, value, pct, cls, detail) {
  const part = el('div', 'stat-part');
  const head = el('div', 'part-head');
  head.append(el('span', 'part-name', name), el('span', pct === null ? 'part-val none' : 'part-val', value));
  part.append(head);
  if (pct !== null) {
    const meter = el('div', 'meter ' + cls);
    const fill = el('i');
    fill.style.width = pct + '%';
    meter.append(fill);
    part.append(meter);
  }
  if (detail) part.append(el('div', 'text', detail));
  return part;
}

const DAY = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const DATE = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'numeric' });

// ---------- Fortschritt ----------
// Oben die Teile als Tafel (Sechzehntel 4×4 nach erster und zweiter Hälfte geordnet, darunter die
// Triolen; oben links wäre die Pause, die nicht zählt), jede Kachel so voll, wie oft das Teil richtig war. Darunter das gewählte Teil genauer,
// die wackeligsten Teile mit einem Knopf zum Üben und die Durchgänge beim Erkennen.
const BOARD4 = [null, '0001', '0010', '0011', '0100', '0101', '0110', '0111', '1000', '1001', '1010', '1011', '1100', '1101', '1110', '1111'];
const BOARD3 = ['001', '010', '011', '100', '101', '110', '111'];
const PROG_MIN = { played: 8, heard: 3 }; // darunter ist der Anteil noch Zufall
const prog = { mode: null, sel: null, run: 0 };

// Anteil richtig für ein Teil, oder null, wenn es dazu nichts gibt
function progValue(code, mode) {
  if (mode === 'heard') {
    if (SAME_SOUND[code]) return null;
    const h = S.heard[code];
    return h && h.total ? { ok: h.ok, total: h.total, pct: Math.round((100 * h.ok) / h.total) } : null;
  }
  const st = S.stats[code];
  return st && st.total ? { ok: st.ok, total: st.total, pct: Math.round((100 * st.ok) / st.total) } : null;
}

function progTile(code, mode) {
  const v = progValue(code, mode);
  const b = el('button', 'tile ' + kind(code));
  b.type = 'button';
  b.dataset.code = code;
  b.setAttribute('aria-pressed', String(code === prog.sel));
  b.append(cells(code));
  let txt = '–';
  let say = 'noch nichts';
  if (mode === 'heard' && SAME_SOUND[code]) { txt = '= ' + SAME_SOUND[code]; say = 'klingt wie ' + SAME_SOUND[code]; }
  else if (v) {
    txt = v.pct + ' %';
    say = mode === 'heard' ? v.ok + ' von ' + v.total + ' Malen erkannt' : v.pct + ' % getroffen bei ' + v.total + ' Schlägen';
    b.style.setProperty('--fill', String(v.pct));
    if (v.total < PROG_MIN[mode]) b.classList.add('few');
  } else b.classList.add('empty');
  b.append(el('span', 'tile-val', txt));
  if (mode === 'played') {
    b.append(starsEl(G.stars[code] || 0));
    say += starSay(code);
    if (G.stars[code] === 3) b.classList.add('full');
  }
  b.setAttribute('aria-label', label(code) + ': ' + say);
  return b;
}

function progWeak(mode) {
  return ALL.map((c) => ({ c, v: progValue(c, mode) }))
    .filter((x) => x.v && x.v.total >= PROG_MIN[mode] && x.v.pct < 80)
    .sort((a, b) => a.v.pct - b.v.pct || b.v.total - a.v.total)
    .slice(0, 4)
    .map((x) => x.c);
}

function renderGame() {
  const lv = game.levelOf(G.points);
  $('#game-level').textContent = 'Stufe ' + lv.level;
  $('#game-best').textContent = G.best ? 'Beste Serie ×' + G.best : '';
  $('#game-fill').style.width = Math.round((100 * lv.have) / lv.need) + '%';
  $('#game-text').textContent = lv.have + ' von ' + lv.need + ' Punkten, noch ' + (lv.need - lv.have) + ' bis Stufe ' + (lv.level + 1) + '. ' + game.starTotal(G) + ' von ' + ALL.length * 3 + ' Sternen.';
  $('#badge-count').textContent = G.badges.length + ' von ' + game.BADGES.length;
  $('#badges').replaceChildren(...game.BADGES.map((b) => badgeEl(b, G.badges.includes(b.id))));
}

function renderStats() {
  renderGame();
  const has = (m) => ALL.some((c) => progValue(c, m));
  if (!prog.mode) prog.mode = has('played') || !has('heard') ? 'played' : 'heard';
  const mode = prog.mode;
  $$('#prog-mode button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.prog === mode)));

  let ok = 0;
  let total = 0;
  let seen = 0;
  const pool = mode === 'heard' ? QUIZ_ALL : ALL;
  for (const c of pool) {
    const v = progValue(c, mode);
    if (!v) continue;
    seen++;
    ok += v.ok;
    total += v.total;
  }
  $('#prog-sum').textContent = !total
    ? (mode === 'heard' ? 'Beim Erkennen ist noch nichts gezählt.' : 'Gespielt wird gezählt, wenn beim Üben „Bewerten" an ist.')
    : mode === 'heard'
      ? ok + ' von ' + total + ' Antworten richtig, ' + seen + ' von ' + pool.length + ' Teilen schon gefragt'
      : Math.round((100 * ok) / total) + ' % von ' + total + ' Schlägen getroffen, ' + seen + ' von ' + pool.length + ' Teilen gespielt';

  if (!prog.sel || !ALL.includes(prog.sel)) prog.sel = progWeak(mode)[0] || '1000';
  $('#board4').replaceChildren(...BOARD4.map((c) => (c ? progTile(c, mode) : el('span', 'tile-gap'))));
  $('#board3').replaceChildren(...BOARD3.map((c) => progTile(c, mode)));
  renderProgDetail();
  renderProgNext();
  renderRuns();
}

function progRow(name, value, pct, cls, text) {
  const row = statPart(name, value, pct, cls, '');
  if (text) row.append(text);
  return row;
}

// kleines Teil als Knopf: wählt es auf der Tafel
function pieceChip(code, extra) {
  const b = el('button', 'piece-chip');
  b.type = 'button';
  b.dataset.pick = code;
  b.append(cells(code), el('span', 'code', label(code)));
  if (extra) b.append(el('span', 'muted', extra));
  b.setAttribute('aria-label', label(code) + ' auf der Tafel zeigen');
  return b;
}

function renderProgDetail() {
  const code = prog.sel;
  const box = $('#prog-detail');
  const head = el('div', 'detail-head');
  const id = el('div', 'detail-id');
  id.append(cells(code), el('span', 'code', label(code)));
  head.append(id, el('span', 'muted', code.length === 3 ? 'Triole' : code === REST ? 'Pause' : 'Sechzehntel'));

  const st = S.stats[code];
  let played;
  if (st && st.total) {
    const pct = Math.round((100 * st.ok) / st.total);
    const more = [];
    if (st.n) more.push('im Schnitt ' + Math.round(st.sumAbs / st.n) + ' ms daneben');
    if (st.best) more.push('sauber bis ' + st.best + ' BPM');
    played = progRow('Spielen', pct + ' % von ' + st.total + ' Schlägen', pct, kind(code), more.length ? el('div', 'text', more.join(', ')) : null);
  } else played = progRow('Spielen', 'noch nicht bewertet', null);

  let heard;
  const h = S.heard[code];
  if (SAME_SOUND[code]) heard = progRow('Erkennen', 'wird nicht gefragt', null, '', el('div', 'text', 'Klingt genau wie ' + SAME_SOUND[code] + '.'));
  else if (h && h.total) {
    const mixed = S.mix.filter((m) => m.right === code && m.wrong);
    const blank = S.mix.filter((m) => m.right === code && !m.wrong).reduce((a, m) => a + m.n, 0);
    let text = null;
    if (mixed.length || blank) {
      text = el('div', 'mixed');
      if (mixed.length) {
        text.append(el('span', 'text', 'Gehalten für'));
        for (const m of mixed) text.append(pieceChip(m.wrong, m.n + '×'));
      }
      if (blank) text.append(el('span', 'text', blank + '× ohne Antwort'));
    }
    heard = progRow('Erkennen', h.ok + ' von ' + h.total + ' Malen', Math.round((100 * h.ok) / h.total), 'heard', text);
  } else heard = progRow('Erkennen', 'noch nicht gefragt', null);

  const acts = el('div', 'detail-acts');
  const go = el('button', 'btn', 'Im Takt üben');
  go.type = 'button';
  go.dataset.progPlay = code;
  acts.append(go);
  const worst = S.mix.filter((m) => m.right === code && m.wrong).sort((a, b) => b.n - a.n)[0];
  if (worst) {
    const cmp = el('button', 'btn', 'Mit ' + label(worst.wrong) + ' vergleichen');
    cmp.type = 'button';
    cmp.dataset.progCompare = worst.wrong;
    acts.append(cmp);
  }
  // Fälligkeit je Modus
  const dueText = (mode, name) => {
    const e = L[mode][code];
    if (mode === 'heard' && SAME_SOUND[code]) return null;
    if (!e || (!e.last && !e.tried)) return name + ': noch kein gezählter Versuch, fällig heute.';
    const ago = e.last ? learn.dayOf(Date.now()) - learn.dayOf(e.last) : null;
    return name + ': Fach ' + e.box + ' von ' + learn.BOX_MAX
      + (ago === null ? '' : ', zuletzt gelungen ' + (ago === 0 ? 'heute' : ago === 1 ? 'gestern' : 'vor ' + ago + ' Tagen'))
      + ', wieder fällig ' + days(learn.nextFor(L, mode, code, Date.now())) + '.';
  };
  const due = el('div', 'due-lines');
  for (const line of [dueText('played', 'Üben'), dueText('heard', 'Erkennen')]) if (line) due.append(el('div', 'text', line));
  box.replaceChildren(head, played, heard, due, acts);
}

function renderProgNext() {
  const mode = prog.mode;
  const weak = progWeak(mode);
  const box = $('#prog-next');
  const h = el('h2', null, mode === 'heard' ? 'Am wackeligsten beim Erkennen' : 'Am wackeligsten beim Spielen');
  if (!weak.length) {
    const any = ALL.some((c) => { const v = progValue(c, mode); return v && v.total >= PROG_MIN[mode]; });
    box.replaceChildren(h, el('p', 'hint', any ? 'Alle oft genug gezählten Teile sind zu 80 % oder mehr richtig.' : 'Noch zu wenig gezählt. Ab ' + PROG_MIN[mode] + (mode === 'heard' ? ' Antworten' : ' Schlägen') + ' je Teil stehen hier die schwächsten.'));
    return;
  }
  const list = el('div', 'chip-row');
  for (const c of weak) list.append(pieceChip(c, progValue(c, mode).pct + ' %'));
  const can = mode === 'heard' ? weak.length >= 2 : true;
  const b = el('button', 'btn primary', mode === 'heard' ? 'Diese beim Erkennen üben' : weak.length > 1 ? 'Diese in den Takt legen' : 'Im Takt üben');
  b.type = 'button';
  b.id = 'prog-go';
  b.disabled = !can;
  box.replaceChildren(h, list, b);
  if (!can) box.append(el('p', 'hint', 'Zum Erkennen braucht es mindestens zwei Teile.'));
}

function renderRuns() {
  const box = $('#runs');
  const parts = [];
  const r = S.run;
  if (r && r.pos > 0) {
    const row = el('div', 'run-now');
    row.append(el('span', null, 'Angefangen: ' + r.pos + ' von ' + r.order.length + ' gehört, ' + r.ok + ' richtig'));
    const b = el('button', 'btn', 'Weiter');
    b.type = 'button';
    b.id = 'run-go';
    row.append(b);
    parts.push(row);
  }
  if (!S.runs.length) {
    parts.push(el('p', 'hint', 'Noch kein Durchgang. Unter „Erkennen" mit „Alle einmal" kommt jedes Teil genau einmal dran, in zufälliger Reihenfolge.'));
    box.replaceChildren(...parts);
    return;
  }
  const shown = S.runs.slice(0, 10).reverse(); // älteste links
  if (prog.run >= S.runs.length) prog.run = 0;
  const chart = el('div', 'runchart');
  chart.setAttribute('role', 'group');
  chart.setAttribute('aria-label', 'Richtige je Durchgang, der neueste rechts');
  shown.forEach((d) => {
    const k = S.runs.indexOf(d);
    const col = el('button', 'runcol');
    col.type = 'button';
    col.dataset.run = String(k);
    col.setAttribute('aria-pressed', String(k === prog.run));
    col.setAttribute('aria-label', (d.end ? DAY.format(new Date(d.end)) : 'Durchgang') + ': ' + d.ok + ' von ' + d.total + ' richtig');
    const track = el('span', 'runtrack');
    const fill = el('i');
    fill.style.height = Math.round((100 * d.ok) / d.total) + '%';
    track.append(fill);
    col.append(el('span', 'runval', String(d.ok)), track, el('span', 'rundate', d.end ? DATE.format(new Date(d.end)) : ''));
    chart.append(col);
  });
  parts.push(chart);
  const d = S.runs[prog.run];
  const info = el('div', 'run-info');
  info.append(el('p', 'run-title', (d.end ? DAY.format(new Date(d.end)) : 'Durchgang') + ': ' + d.ok + ' von ' + d.total + ' richtig'));
  if (d.wrong.length) {
    const row = el('div', 'chip-row');
    for (const c of d.wrong) row.append(pieceChip(c));
    info.append(el('p', 'hint', 'Falsch waren:'), row);
  } else info.append(el('p', 'hint', 'Alles richtig.'));
  parts.push(info);
  box.replaceChildren(...parts);
}

// Das Worklet gehört zu einer anderen Fassung (Seite blieb über ein Update offen): alles anhalten
// und deutlich melden, statt mit gemischten Programmteilen falsch zu bewerten.
let staleVersion = null;
function staleWorklet(version) {
  staleVersion = version;
  cancelStart();
  stopLoop(true);
  abortCal();
  showStale();
}
function showStale() {
  if (window.rpShow) window.rpShow('Alte und neue Dateien sind gemischt (Erkennung ' + staleVersion + ', Programm ' + VERSION + '). Bitte „Neu laden“ drücken.');
}

// Wie laut der Spieler anschlägt, lernt die App aus jeder Runde mit genug Tönen und gibt es der
// Erkennung beim nächsten Start mit. Neue Runden zählen zur Hälfte (geometrisches Mittel): Eine
// besonders laute oder leise Runde verschiebt den Wert, ohne ihn zu bestimmen.
function learnLoudness(round) {
  if (round.mode !== 'mic' || S.micKind !== 'bass') return;
  const v = learnedLoudness(round.levels);
  if (v === null || !(v > 0)) return;
  S.micRise = S.micRise > 0 ? Math.sqrt(S.micRise * v) : v;
}

// Was der Browser am Mikrofon eingestellt hat. Die App bittet darum, alle Klangverbesserer
// auszuschalten; ob der Browser dem folgt, steht hier. Rauschminderung etwa hält einen
// gleichmäßig klingenden Basston leicht für Rauschen und nimmt ihn weg.
function micSettingsLine(m) {
  const onOff = (v) => (v === true ? 'an' : v === false ? 'aus' : 'unbekannt');
  return 'Mikrofon laut Browser: Echo-Unterdrückung ' + onOff(m.echoCancellation) + ' · Rauschminderung ' + onOff(m.noiseSuppression) + ' · Pegelautomatik ' + onOff(m.autoGainControl) + (m.sampleRate ? ' · ' + m.sampleRate + ' Hz' : '') + (m.channelCount ? ' · ' + m.channelCount + (m.channelCount === 1 ? ' Kanal' : ' Kanäle') : '');
}

// Kann der Browser nichts speichern, steht nach jedem Neuladen wieder der alte Stand da. Das sagt
// die App einmal deutlich, statt es zu verschweigen.
const storeState = storageState();
let saveFailed = '';
function storeWarn(why) {
  saveFailed = why || 'unbekannt';
  $('#store-warn').hidden = false;
}
onSaveFail((err) => storeWarn((err && (err.name || err.message)) || 'unbekannt'));
if (storeState !== 'ok') storeWarn(storeState);

function diagText() {
  const ms = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 1000) + ' ms' : 'unbekannt');
  const calText = (mode) => MODE_NAME[mode] + ' ' + calLabel(mode);
  const lines = ['Rhythmus-Puzzle ' + VERSION, 'Browser: ' + navigator.userAgent];
  const a = audio.info();
  lines.push(a
    ? 'Audio: ' + a.sampleRate + ' Hz · Puffer ' + a.hint + ' · baseLatency ' + ms(a.baseLatency) + ' · outputLatency ' + ms(a.outputLatency) + ' · Ausgabe-Rückstand ' + ms(a.positionBehind) + ' · Uhr-Raster ' + ms(a.raster) + ' · Uhr nach Aussetzer neu: ' + a.resets + '× · Tipp-Zeit vom ' + a.stampSource + ' · Klänge ' + (a.prerendered ? 'vorberechnet' : 'direkt')
    : 'Audio: noch nicht gestartet');
  if (a && a.stats) lines.push('Aussetzer laut Browser: ' + a.stats.events + '× (' + ms(a.stats.underrun) + ') in ' + Math.round(a.stats.total || 0) + ' s · Latenz Ø ' + ms(a.stats.avg) + ', min ' + ms(a.stats.min) + ', max ' + ms(a.stats.max));
  else if (a) lines.push('Aussetzer laut Browser: nicht verfügbar');
  lines.push('Speicher: ' + storeState + (saveFailed ? ' · Speichern fehlgeschlagen (' + saveFailed + ')' : '') + ' · Tempo ' + S.bpm + ', frei bis ' + S.bpmLimit);
  lines.push('Versatz: ' + calText('tap') + ' · ' + calText('mic') + ' · Toleranz ±' + S.tol + ' ms');
  const d = ui.diag;
  if (!d) {
    lines.push('Noch keine bewertete Runde in dieser Sitzung.');
  } else {
    lines.push('Letzte Runde: ' + MODE_NAME[d.mode] + ' · ' + d.bpm + ' BPM · ' + d.bar + ' · Stützklick ' + CLICK_NAME[d.clickMode] + ' · Vorspielen ' + (d.tone ? 'an' : 'aus'));
    if (d.dropouts) lines.push('Aussetzer in dieser Runde laut Browser: ' + d.dropouts.events + '× (' + ms(d.dropouts.underrun) + ')');
    lines.push('Ergebnis: ' + d.totals.ok + ' Treffer / ' + d.totals.total + ' Soll · ' + (d.totals.total - d.totals.n) + ' verpasst · ' + d.totals.extra + ' zu viel · Ø ' + fmtMs(d.totals.n ? d.totals.sum / d.totals.n : null) + ' · Median ' + fmtMs(d.totals.devs && d.totals.devs.length ? median(d.totals.devs) : null));
    if (d.mode === 'mic') {
      lines.push('Mikrofon hört auf ' + (KIND_NAME[d.kind] || '?') + ' · Eingang laut Browser ' + ms(d.micLatency) + ' · Anschläge im Einzählen: ' + d.early);
      if (d.kind === 'bass') lines.push('Erkennung: Empfindlichkeit ' + d.sens + ' · lautester Anschlag Pegel ' + d.loudest.toFixed(4) + ' · gelernter Pegel ' + (d.micRise ? d.micRise.toFixed(4) : 'unbekannt') + ' · als Abdämpfen nicht gewertet: ' + d.damped);
      if (d.kind === 'bass') lines.push('Sperre gegen App-Töne: ' + (d.leak ? 'Rest ' + d.leak.v.toFixed(3) + ' aus ' + d.leak.n + ' Tönen im Einzählen' + (d.leak.n < 2 ? ' (zu wenige, alter Wert bleibt)' : '') : 'nichts gelernt'));
      if (d.micSettings) lines.push(micSettingsLine(d.micSettings));
    }
    lines.push('Verlauf (T = Takt, S = Schlag):');
    lines.push(...d.log);
  }
  const k = ui.calDiag;
  if (k) {
    lines.push('', k.head);
    if (k.settings) lines.push(k.settings);
    lines.push(ui.calDiag.note || 'Zeiten gegen den Ton der App, noch ohne Versatz:');
    lines.push(...k.lines);
  }
  return lines.join('\n');
}

// Merkmale des Tonwegs (siehe routeChanged in calib.js). mic: die laufende Mikrofon-Verbindung.
// mode: 'tap' nimmt dazu, woher die Zeit der Tipps kommt (Zeitstempel des Browsers oder Programm).
function currentRoute(mic, mode) {
  const a = audio.info();
  if (!a) return null;
  const ms = (v) => (typeof v === 'number' && v > 0 ? Math.round(v * 1000) : undefined);
  const route = { rate: a.sampleRate, base: ms(a.baseLatency), out: ms(a.outputLatency), hint: audio.LATENCY_HINT };
  if (mode === 'tap' && a.stampOk !== null) route.stamp = a.stampOk ? 'b' : 'p'; // erst nach ein paar Tipps bekannt
  const id = mic && mic.settings ? mic.settings.deviceId || mic.settings.groupId : '';
  if (id) route.mic = String(id).slice(0, 40);
  return route;
}

// Wie der Versatz einer Eingabe zustande kam, für die Zeile in den Einstellungen und die Diagnose.
// Ist der Versatz gemessen (ohne Spielgefühl)? Ältere Fassungen kalibrierten durch Mitspielen.
function measured(mode) {
  return S.cal[mode] !== null && (mode === 'mic' ? S.micAuto : S.tapAuto);
}

function calLabel(mode) {
  if (S.cal[mode] === null) return 'nicht kalibriert';
  const notes = [];
  if (mode === 'mic' && S.micAuto) notes.push('ohne Spielen gemessen');
  if (mode === 'tap' && S.tapAuto) notes.push('mit dem Mikrofon gemessen');
  if (S.calHand[mode]) notes.push('davon ' + fmtMs(S.calHand[mode]) + (measured(mode) ? ' persönlicher Nullpunkt' : ' von Hand'));
  if (!measured(mode)) notes.push('mitgespielt, mit Spielgefühl; neu messen');
  const r = S.calRoute[mode];
  if (r && r.hint !== undefined && r.hint !== audio.LATENCY_HINT) notes.push('gemessen mit Puffer ' + hintName(r.hint) + ', jetzt ' + hintName(audio.LATENCY_HINT) + ': neu messen');
  const unc = S.calUnc[mode] ? ' ±' + S.calUnc[mode] + ' ms' : '';
  return fmtMs(S.cal[mode]) + unc + ' Versatz' + (notes.length ? ' (' + notes.join(', ') + ')' : '');
}

function renderSettings() {
  $('#cal-back').hidden = !ui.calReturn || !!cal || needsCal();
  for (const mode of ['tap', 'mic']) {
    $('#cal-' + mode + '-text').textContent = MODE_NAME[mode] + ': ' + calLabel(mode);
  }
  const short = (mode) => MODE_NAME[mode] + ' ' + (S.cal[mode] === null ? 'nicht gemessen' : fmtMs(S.cal[mode]));
  $('#opts-cal-text').textContent = short('tap') + ', ' + short('mic') + (S.micKind ? ' (' + KIND_NAME[S.micKind] + ')' : '') + '. Nach einem Wechsel von Gerät oder Lautsprecher neu messen.';
  $$('[data-nudge]').forEach((b) => {
    const m = b.dataset.nudge;
    b.disabled = starting || !!cal || S.cal[m] === null || (b.dataset.step === '0' && !S.calHand[m]);
  });
  $$('[data-cal]').forEach((b) => {
    const mine = (cal && cal.mode === b.dataset.cal) || startingFor === 'cal:' + b.dataset.cal;
    b.textContent = mine ? 'Abbrechen' : 'Messen';
    b.disabled = !mine && (starting || !!cal);
  });
  renderKind();
  $('#mic-kind-hint').textContent = KIND_HINT[S.micKind || 'none'];
  $('#settings-back').textContent = '‹ Zurück zu ' + VIEW_NAME[ui.prev];
  $('#tol').value = String(S.tol);
  $('#sens').value = S.sens;
  $('#version').textContent = 'Rhythmus-Puzzle ' + VERSION;
  if (!cal) $('#diag').textContent = diagText();

  const status = $('#cal-status');
  status.hidden = !cal && !ui.calResult && !starting;
  let big = '–';
  let sub = '';
  if (starting) {
    sub = 'Startet …';
  } else if (cal && cal.phase === 'taps') {
    big = Math.min(cal.taps.length, KNOCK_N) + '/' + KNOCK_N;
    sub = 'Jetzt ' + KNOCK_N + '-mal kräftig auf das Feld tippen, ruhig und mit Pausen (etwa zweimal pro Sekunde). Das Mikrofon hört das Klopfen; sonst still sein.\n' + cal.knocks.length + '× Klopfen gehört';
  } else if (cal) {
    big = cal.beat + '/' + LOOP_N;
    sub = 'Nicht spielen und still sein. Die App hört ihre eigenen Messtöne über den Lautsprecher.' + (cal.mode === 'knock' ? '\nDanach tippst du.' : '');
  } else if (ui.calResult) {
    big = ui.calResult.big;
    sub = ui.calResult.sub;
  }
  $('#cal-big').textContent = big;
  $('#cal-sub').textContent = sub;
  // Beim Tippen-Messen von Anfang an zu sehen, damit klar ist, wo gleich getippt wird; blass, solange
  // die Messtöne laufen.
  const pad = $('#cal-pad');
  pad.hidden = !(cal && cal.mode === 'knock');
  pad.classList.toggle('waiting', !!cal && cal.phase !== 'taps');
  pad.textContent = cal && cal.phase !== 'taps' ? 'Erst die Messtöne abwarten …' : 'Hier tippen oder Leertaste drücken';
}

function switchView(view) {
  if (view === ui.view) return;
  cancelStart(); // ein noch laufender Start gilt nicht mehr
  stopLoop(true);
  abortCal();
  stopQuiz();
  if (view === 'einstellungen') ui.prev = ui.view; // dorthin führt „Zurück"
  if (view !== 'ueben') restoreCompare();
  ui.view = view;
  ui.done = false;
  document.body.classList.remove('done');
  document.body.dataset.view = view;
  $$('dialog[open]').forEach((d) => d.close());
  $$('.view').forEach((v) => { v.hidden = v.id !== 'view-' + view; });
  $$('.tabs button').forEach((b) => {
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (view === 'fortschritt') renderStats();
  if (view === 'einstellungen') renderSettings();
  if (view === 'ueben') { renderBars(); renderEval(); renderControls(); }
  if (view === 'erkennen') {
    if (!quiz.target) newQuiz();
    renderQuiz();
  }
  renderTop();
  window.scrollTo(0, 0);
}

// ---------- Abspielen und Bewerten (Üben) ----------

function barPositions(bar) {
  const pos = [];
  bar.forEach((code, i) => { for (const f of onsets(code)) pos.push(i + f); });
  return pos;
}

function newBar(bpm) {
  return { end: null, bpm, codes: [], slots: Array.from({ length: BEATS }, () => ({ ok: 0, total: 0, n: 0, sum: 0, extra: 0 })) };
}

function playClick(mode, t, i, beatDur) {
  if (mode === 'beat') {
    audio.click(t, i === 0);
  } else if (mode === 'sub') {
    // Snare auf der 1, Hi-Hat auf jeder Unterteilung, betont auf der Zählzeit
    if (i === 0) audio.snare(t);
    const n = gridOf(S.bar, i);
    for (let k = 0; k < n; k++) audio.hat(t + (k * beatDur) / n, k === 0);
  }
}

function pump() {
  const ctx = audio.getCtx();
  audio.sync(); // die Uhr auch dann nachführen, wenn gerade kein Bild gezeichnet wird
  // Nach einem Hänger nichts nachholen: Ausgelassene Schläge bleiben stumm und ungewertet,
  // der Takt läuft im Raster weiter. Sonst kämen alle verpassten Töne auf einmal.
  if (loop.nextT < ctx.currentTime) {
    const beatDur = 60 / S.bpm;
    const skip = Math.ceil((ctx.currentTime + 0.05 - loop.nextT) / beatDur);
    loop.nextT += skip * beatDur;
    loop.beat += skip;
  }
  while (loop.nextT < ctx.currentTime + AHEAD) {
    const b = loop.beat; // negative Zahlen: Einzählen
    const i = ((b % BEATS) + BEATS) % BEATS;
    const beatDur = 60 / S.bpm;
    const t = loop.nextT;
    const countIn = b < 0;
    // Einzählen und Bewerten brauchen immer einen Bezug: notfalls der Viertel-Klick.
    let clickMode = S.clickMode;
    if (clickMode === 'off' && (countIn || (session && !S.tone))) clickMode = 'beat';
    playClick(clickMode, t, i, beatDur);
    // Schon einen Schlag vor dem ersten gewerteten Schlag annehmen, damit ein früher Einsatz zählt.
    if (session && b === 0) {
      session.t0 = t; // Beginn des ersten gewerteten Takts (für das Verdecken)
      // Bis kurz vor dem ersten gewerteten Schlag spielt nur die App: Die Erkennung lernt, wie viel
      // ihrer Töne im Mikrofon ankommt. Der Klang dieses Schlags kommt um den Versatz später an.
      if (session.mic && S.micKind === 'bass') session.mic.learnUntil(t + session.cal - 0.04);
    }
    if (session && session.judge.from === Infinity && b >= -1) session.judge.from = (b === -1 ? t + beatDur : t) - MAX_WINDOW;
    if (!countIn) {
      const code = S.bar[i];
      if (S.tone || ui.compare) for (const f of onsets(code)) audio.tone(t + f * beatDur);
      if (session) {
        const k = Math.floor(b / BEATS);
        if (!session.bars.has(k)) session.bars.set(k, newBar(S.bpm));
        const bar = session.bars.get(k);
        bar.codes[i] = code;
        bar.end = t + (BEATS - i) * beatDur; // Taktende, mit jedem Schlag genauer
        const pos = barPositions(S.bar);
        const wins = targetWindows(pos, BEATS, beatDur);
        pos.forEach((p, j) => {
          if (Math.floor(p) !== i) return;
          const tt = t + (p - i) * beatDur;
          session.judge.addTarget({ t: tt, before: wins[j].before, after: wins[j].after, slot: i, code, bar: k, frac: p - i });
          if (session.mic && S.micKind === 'bass') session.mic.expect(tt + session.cal); // so sieht das Mikrofon den Ton
          session.recent.push(tt);
          if (session.recent.length > 32) session.recent.shift();
        });
      }
    }
    loop.queue.push({ t, i, b });
    loop.history.push({ t, i, b, beatDur });
    if (loop.history.length > 48) loop.history.shift();
    loop.nextT += beatDur;
    loop.beat++;
  }
}

async function startLoop() {
  if (loop.timer || cal) return;
  if (staleVersion) { showStale(); return; }
  if (starting) { cancelStart(); return; } // zweiter Tipp während des Starts: abbrechen
  ui.error = null;
  ui.summary = null;
  ui.barNo = 0;
  scopeInk = null;
  ui.slots = [];
  ui.last = null;
  let mode = ui.compare ? 'off' : S.evalMode; // Vergleich aus „Erkennen": nur anhören
  if (mode === 'mic' && !S.micKind) {
    ui.error = 'Bitte unter „Bewerten" wählen: Bass oder Klatschen.';
    mode = 'off';
  } else if (mode !== 'off' && S.cal[mode] === null) {
    // Der Takt läuft trotzdem, nur ohne Bewertung.
    ui.error = 'Ohne Kalibrierung wird nicht bewertet.\nEinstellungen › Kalibrierung › ' + MODE_NAME[mode] + '.';
    mode = 'off';
  }
  const token = beginStart('loop');
  let ctx;
  let fresh = null;
  renderControls();
  renderEval();
  try {
    audio.getCtx(); // noch im Klick-Ereignis anstoßen
    audio.setHigh(mode === 'mic' && S.micKind === 'bass');
    if (mode !== 'off') {
      const calSec = S.cal[mode] / 1000;
      fresh = {
        mode,
        cal: calSec,
        // So lange nach dem Hören kann ein gespielter Schlag noch eintreffen.
        lag: Math.max(calSec, 0) + (mode === 'mic' && S.micKind === 'bass' ? SETTLE_BASS : SETTLE),
        judge: new LiveJudge(S.tol / 1000),
        totals: { ok: 0, total: 0, n: 0, sum: 0, extra: 0, devs: [], byPos: {} },
        bars: new Map(),
        slots: [], // je Schlag das Ergebnis vom letzten Durchgang
        agg: [], // je Schlag über die ganze Runde
        streak: 0, // genaue Treffer in Folge
        bestStreak: 0,
        points: 0, // Punkte aus Treffern samt Serienbonus
        last: null, // der zuletzt gespielte Schlag, für die Sofort-Anzeige
        dirty: false,
        needSave: false,
        closed: -Infinity, // bis zu diesem Schlag ist alles gewertet
        recent: [],
        log: [],
        countIn: BEATS,
        heard: 0,
        early: 0, // Anschläge schon im Einzählen: Zeichen, dass das Mikrofon die App hört
        damped: 0, // Abdämpf-Geräusche, die erkannt und nicht gewertet wurden
        loudestRise: 0, // Anstieg des lautesten Anschlags (Maß der Erkennung)
        quietRun: 0, // so viele Töne nahe dem Soll hintereinander als zu leise verworfen
        quietHint: false,
        levels: [], // Pegel aller Anschläge, falls die App die Lautstärke des Spielers noch lernen muss
        notes: [], // was die Erkennung gehört, aber nicht gewertet hat (für die Diagnose)
        raw: [], // Zeiten aller Anschläge, um einen mitgehörten Klick der App zu erkennen
        stats0: audio.playbackStats(), // Aussetzer laut Browser zu Beginn der Runde
        echo: null, // so lange nach dem Klick hört das Mikrofon den Klick der App (s)
        leak: null, // Hörweise Bass: beim Einzählen gelernter Rest der App-Töne { v, n }
        mic: null,
        scope: { lv: [], marks: [] }, // Eingangsanzeige beim Mikrofon: Pegel und erkannte Anschläge
        clips: 0, // so oft (je ~11 ms) war das Mikrofon voll ausgesteuert
        loudest: 0, // höchster Pegel der Runde
      };
    }
    if (mode === 'mic') {
      fresh.mic = await startMic(audio.getCtx(), {
        sens: S.sens,
        kind: S.micKind,
        reference: S.micRise,
        leak: S.micKind === 'bass' ? S.micLeak : 0,
        onLeak: (v, n) => {
          if (session !== fresh) return;
          fresh.leak = { v, n };
          // Gespeichert wird am Ende der Runde. Nur aus genug Tönen; sonst verblasst ein alter Wert,
          // damit ein einmal falsch gelernter (im Einzählen gespielt) nicht ewig sperrt.
          if (n >= 3) S.micLeak = v;
          else S.micLeak *= 0.5;
        },
        onOnset: (t, info) => {
          if (session !== fresh) return;
          fresh.pending = null;
          if (!(t - fresh.cal >= fresh.judge.from)) fresh.early++;
          const r = played(fresh, t - fresh.cal);
          scopeMark(fresh, t - fresh.cal, !r ? 'weak' : r.extra ? 'extra' : r.ok ? 'ok' : 'off');
          fresh.heard++;
          fresh.raw.push(t);
          if (fresh.raw.length > 300) fresh.raw.shift();
          if (info && info.level > fresh.loudestRise) fresh.loudestRise = info.level;
          fresh.quietRun = 0;
          if (info && info.level) {
            fresh.levels.push(info.level);
            if (fresh.levels.length > DEV_KEEP) fresh.levels.shift();
          }
        },
        onPending: (t) => {
          // Hörweise Bass: Die genaue Zeit kommt erst gut eine Zehntelsekunde nach dem Anschlag.
          // Bis dahin zeigt die Anzeige ungefähr, wo er lag.
          if (session !== fresh) return;
          const dev = fresh.judge.near(t - fresh.cal);
          fresh.pending = dev === null ? null : { ms: dev * 1000 };
          renderMeter();
        },
        onInfo: (info) => {
          if (session !== fresh) return;
          const at = (info.damped !== undefined ? info.damped : info.weak) - fresh.cal;
          if (!(at >= fresh.judge.from)) return;
          fresh.pending = null; // war doch kein Ton
          fresh.dirty = true; // „etwa … ms" nicht stehen lassen
          if (info.why === 'leise' && info.near && ++fresh.quietRun >= QUIET_RUN && !fresh.quietHint) {
            fresh.quietHint = true;
            renderEval();
          }
          if (info.damped !== undefined) fresh.damped++;
          scopeMark(fresh, at, 'weak');
          fresh.notes.push({ ...info, at });
          if (fresh.notes.length > 200) fresh.notes.shift();
        },
        onLevel: (v, t) => {
          if (session !== fresh) return;
          if (v >= CLIP_LEVEL) fresh.clips++;
          if (v > fresh.loudest) fresh.loudest = v;
          const lv = fresh.scope.lv;
          lv.push({ t: t - fresh.cal, v });
          if (lv.length > 1500) lv.splice(0, 300); // gut zwei Takte bei 40 BPM reichen
        },
        onStale: staleWorklet,
        onDead: (why) => {
          if (session !== fresh) return;
          micDied(why);
        },
      });
      fresh.mic.tempo(S.bpm);
    }
    ctx = await audio.ready();
  } catch (err) {
    if (fresh && fresh.mic) fresh.mic.stop();
    if (!endStart(token)) return;
    ui.error = startError(err);
    renderControls();
    renderEval();
    return;
  }
  if (!endStart(token)) {
    if (fresh && fresh.mic) fresh.mic.stop();
    return;
  }
  // Hat sich seit dem Kalibrieren der Tonweg geändert (Kopfhörer, Bluetooth, anderes Mikrofon),
  // stimmt der Versatz vermutlich nicht mehr. Bewertet wird trotzdem, aber mit Hinweis.
  if (fresh) fresh.routeWarn = routeChanged(S.calRoute[mode], currentRoute(fresh.mic, mode));
  session = fresh;
  if (fresh && fresh.mode === 'mic' && ui.recArm) {
    ui.recArm = false;
    startRecording();
  }
  loop.nextT = ctx.currentTime + 0.15;
  loop.beat = session ? -BEATS : 0;
  loop.queue = [];
  loop.history = [];
  try {
    pump();
  } catch (err) {
    // Nicht mit einem halb gestarteten Takt hängen bleiben.
    if (session && session.mic) session.mic.stop();
    session = null;
    audio.stopAll();
    ui.error = startError(err);
    renderEval();
    throw err;
  }
  loop.timer = setInterval(pump, 25);
  renderBars();
  renderControls();
  renderEval();
  if (session) {
    // Die Ansicht einer bewerteten Runde passt auf einen Bildschirm; nach oben, damit sie auch ganz zu sehen ist.
    window.scrollTo(0, 0);
    // Fokus auf die Tippfläche: Dann zählt am Rechner auch die Leertaste als Schlag.
    if (session.mode === 'tap') $('#pad').focus({ preventScroll: true });
  }
  ensureTick();
}

// Mikrofon oder Tonausgabe sind weg (Android, Anruf, andere App): Runde beenden und sagen, warum,
// statt still Fehlschläge zu zählen.
function micDied(why) {
  stopLoop(true);
  ui.done = false;
  ui.error = why + ' Die Runde ist beendet. Bitte noch einmal starten.';
  renderControls();
  renderEval();
}

// aborted: abgebrochen (Bereich gewechselt, Bildschirm aus, Fehler): zählt nicht fürs Freischalten
function stopLoop(aborted = false) {
  if (!loop.timer) return;
  clearInterval(loop.timer);
  loop.timer = null;
  audio.stopAll();
  setLive('#bar', -1);
  if (session) {
    evalAdvance(); // alles werten, was schon gespielt ist; Kommendes verfällt
    ui.slots = session.slots;
    ui.last = session.last;
    if (session.mic) session.mic.stop();
    learnLoudness(session);
    const t = session.totals;
    ui.agg = session.agg;
    ui.summary = t.total + t.extra > 0 ? { ...t, mode: session.mode, unlock: aborted ? null : countUnlock(t), input: inputNote(session), bpm: S.bpm, bars: ui.barNo } : null;
    ui.done = !!ui.summary;
    if (ui.summary) {
      // Spielstand: je Teil zusammenzählen (ein Teil kann auf mehreren Schlägen liegen)
      const perPiece = {};
      S.bar.forEach((c, i) => {
        const a = session.agg[i];
        if (!isPiece(c) || !a) return;
        const pp = perPiece[c] || (perPiece[c] = { ok: 0, total: 0, extra: 0 });
        pp.ok += a.ok; pp.total += a.total; pp.extra += a.extra;
      });
      ui.summary.bestStreak = session.bestStreak;
      if (!aborted) {
        ui.summary.learn = learn.settleRound(L, perPiece, Date.now());
        learn.save(L);
      }
      ui.summary.game = game.settle(G, { perPiece, ok: t.ok, total: t.total, extra: t.extra, points: session.points, bestStreak: session.bestStreak, bpm: S.bpm, bpmLimit: S.bpmLimit, aborted }, ALL);
      game.save(G);
    }
    ui.diag = { mode: session.mode, bpm: S.bpm, bar: S.bar.join(' '), clickMode: S.clickMode, tone: S.tone, totals: { ...t }, log: session.log.slice(), micLatency: session.mic ? session.mic.inputLatency : null, kind: S.micKind, early: session.early, damped: session.damped, loudest: session.loudestRise, sens: S.sens, micRise: S.micRise, leak: session.leak, micSettings: session.mic ? session.mic.settings : null, dropouts: dropoutsSince(session.stats0) };
    session = null;
    save(S);
    renderBars();
  }
  renderControls();
  renderEval();
}

// Takt verdecken: Er blendet in den ersten zwei gewerteten Takten langsam aus (1 sichtbar, 0 weg).
const COVER_BARS = 2;
function coverShown() {
  if (!session || !S.cover || session.peek) return 1;
  if (session.t0 === undefined) return 1; // Einzählen
  const f = (heardNow() - session.t0) / (COVER_BARS * BEATS * (60 / S.bpm));
  return Math.min(1, Math.max(0, 1 - f));
}

function paintLoop() {
  const now = heardNow();
  const shown = Math.round(coverShown() * 50) / 50;
  if (shown !== ui.coverShown) {
    ui.coverShown = shown;
    document.body.style.setProperty('--shown', String(shown));
  }
  while (loop.queue.length > 1 && loop.queue[1].t <= now) loop.queue.shift();
  const q = loop.queue[0];
  const on = q && q.t <= now;
  setLive('#bar', on && q.b >= 0 ? q.i : -1);
  const barNo = on && q.b >= 0 ? Math.floor(q.b / BEATS) + 1 : 0;
  if (session && barNo > ui.barNo) {
    ui.barNo = barNo;
    renderTop();
  }
  if (session) {
    const countIn = !on ? BEATS : (q.b < 0 ? -q.b : 0);
    if (countIn !== session.countIn) {
      session.countIn = countIn;
      renderEval();
    }
  }
}

function logEvent(s, text) {
  s.log.push(text);
  if (s.log.length > 80) s.log.shift();
}

// Ergebnis eines Schlags im laufenden Durchgang. Beginnt ein neuer Takt, fängt es neu an.
const DEV_KEEP = 400; // so viele Abweichungen hebt eine Runde je Liste auf

// Ergebnis eines Schlags über die ganze Runde (für „am häufigsten daneben")
function aggOf(s, i) {
  return s.agg[i] || (s.agg[i] = { total: 0, ok: 0, extra: 0 });
}

function slotState(s, k, i) {
  let st = s.slots[i];
  if (!st || st.bar !== k) {
    st = { bar: k, total: 0, ok: 0, n: 0, sum: 0, extra: 0 };
    s.slots[i] = st;
  }
  return st;
}

// Für die Diagnose: Hat das Mikrofon nahe einem verpassten Soll-Schlag etwas gehört, das nicht gewertet wurde?
function missReason(s, t) {
  if (s.mode !== 'mic' || S.micKind !== 'bass') return '';
  let best = null;
  for (const n of s.notes) {
    if (Math.abs(n.at - t) > 0.12) continue;
    if (!best || (n.flux || 99) > (best.flux || 99)) best = n;
  }
  if (!best) return ' · nichts gehört';
  const where = fmtMs((best.at - t) * 1000);
  if (best.damped !== undefined) return ' · als Abdämpfen verworfen (' + where + ', Rest ' + Math.round(best.kept * 100) + ' %)';
  const why = { leise: 'zu leise', schwach: 'zu wenig Neues', unruhig: 'geht im Klang davor unter', kurz: 'kurzer Schlag ohne Ton, etwa der Fuß', echo: 'kurz nach dem vorigen Ton und viel schwächer, als Nachklang verworfen' }[best.why] || best.why;
  return ' · gehört, nicht gewertet (' + where + ', ' + why + ', Stärke ' + best.flux.toFixed(1) + ', Pegel ' + best.level.toFixed(4) + ' bei Schwelle ' + best.gate.toFixed(4) + ')';
}

// Ein Schlag ist eingetroffen (Zeit schon um den Versatz bereinigt): merken und sofort anzeigen.
// Aussetzer seit einem früheren Stand von audio.playbackStats(); null, wenn der Browser nicht zählt
function dropoutsSince(s0) {
  const s1 = audio.playbackStats();
  if (!s0 || !s1) return null;
  return { events: s1.events - s0.events, underrun: (s1.underrun || 0) - (s0.underrun || 0) };
}

function played(s, t) {
  if (!(t >= s.judge.from)) return null; // Einzählen
  s.judge.addTap(t);
  const p = s.judge.peek(t);
  s.last = p ? { ms: p.dev * 1000, ok: p.ok } : { extra: true };
  s.dirty = true;
  return s.last;
}

// ---------- Eingangsanzeige (Mikrofon) ----------
// Ein Takt von links nach rechts, wie auf einem Notenblatt: Soll-Schläge als blaue Streifen
// (so breit wie die Toleranz), darunter der Pegel des Mikrofons, darüber die erkannten Anschläge.
// Rechts vom Strich bleibt blass der vorige Durchgang stehen. Alle Zeiten sind schon um den
// gemessenen Versatz verschoben, ein Schlag genau auf dem Soll steht also mitten im Streifen.

function scopeMark(s, at, kind) {
  s.scope.marks.push({ at, kind });
  if (s.scope.marks.length > 120) s.scope.marks.shift();
}

let scopeInk = null;
function scopeColors() {
  if (!scopeInk) {
    const cs = getComputedStyle($('#scope')); // dunkle Farben während der Runde, siehe app.css
    const v = (n) => cs.getPropertyValue(n).trim();
    scopeInk = { ink: v('--ink'), line: v('--line'), muted: v('--muted'), ring: v('--ring'), blue: v('--blue'), band: v('--blue-soft'), orange: v('--orange') };
  }
  return scopeInk;
}

const SCOPE_DB = 54; // so viele dB unter Vollaussteuerung ist der Pegel null

function drawScope() {
  const s = session;
  const cv = $('#scope');
  if (!s || s.mode !== 'mic' || !s.scope.lv.length) return;
  const w = cv.clientWidth;
  const h = cv.clientHeight;
  if (!w || !h) return;
  const dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
  }
  const now = s.scope.lv[s.scope.lv.length - 1].t;
  let bar = null;
  for (let k = loop.history.length - 1; k >= 0; k--) {
    const e = loop.history[k];
    if (e.i === 0 && e.t <= now) { bar = e; break; }
  }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  if (!bar) return;
  const c = scopeColors();
  const dur = BEATS * bar.beatDur;
  const start = bar.t;
  const L = 10;
  const W = w - 2 * L;
  const xf = (f) => L + f * W; // f: Anteil am Takt
  const top = 22; // darüber die Punkte der Anschläge
  const base = h - 18; // darunter die Zählzeiten
  const sweep = (now - start) / dur;

  // Zählzeiten
  if (!s.scopeFont) s.scopeFont = '600 11px ' + getComputedStyle(document.body).fontFamily;
  g.font = s.scopeFont;
  g.textBaseline = 'alphabetic';
  for (let i = 0; i < BEATS; i++) {
    const x = Math.round(xf(i / BEATS)) + 0.5;
    g.fillStyle = c.line;
    g.fillRect(x - 0.5, top - 4, 1, base - top + 4);
    g.fillStyle = c.muted;
    g.fillText(String(i + 1), x + 4, h - 5);
  }
  // Soll-Schläge (nicht beim Einzählen; mit dem verdeckten Takt blenden auch sie aus)
  const shown = coverShown();
  if (bar.b >= 0 && shown > 0) {
    g.globalAlpha = shown;
    const half = Math.max(2, (S.tol / 1000 / dur) * W);
    for (const p of barPositions(S.bar)) {
      const x = xf(p / BEATS);
      g.fillStyle = c.band;
      g.fillRect(x - half, top - 4, 2 * half, base - top + 4);
      g.fillStyle = c.blue;
      g.fillRect(x - 1, top - 4, 2, base - top + 4);
    }
    g.globalAlpha = 1;
  }
  // Pegel: dieser Takt kräftig bis zum Strich, der vorige blass dahinter
  const step = Math.max(1.5, (0.0107 / dur) * W);
  const level = (v) => Math.min(1, Math.max(0, (20 * Math.log10(v + 1e-9) + SCOPE_DB) / SCOPE_DB)) * (base - top);
  g.lineWidth = step;
  for (const [from, alpha, off] of [[start - dur + (now - start), 0.22, start - dur], [start, 0.8, start]]) {
    g.beginPath();
    for (const e of s.scope.lv) {
      if (e.t < from || e.t > (off === start ? now : start)) continue;
      const hh = level(e.v);
      if (hh < 0.5) continue;
      const x = xf((e.t - off) / dur);
      g.moveTo(x, base);
      g.lineTo(x, base - hh);
    }
    g.globalAlpha = alpha;
    g.strokeStyle = c.ink;
    g.stroke();
  }
  g.globalAlpha = 1;
  // Strich: bis hierher hat das Mikrofon gehört
  g.fillStyle = c.ink;
  g.fillRect(xf(sweep) - 1, top - 8, 2, base - top + 8);
  // Erkannte Anschläge
  for (const m of s.scope.marks) {
    let f;
    let alpha;
    if (m.at >= start && m.at <= now + 0.3) { f = (m.at - start) / dur; alpha = 1; }
    else if (m.at >= start - dur + (now - start) && m.at < start) { f = (m.at - start + dur) / dur; alpha = 0.3; }
    else continue;
    const x = xf(Math.min(1, f));
    const col = m.kind === 'ok' ? c.blue : m.kind === 'weak' ? c.ring : c.orange;
    g.globalAlpha = alpha * 0.6;
    g.fillStyle = col;
    g.fillRect(x - 0.75, top, 1.5, base - top);
    g.globalAlpha = alpha;
    g.beginPath();
    g.arc(x, 11, 5.5, 0, 2 * Math.PI);
    if (m.kind === 'ok' || m.kind === 'off') {
      g.fill();
    } else {
      g.lineWidth = 2;
      g.strokeStyle = col;
      g.stroke();
    }
  }
  g.globalAlpha = 1;
}

function applyEvent(e) {
  const s = session;
  const t = s.totals;
  if (e.type === 'extra') {
    t.extra++;
    s.streak = 0;
    // Ein Schlag knapp vor einer Zählzeit gehört zu ihr, nicht zum Schlag davor.
    const h = loop.history.find((x) => e.t >= x.t - x.beatDur / 8 && e.t < x.t + (x.beatDur * 7) / 8);
    const bar = h && h.b >= 0 ? s.bars.get(Math.floor(h.b / BEATS)) : null;
    if (bar) bar.slots[h.i].extra++;
    if (h && h.b >= 0) {
      slotState(s, Math.floor(h.b / BEATS), h.i).extra++;
      aggOf(s, h.i).extra++;
    }
    let near = null;
    for (const tt of s.recent) if (near === null || Math.abs(e.t - tt) < Math.abs(near)) near = e.t - tt;
    const where = h && h.b >= 0 ? 'T' + (Math.floor(h.b / BEATS) + 1) + ' S' + (h.i + 1) : 'vor dem Takt';
    logEvent(s, where + ' zu viel' + (near === null ? '' : ' (' + fmtMs(near * 1000) + ' zum nächsten Soll)'));
    return;
  }
  const tg = e.target;
  const bar = s.bars.get(tg.bar);
  const slot = bar ? bar.slots[tg.slot] : null;
  const shown = slotState(s, tg.bar, tg.slot);
  const st = S.stats[tg.code] || (S.stats[tg.code] = { total: 0, ok: 0, n: 0, sumAbs: 0, best: 0 });
  const where = 'T' + (tg.bar + 1) + ' S' + (tg.slot + 1) + ' ' + tg.code + ' ';
  t.total++;
  st.total++;
  shown.total++;
  aggOf(s, tg.slot).total++;
  if (slot) slot.total++;
  if (e.type === 'hit') {
    const ms = e.dev * 1000;
    t.n++;
    t.sum += ms;
    t.devs.push(ms);
    if (t.devs.length > DEV_KEEP) t.devs.shift(); // lange Runden: die letzten reichen für Median und Streuung
    const pk = posKey(tg.frac);
    const byPos = t.byPos[pk] || (t.byPos[pk] = []);
    byPos.push(ms);
    if (byPos.length > DEV_KEEP) byPos.shift();
    st.n++;
    st.sumAbs += Math.abs(ms);
    shown.n++;
    shown.sum += ms;
    if (slot) { slot.n++; slot.sum += ms; }
    if (e.ok) {
      t.ok++;
      st.ok++;
      shown.ok++;
      aggOf(s, tg.slot).ok++;
      if (slot) slot.ok++;
      s.streak++;
      if (s.streak > s.bestStreak) s.bestStreak = s.streak;
      s.points += game.hitPoints(s.streak);
    } else s.streak = 0;
    logEvent(s, where + fmtMs(ms) + (e.ok ? ' Treffer' : ' daneben'));
  } else {
    s.streak = 0;
    logEvent(s, where + 'verpasst' + missReason(s, tg.t));
    // Sonst stünde hier ewig der letzte erkannte Ton, und es sähe aus, als hinge die Anzeige.
    s.last = { miss: true };
    s.dirty = true;
  }
}

// Wertet alles aus, was sich nicht mehr ändern kann. Liefert true, wenn sich etwas an der Anzeige ändert.
function evalAdvance() {
  const s = session;
  // Schläge stehen um den Versatz bereinigt im Zeitmaß der geplanten Töne. Ein Schlag,
  // der zu einem Ton gehört, trifft erst um den Versatz später ein: so lange warten.
  const now = audio.now() - s.lag;
  const events = s.judge.advance(now);
  for (const e of events) applyEvent(e);
  let done = events.length > 0;
  // Kam zu einem Schlag in diesem Durchgang nichts (Pause ohne Schlag), verschwindet sein altes Ergebnis.
  for (const h of loop.history) {
    if (h.b <= s.closed) continue;
    if (now < h.t + h.beatDur + MAX_WINDOW + 0.03) break;
    s.closed = h.b;
    const shown = h.b >= 0 ? s.slots[h.i] : null;
    if (shown && shown.bar !== Math.floor(h.b / BEATS)) {
      s.slots[h.i] = null;
      done = true;
    }
  }
  for (const [k, bar] of s.bars) {
    if (bar.end === null || now < bar.end + MAX_WINDOW + 0.03) continue;
    bar.slots.forEach((slot, i) => {
      const st = S.stats[bar.codes[i]];
      if (st && slot.total && slot.ok === slot.total && !slot.extra) st.best = Math.max(st.best || 0, bar.bpm);
    });
    s.bars.delete(k);
    s.needSave = true; // nur je Takt speichern, nicht bei jedem Schlag
    done = true;
  }
  return done;
}

function tap(e) {
  if (!session || session.mode !== 'tap') return;
  // Ohne Vorspielen klingt der eigene Tipp im Ton des Vorspielens (kommt um die Ausgabe-Verzögerung später)
  if (!S.tone) audio.tone(audio.now());
  played(session, audio.at(e.timeStamp) - session.cal);
  renderMeter(); // sofort, nicht erst beim nächsten Bild
  session.dirty = false;
  const pad = $('#pad');
  pad.classList.add('hit');
  setTimeout(() => pad.classList.remove('hit'), 80);
}

// ---------- Erkennen: Teile hören und benennen ----------

const quiz = {
  target: null, // die gesuchten Teile
  answer: [], // was schon angetippt wurde
  checked: false,
  plays: 0, // wie oft die Aufgabe schon vorgespielt wurde
  playing: null, // { t0, beatDur } während des Vorspielens
  editing: false, // die eigene Auswahl wird gerade geändert
  score: { ok: 0, total: 0 }, // seit dem Öffnen der App
  shown: '', // zuletzt angezeigter Stand des Vorspielens
  error: null,
};

// Die Triole 100 klingt genau wie das Sechzehntel-Teil 1000: ein Schlag auf der Eins, sonst nichts.
// Beim Erkennen gilt deshalb beides als richtig, und gefragt wird nur nach 1000.
const SAME_SOUND = { '100': '1000' };
const soundOf = (c) => SAME_SOUND[c] || c;
const heardRight = (target, answer) => !!answer && soundOf(answer) === soundOf(target);
const QUIZ_ALL = ALL.filter((c) => !SAME_SOUND[c]); // 21 unterscheidbare Teile

function quizPool() {
  if (S.quiz.pool !== 'auswahl') return QUIZ_ALL;
  const p = ALL.filter((c) => S.quiz.pick.includes(c));
  return p.filter((c) => !SAME_SOUND[c] || !p.includes(SAME_SOUND[c]));
}

// „Alle einmal": alle Teile in zufälliger Reihenfolge, jedes genau einmal. Der Durchgang bleibt
// gespeichert, auch wenn man zwischendurch etwas anderes macht oder die App schließt.
function shuffled(a) {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

function runChunk() {
  // Durchgang aus 0.35 mit 22 Teilen: das gleich klingende Teil fällt weg, wenn es noch nicht dran war
  const r = S.run;
  if (r) {
    const k = r.order.findIndex((c) => SAME_SOUND[c]);
    if (k >= r.pos) r.order.splice(k, 1);
  }
  if (!S.run || S.run.pos >= S.run.order.length) {
    S.run = { order: shuffled(QUIZ_ALL), pos: 0, ok: 0, start: Date.now(), wrong: [] };
    quiz.runDone = null;
    save(S);
  }
  return S.run.order.slice(S.run.pos, S.run.pos + S.quiz.len);
}

// Nach dem Auflösen: Stand des Durchgangs weiterzählen, am Ende in den Fortschritt eintragen.
function runAnswered() {
  const r = S.run;
  if (!r || S.quiz.pool !== 'durchgang') return;
  const n = quiz.target.length;
  if (r.order.slice(r.pos, r.pos + n).join() !== quiz.target.join()) return;
  quiz.target.forEach((c, i) => {
    if (heardRight(c, quiz.answer[i])) r.ok++;
    else r.wrong.push(c);
  });
  r.pos += n;
  if (r.pos < r.order.length) return;
  const done = { start: r.start, end: Date.now(), ok: r.ok, total: r.order.length, wrong: r.wrong };
  S.runs.unshift(done);
  if (S.runs.length > RUNS_MAX) S.runs.length = RUNS_MAX;
  S.run = null;
  quiz.runDone = done;
}

function runScore() {
  if (quiz.runDone) return 'Durchgang fertig';
  if (!S.run) return '';
  return S.run.pos + ' von ' + S.run.order.length + ' · ' + S.run.ok + ' richtig';
}

// So klingt eine Aufgabe als ganzer Takt.
function quizBar(target) {
  if (target.length === 1) return singleBar(target[0]);
  if (target.length === 2) return [target[0], target[1], target[0], target[1]];
  return target;
}

function newQuiz() {
  stopQuiz();
  const p = quizPool();
  quiz.checked = false;
  quiz.plays = 0;
  quiz.error = null;
  if (S.quiz.pool === 'durchgang') {
    if (quiz.runDone) quiz.runDone = null; // „Neuer Durchgang" gedrückt
    quiz.target = runChunk();
    quiz.answer = Array(quiz.target.length).fill(null);
    return;
  }
  quiz.answer = Array(S.quiz.len).fill(null);
  if (p.length < 2) {
    quiz.target = null;
    return;
  }
  // Gewichteter Zufall: fällige und zuletzt falsch erkannte Teile öfter, nie dasselbe zweimal hintereinander
  const now = Date.now();
  let last = quiz.target ? quiz.target[quiz.target.length - 1] : null;
  quiz.target = Array.from({ length: S.quiz.len }, () => (last = learn.pick(L, 'heard', p, now, last)));
}

function quizStatus() {
  if (quiz.error) return quiz.error;
  if (!quiz.target) return 'Für eine Aufgabe braucht es mindestens zwei Teile in der Auswahl.';
  if (quiz.checked) {
    // bleibt auch stehen, wenn die Lösung noch einmal vorgespielt wird
    const right = quiz.target.every((c, i) => heardRight(c, quiz.answer[i]));
    const text = right ? 'Richtig!' : 'Nicht ganz. Richtig ist: ' + quiz.target.join(' ');
    const d = quiz.runDone;
    return d ? text + (right ? ' ' : '. ') + 'Durchgang fertig: ' + d.ok + ' von ' + d.total + ' richtig.' : text;
  }
  if (quiz.playing) {
    const pos = (heardNow() - quiz.playing.t0) / quiz.playing.beatDur;
    return pos < BEATS ? 'Einzählen · ' + (BEATS - Math.max(0, Math.floor(pos))) : 'Hör zu …';
  }
  if (starting) return 'Startet …';
  if (!quiz.plays) return 'Oben anhören, dann unten antippen.';
  const what = quiz.target.length === 1 ? 'Welches Teil war das?' : 'Welche Teile waren das, der Reihe nach?';
  return what + ' Unten antippen.';
}

// Nur das, was sich während des Vorspielens ändert. Die Teile zum Antippen bleiben dabei stehen.
function renderQuizStatus() {
  const playing = !!quiz.playing;
  let lamp = -1;
  if (playing) {
    const pos = (heardNow() - quiz.playing.t0) / quiz.playing.beatDur;
    if (pos >= BEATS && pos < 2 * BEATS) lamp = Math.floor(pos) - BEATS;
  }
  $$('#quiz-lamps i').forEach((n, k) => n.classList.toggle('on', k === lamp));
  $('#quiz-status').textContent = quizStatus();
  // Noten erst nach dem Auflösen, sonst stünde die Lösung da
  showNotes($('#quiz-notes'), S.notes && quiz.checked && quiz.target ? quizBar(quiz.target) : null); // so, wie es vorgespielt wurde
  $$('.notes-toggle').forEach((b) => b.setAttribute('aria-checked', String(S.notes)));
  $('#quiz-play').classList.toggle('playing', playing);
  $('#quiz-play').setAttribute('aria-label', playing ? 'Stopp' : quiz.plays ? 'Noch einmal anhören' : 'Anhören');
  $('#quiz-play').disabled = !quiz.target;
  const next = $('#quiz-next');
  next.textContent = !quiz.plays && !quiz.checked ? (playing ? 'Hört …' : 'Anhören') : !quiz.checked ? 'Auflösen' : quiz.runDone ? 'Neuer Durchgang' : 'Weiter';
  next.disabled = !quiz.target || starting || (!quiz.plays && playing);
}

function renderQuiz() {
  $$('[data-bpm-val]').forEach((n) => { n.textContent = String(S.bpm); });
  $$('#quiz-pool button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pool === S.quiz.pool)));
  $$('#quiz-len button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.len) === S.quiz.len)));
  const p = quizPool();
  $('#quiz-pick-card').hidden = S.quiz.pool !== 'auswahl';
  $('#quiz-pick-edit').textContent = quiz.editing ? 'Fertig' : 'Ändern';
  const picked = ALL.filter((c) => S.quiz.pick.includes(c)).length;
  const twin = p.length < picked ? ' 100 klingt wie 1000 und kommt deshalb nicht eigens dran.' : '';
  $('#quiz-pick-hint').textContent = quiz.editing
    ? 'Teile unten antippen, um sie aus- oder abzuwählen. ' + picked + ' von ' + ALL.length + ' gewählt.' + twin
    : picked + ' von ' + ALL.length + ' Teilen gewählt. Nur sie kommen dran.' + twin + (p.length < 2 ? ' Bitte mindestens zwei wählen.' : '');
  $('#quiz-pick-quick').hidden = !quiz.editing;
  $('#quiz-card').hidden = quiz.editing;
  $('#quiz-listen').hidden = quiz.editing;
  $('#quiz-next').hidden = quiz.editing;
  $('#quiz-score').textContent = S.quiz.pool === 'durchgang' ? ''
    : quiz.score.total ? quiz.score.ok + ' von ' + quiz.score.total + ' richtig' : '';
  const run = S.quiz.pool === 'durchgang' && !quiz.editing;
  $('#run-bar').hidden = !run;
  if (run) {
    const total = S.run ? S.run.order.length : QUIZ_ALL.length;
    const pos = quiz.runDone ? total : S.run ? S.run.pos : 0;
    $('#run-text').textContent = quiz.runDone ? 'fertig' : pos + ' von ' + total + (S.run ? ', davon ' + S.run.ok + ' richtig' : '');
    $('#run-fill').style.width = Math.round(100 * pos / total) + '%';
  }
  const lenText = S.quiz.len === 1 ? '1 Teil' : S.quiz.len + ' Teile';
  const dueHeard = dueNow('heard').length;
  $('#quiz-caption').textContent = 'Anhören, so oft du willst. ' + S.bpm + ' BPM, ' + lenText + '. '
    + (dueHeard ? 'Fällig: ' + dueHeard + (dueHeard === 1 ? ' Teil.' : ' Teile.') : 'Heute ist nichts mehr fällig.');

  const slots = $('#quiz-slots');
  slots.dataset.len = String(quiz.answer.length);
  slots.replaceChildren(...quiz.answer.map((a, i) => {
    const b = el('button', 'slot');
    b.type = 'button';
    b.dataset.qslot = String(i);
    if (quiz.checked && quiz.target) {
      const right = heardRight(quiz.target[i], a);
      b.classList.add(right ? 'clean' : 'off');
      b.append(cells(quiz.target[i]), el('span', 'code', quiz.target[i]), el('span', 'dev', right ? 'richtig' : a ? 'du: ' + a : 'offen'));
      b.setAttribute('aria-label', 'Teil ' + (i + 1) + ': ' + quiz.target[i] + (right ? ', richtig' : ', falsch'));
    } else if (a) {
      b.append(cells(a), el('span', 'code', a));
      b.setAttribute('aria-label', 'Teil ' + (i + 1) + ': ' + a + '. Antippen zum Löschen.');
    } else {
      b.append(el('span', 'qmark', '?'));
      b.setAttribute('aria-label', 'Teil ' + (i + 1) + ': noch offen');
    }
    return b;
  }));

  const tiles = quiz.editing ? ALL : p;
  keepFocus('#quiz-tray', 'code', () => $('#quiz-tray').replaceChildren(...tiles.map((c) => {
    const b = pieceButton(c);
    if (quiz.editing) b.setAttribute('aria-pressed', String(S.quiz.pick.includes(c)));
    else b.disabled = !quiz.target || quiz.checked || !quiz.plays;
    return b;
  })));
  // Nach einer falschen Antwort: gleich im Wechsel mit der richtigen Lösung üben
  const fix = $('#quiz-fix');
  const pairs = [];
  if (quiz.checked && quiz.target) {
    quiz.target.forEach((c, i) => {
      const a = quiz.answer[i];
      if (!heardRight(c, a) && !pairs.some((m) => m.right === c && m.wrong === a)) pairs.push({ right: c, wrong: a });
    });
  }
  fix.hidden = !pairs.length;
  fix.replaceChildren(...pairs.map((m) => {
    const b = el('button', 'btn', mixLabel(m));
    b.type = 'button';
    b.dataset.right = m.right;
    b.dataset.wrong = m.wrong || '';
    return b;
  }));
  renderMix();
  renderQuizStatus();
}

function stopQuiz() {
  cancelStart(); // ein Start, der noch auf den Ton wartet, gilt nicht mehr
  if (!quiz.playing) return;
  quiz.playing = null;
  audio.stopAll();
  renderQuizStatus();
}

// Spielt die Aufgabe einmal vor: ein Takt Einzählen, dann der Takt mit Viertel-Klick.
// Alles wird in einem Zug auf der Audio-Uhr geplant.
async function playQuiz() {
  if (quiz.playing) { stopQuiz(); return; }
  if (starting) { cancelStart(); return; }
  if (!quiz.target || loop.timer || cal) return;
  const token = beginStart('quiz');
  let ctx;
  quiz.error = null;
  renderQuizStatus();
  try {
    audio.getCtx();
    audio.setHigh(false);
    ctx = await audio.ready();
  } catch (err) {
    if (!endStart(token)) return;
    quiz.error = startError(err);
    renderQuizStatus();
    return;
  }
  if (!endStart(token)) return;
  const beatDur = 60 / S.bpm;
  const t0 = ctx.currentTime + 0.15;
  const bar = quizBar(quiz.target);
  // Eigene Klänge beim Erkennen: Klick als leises Rauschen, Rhythmus als tieferer Ton (audio.js)
  for (let b = 0; b < BEATS; b++) audio.quizClick(t0 + b * beatDur, b === 0);
  bar.forEach((code, i) => {
    const t = t0 + (BEATS + i) * beatDur;
    audio.quizClick(t, i === 0);
    for (const f of onsets(code)) audio.quizTone(t + f * beatDur);
  });
  audio.quizClick(t0 + 2 * BEATS * beatDur, true); // die nächste Eins schließt den Takt ab
  quiz.playing = { t0, beatDur };
  quiz.plays++;
  quiz.shown = '';
  renderQuiz();
  ensureTick();
}

function quizTick() {
  const pos = (heardNow() - quiz.playing.t0) / quiz.playing.beatDur;
  if (pos >= 2 * BEATS + 0.6) {
    quiz.playing = null;
    renderQuizStatus();
    return;
  }
  const mark = String(Math.floor(pos));
  if (mark !== quiz.shown) {
    quiz.shown = mark;
    renderQuizStatus();
  }
}

function checkQuiz() {
  if (!quiz.target || quiz.checked) return;
  stopQuiz(); // wer schon während des Vorspielens antwortet, braucht den Rest nicht mehr
  quiz.checked = true;
  quiz.score.total++;
  if (quiz.target.every((c, i) => heardRight(c, quiz.answer[i]))) {
    quiz.score.ok++;
    G.points += game.POINTS.heard * quiz.target.length;
    game.save(G);
  }
  quiz.target.forEach((c, i) => {
    const h = S.heard[c] || (S.heard[c] = { total: 0, ok: 0 });
    h.total++;
    if (heardRight(c, quiz.answer[i])) h.ok++;
    else noteMix(c, quiz.answer[i]);
    learn.attempt(L, 'heard', c, heardRight(c, quiz.answer[i]), Date.now());
  });
  learn.save(L);
  runAnswered();
  save(S);
  renderQuiz();
}

// Merkt sich eine Verwechslung; die neueste steht vorn.
function noteMix(right, wrong) {
  const at = S.mix.findIndex((m) => m.right === right && m.wrong === wrong);
  const entry = at >= 0 ? S.mix.splice(at, 1)[0] : { right, wrong, n: 0 };
  entry.n++;
  S.mix.unshift(entry);
  if (S.mix.length > MIX_MAX) S.mix.length = MIX_MAX;
}

function mixLabel(m) {
  return m.wrong ? 'Im Wechsel üben: ' + m.right + ' ↔ ' + m.wrong : 'Üben: ' + m.right;
}

function mixItem(caption, code) {
  const item = el('span', 'mix-item', caption);
  if (code) item.append(cells(code), el('span', 'code', code));
  return item;
}

function renderMix() {
  $('#mix-card').hidden = quiz.editing || !S.mix.length;
  $('#mix-title').textContent = 'Falsch erkannt (' + S.mix.length + ')';
  $('#mix-list').replaceChildren(...S.mix.map((m, i) => {
    const row = el('div', 'mix-row');
    const pair = el('div', 'mix-pair');
    pair.append(mixItem('richtig', m.right), m.wrong ? mixItem('du', m.wrong) : mixItem('nicht erkannt'));
    const go = el('button', 'btn', 'Üben');
    go.type = 'button';
    go.dataset.mix = String(i);
    go.setAttribute('aria-label', mixLabel(m));
    const del = el('button', 'link', '×');
    del.type = 'button';
    del.dataset.mixDel = String(i);
    del.setAttribute('aria-label', 'Eintrag ' + m.right + (m.wrong ? ' und ' + m.wrong : '') + ' löschen');
    row.append(pair, el('span', 'muted', m.n + '×'), go, del);
    return row;
  }));
}

// Ein Teil allein zum Üben in den Takt legen (mit der gewählten Bewertung, nicht nur zum Anhören).
// „Los" drückt man selbst.
function practicePiece(code) {
  stopQuiz();
  restoreCompare();
  enterSingle(code);
  ui.active = 0;
  ui.slots = [];
  ui.last = null;
  ui.summary = null;
  ui.error = null;
  save(S);
  switchView('ueben');
  renderPractice();
  barChanged();
}

// Wechselt zum Üben: richtige Lösung, Pause, falsche Antwort, Pause. Läuft sofort los.
function practiceMix(m) {
  stopQuiz();
  const back = ui.compare ? ui.compare.back : { bar: S.bar.slice(), single: S.single };
  ui.compare = { right: m.right, wrong: m.wrong, back };
  if (m.wrong) {
    S.single = false;
    S.bar = [m.right, REST, m.wrong, REST];
  } else {
    S.single = true;
    S.bar = singleBar(m.right);
  }
  ui.active = 0;
  ui.slots = [];
  ui.last = null;
  ui.summary = null;
  ui.error = null;
  save(S);
  switchView('ueben');
  renderPractice();
  renderTray();
  startLoop();
}

function quizChanged() {
  save(S);
  newQuiz();
  renderQuiz();
}

// ---------- Kalibrierung (Einstellungen) ----------

// Zwei Messungen, beide über Lautsprecher und Mikrofon, ohne Spielen:
//   'loop'  Mikrofon: Messtöne, die das Mikrofon selbst hört (loopback.js)
//   'knock' Tippen: erst dieselben Messtöne, dann 16 Tipps, deren Klopfen das Mikrofon hört.
//           Beides mit einem einzigen Start des Mikrofons: Auf manchen Geräten springt seine
//           Verzögerung von Start zu Start um einige zehn Millisekunden.
async function startCal(mode) {
  if (cal) return;
  if (staleVersion) { showStale(); return; }
  if (starting) { cancelStart(); return; }
  stopLoop();
  ui.calResult = null;
  // Anzeige und Tippfeld direkt unter den gedrückten Knopf, sonst stehen sie auf dem Handy außer Sicht
  const row = $('[data-cal="' + mode + '"]').closest('.row');
  if (row) row.after($('#cal-status'), $('#cal-pad'));
  const token = beginStart('cal:' + mode);
  const fresh = { mode, taps: [], knocks: [], chunks: [], phase: 'loop', beat: 0, shown: '', mic: null };
  let ctx;
  renderSettings();
  try {
    audio.getCtx();
    fresh.mic = await startMic(audio.getCtx(), {
      // Tippen: das Klopfen erkennen und dazu aufnehmen; Mikrofon: nur aufnehmen
      kind: mode === 'knock' ? 'hell' : 'capture',
      capture: true,
      sens: 'hoch',
      onOnset: (t) => { if (cal === fresh && fresh.phase === 'taps') fresh.knocks.push(t); },
      onCapture: (data, from) => { if (cal === fresh && fresh.phase === 'loop') fresh.chunks.push({ data, from }); },
      onStale: staleWorklet,
    });
    ctx = await audio.ready();
  } catch (err) {
    if (fresh.mic) fresh.mic.stop();
    if (!endStart(token)) return;
    ui.calResult = { big: '–', sub: startError(err) };
    renderSettings();
    return;
  }
  if (!endStart(token)) {
    if (fresh.mic) fresh.mic.stop();
    return;
  }
  // Prüfstand: feste Zeiten, passend zu einer Tondatei als Mikrofon
  fresh.pings = (window.__rp && Array.isArray(window.__rpLoopPings) && window.__rpLoopPings) || loopPings();
  fresh.t0 = ctx.currentTime + 0.5; // etwas Vorlauf, bis das Mikrofon sicher läuft
  // bis die Antwort auf den letzten Ton sicher aufgenommen und angekommen ist
  fresh.tLoop = fresh.t0 + fresh.pings[fresh.pings.length - 1] + LOOP_MAX + CHIRP_DUR + 0.1;
  fresh.tEnd = fresh.tLoop + (mode === 'knock' ? 40 : 0); // spätestens dann ist Schluss
  for (const p of fresh.pings) audio.chirp(fresh.t0 + p);
  cal = fresh;
  renderSettings();
  $(mode === 'knock' ? '#cal-pad' : '#cal-status').scrollIntoView({ block: 'nearest' });
  ensureTick();
}

function calTick() {
  const raw = audio.now();
  if (cal.phase === 'loop') {
    if (raw >= cal.tLoop + 0.1) { loopDone(); return; }
    const since = raw - audio.outputLatency() - cal.t0;
    const beat = cal.pings.filter((p) => p <= since).length;
    if (beat !== cal.beat) { cal.beat = beat; renderSettings(); }
    return;
  }
  // Tippen: fertig, sobald genug getippt ist und das letzte Klopfen sicher angekommen ist
  const last = cal.taps.length ? cal.taps[cal.taps.length - 1] : -Infinity;
  if (raw >= cal.tEnd || (cal.taps.length >= KNOCK_N && raw > last + 0.4)) { finishCal(); return; }
  const seen = cal.taps.length + '/' + cal.knocks.length;
  if (cal.shown !== seen) { cal.shown = seen; renderSettings(); }
}

// Die Messtöne sind durch: auswerten. Beim Mikrofon ist das schon alles; beim Tippen geht es mit
// dem Klopfen weiter, auf demselben Mikrofon-Start.
function loopDone() {
  const c = cal;
  c.route = currentRoute(c.mic, 'mic'); // solange das Mikrofon noch läuft
  const rate = audio.info() ? audio.info().sampleRate : 48000;
  c.results = measureLoop(joinCapture(c.chunks, rate), c.pings.map((p) => c.t0 + p), makeChirp(rate));
  c.loop = evaluateLoop(c.results);
  c.chunks = [];
  if (c.mode === 'loop' || !c.loop.ok) { finishCal(); return; }
  // Mikrofon gleich speichern: Es gilt auch, wenn das Tippen danach nicht klappt oder abgebrochen wird
  storeLoop(c.loop, c.route);
  c.stored = true;
  c.mic.stopCapture();
  c.phase = 'taps';
  c.tEnd = audio.now() + 40;
  renderSettings();
  $('#cal-pad').focus({ preventScroll: true });
  $('#cal-pad').scrollIntoView({ block: 'nearest' });
  if (navigator.vibrate) navigator.vibrate(60); // Zeichen: jetzt tippen
}

function finishCal() {
  const c = cal;
  cal = null;
  const tapRoute = c.mode === 'knock' ? currentRoute(null, 'tap') : null;
  if (!c.route) c.route = currentRoute(c.mic, 'mic');
  if (c.mic) c.mic.stop();
  if (!c.loop) {
    const rate = audio.info() ? audio.info().sampleRate : 48000;
    c.results = measureLoop(joinCapture(c.chunks, rate), c.pings.map((p) => c.t0 + p), makeChirp(rate));
    c.loop = evaluateLoop(c.results);
  }
  const r = c.loop;
  const settings = c.mic && c.mic.settings ? '\n' + micSettingsLine(c.mic.settings) : '';
  ui.calDiag = {
    head: 'Letzte Messung: ' + r.n + ' von ' + LOOP_N + ' Messtönen verlässlich' + (r.outliers ? ' (' + r.outliers + ' Ausreißer)' : ''),
    settings: c.mic && c.mic.settings ? micSettingsLine(c.mic.settings) : null,
    note: 'Je Messton: Ankunft am Mikrofon nach dem geplanten Ton:',
    lines: c.results.map((x, i) => 'Messton ' + (i + 1) + ' ' + (x.lag === null ? 'nicht gefunden' : (x.lag * 1000).toFixed(2) + ' ms') + (Number.isFinite(x.db) ? ' · ' + Math.round(x.db) + ' dB' : '') + (x.lag !== null && x.db < LOOP_DB ? ' · nicht verlässlich' : '')),
  };
  if (!r.ok) {
    const why = c.mode === 'knock' ? 'Messen abgebrochen, noch vor dem Tippen: ' : '';
    ui.calResult = r.reason === 'streuung'
      ? { big: '–', sub: why + 'Die Messung schwankt zu stark (±' + fmtTenth(r.scatter) + ' ms, erlaubt sind ±' + LOOP_REJECT + ' ms), nichts gespeichert.\nWar es still im Raum? Bitte noch einmal messen.' + settings }
      : { big: '–', sub: why + 'Das Mikrofon hat den Messton nur ' + r.n + ' von ' + LOOP_N + ' Mal deutlich gehört.\nDas geht nur über Lautsprecher, nicht mit Kopfhörern. Lautstärke des Geräts erhöhen und noch einmal messen.' + settings };
    renderSettings();
    return;
  }
  // Die Messtöne ergeben die Verzögerung von Lautsprecher und Mikrofon. Sie wird auch beim
  // Tippen-Messen als Mikrofon-Versatz gespeichert.
  if (!c.stored) storeLoop(r, c.route);
  let sub = 'Lautsprecher und Mikrofon: ' + r.offset + ' ms, ' + r.n + ' von ' + LOOP_N + ' Messtönen verlässlich, Streuung ±' + fmtTenth(r.scatter) + ' ms' + (r.outliers ? ', ' + r.outliers + ' Ausreißer nicht gezählt' : '') + '.';
  if (r.offset > 300) sub += '\nDas ist eine große Verzögerung. Läuft der Ton über Bluetooth? Mit Kabel oder Lautsprecher des Geräts wird es genauer.';
  if (c.mode === 'loop') {
    sub = 'Versatz für Mikrofon gespeichert.\n' + sub + '\nGenau heißt jetzt: Dein Ton kommt am Mikrofon gleichzeitig mit dem Klick an.';
    if (S.calHand.mic) sub += '\nDein persönlicher Nullpunkt (' + fmtMs(S.calHand.mic) + ') bleibt.';
    if (S.micKind === 'bass' && S.micRise === null) sub += '\nWie laut du spielst, lernt die App in deiner ersten Runde mit Mikrofon.';
    ui.calResult = { big: fmtMs(S.cal.mic), sub };
    renderSettings();
    return;
  }
  finishKnock(c, r.offset, tapRoute, sub);
}

// Messung ohne Spielen als Mikrofon-Versatz speichern. Ein persönlicher Nullpunkt bleibt, wenn er
// schon auf einer Messung aufsaß; auf einem älteren, mitgespielten Versatz war er dessen Korrektur.
function storeLoop(r, route) {
  const keep = S.micAuto && S.cal.mic !== null ? S.calHand.mic || 0 : 0;
  S.cal.mic = r.offset + keep;
  S.calHand.mic = keep;
  S.calUnc.mic = uncertainty(r.scatter, r.n);
  S.calRoute.mic = route;
  S.micAuto = true;
  S.micRise = null; // neu gemessen: Wie laut gespielt wird, lernt die nächste Runde neu
  S.micLeak = 0;
  save(S);
  ui.error = null;
}

// Tippen: Abstand von Tipp und Klopfen plus die eben gemessene Verzögerung von Lautsprecher und
// Mikrofon (siehe evaluateKnock in calib.js).
function finishKnock(c, loopMs, route, loopText) {
  const r = evaluateKnock(c.taps, c.knocks);
  if (!r.ok && r.reason !== 'streuung') {
    ui.calResult = { big: '–', sub: 'Nur ' + r.n + ' von ' + c.taps.length + ' Tipps hat das Mikrofon als Klopfen gehört.\nKräftiger tippen (Fingerkuppe oder Fingernagel), still sein und noch einmal messen.\n' + loopText + ' (als Mikrofon-Versatz gespeichert)' };
  } else if (!r.ok) {
    ui.calResult = { big: '–', sub: 'Tipp und Klopfen liegen zu unterschiedlich auseinander (±' + fmtTenth(r.scatter) + ' ms, erlaubt sind ±' + KNOCK_REJECT + ' ms), nichts gespeichert.\nRuhiger tippen und noch einmal messen.\n' + loopText + ' (als Mikrofon-Versatz gespeichert)' };
  } else {
    const keep = measured('tap') ? S.calHand.tap || 0 : 0;
    const offset = Math.round(r.diff + loopMs);
    S.cal.tap = offset + keep;
    S.calHand.tap = keep;
    S.calUnc.tap = Math.max(1, Math.round(Math.hypot(r.unc, S.calUnc.mic || 1)));
    S.calRoute.tap = route;
    S.tapAuto = true;
    save(S);
    let sub = 'Versatz für Tippen gespeichert: ' + offset + ' ms.';
    sub += '\n' + r.n + ' von ' + c.taps.length + ' Tipps mit Klopfen, Abstand Tipp zu Klopfen ' + fmtMs(r.diff) + ' ±' + fmtTenth(r.scatter) + ' ms' + (r.outliers ? ', ' + r.outliers + ' Ausreißer nicht gezählt' : '') + '.';
    sub += '\n' + loopText + ' Das gilt auch als Mikrofon-Versatz.';
    if (keep) sub += '\nDein persönlicher Nullpunkt (' + fmtMs(keep) + ') bleibt.';
    sub += '\nGenau heißt jetzt: Du tippst in dem Moment, in dem du den Klick hörst.';
    if (r.warn) sub += '\nDas war recht ungleichmäßig. Am besten wiederholen.';
    ui.calResult = { big: fmtMs(S.cal.tap), sub };
  }
  ui.calDiag.head = 'Letzte Messung Tippen: ' + r.n + ' von ' + c.taps.length + ' Tipps mit Klopfen · ' + c.knocks.length + '× Klopfen gehört · Ergebnis ' + ui.calResult.big + ' · ' + ui.calDiag.head;
  ui.calDiag.lines = ui.calDiag.lines.concat(r.pairs.map((p, i) => 'Tipp ' + (i + 1) + ' ' + (p.knock === null ? 'kein Klopfen' : 'Tipp minus Klopfen ' + fmtMs((p.tap - p.knock) * 1000))));
  renderSettings();
}

function fmtTenth(v) {
  return String(Math.round(v * 10) / 10).replace('.', ',');
}

// Lage zum Klick in Worten: „12 ms hinter dem Klick"
function tendText(ms) {
  const v = Math.round(ms);
  if (v === 0) return 'genau auf dem Klick';
  return Math.abs(v) + ' ms ' + (v > 0 ? 'hinter' : 'vor') + ' dem Klick';
}

function abortCal() {
  if (!cal) return;
  if (cal.mic) cal.mic.stop();
  cal = null;
  audio.stopAll();
  renderSettings();
}

// Abbrechen mit sichtbarem Grund, damit nicht der Eindruck entsteht, es sei nichts passiert.
function calAborted(why) {
  const was = !!cal || startingFor.startsWith('cal:');
  if (cal && cal.stored) why += ' Der Mikrofon-Versatz aus den Messtönen (' + cal.loop.offset + ' ms) ist gespeichert, das Tippen nicht.';
  abortCal();
  if (was || !ui.calResult) {
    ui.calResult = { big: '–', sub: why + ' Zum Messen noch einmal „Messen" drücken.' };
    renderSettings();
  }
}

function calTap(e) {
  if (!cal || cal.mode !== 'knock' || cal.phase !== 'taps') return;
  cal.taps.push(audio.at(e.timeStamp));
  const pad = $('#cal-pad');
  pad.classList.add('hit');
  setTimeout(() => pad.classList.remove('hit'), 80);
}

// ---------- Bild-Takt ----------

function ensureTick() {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(tick);
}

// Hat sich der Tonweg während der Runde geändert (Kopfhörer eingesteckt, Bluetooth verbunden)?
// Einmal je Sekunde und sofort nach einem Gerätewechsel.
function checkRoute() {
  const now = performance.now();
  if (now - (session.routeAt || 0) < 1000) return;
  session.routeAt = now;
  if (session.mode === 'mic' && S.micKind === 'hell' && !session.echo) checkEcho();
  const w = routeChanged(S.calRoute[session.mode], currentRoute(session.mic, session.mode));
  if (w) {
    session.routeWarn = w;
    renderEval();
  }
}
// Hört das Mikrofon den Klick der App mit? Dann liegt zu fast jedem Klick ein Anschlag im immer
// gleichen Abstand (siehe lockedCluster). In der Hörweise Klatschen zählt er sonst als Schlag.
function checkEcho() {
  const now = audio.now();
  const clicks = loop.history.filter((h) => h.t < now - 0.3);
  if (clicks.length < 4) return;
  const offs = [];
  for (const t of session.raw) {
    const h = clicks.find((x) => t >= x.t - x.beatDur / 4 && t < x.t + (x.beatDur * 3) / 4);
    if (h) offs.push({ d: t - h.t, k: h.b });
  }
  const c = lockedCluster(offs, clicks.length);
  if (c) {
    session.echo = c.at;
    session.totals.echo = c.at;
    renderEval();
  }
}

if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
  navigator.mediaDevices.addEventListener('devicechange', () => { if (session) session.routeAt = 0; });
}

let tickFailed = false;
// Wirft etwas im Bild-Takt, darf die Kette nicht abreißen: Sonst bleibt die Anzeige stehen, und
// ensureTick() startet sie nie wieder (ticking bleibt true).
function tick() {
  try {
    tickBody();
  } catch (err) {
    if (cal) {
      if (cal.mic) cal.mic.stop();
      cal = null;
      ui.calResult = { big: '–', sub: 'Fehler bei der Messung: ' + (err && err.message ? err.message : String(err)) + '\nBitte noch einmal messen.' };
      renderSettings();
    }
    console.error(err);
    // einmal sichtbar melden, nicht bei jedem Bild
    if (!tickFailed && window.rpShow) window.rpShow('Programmfehler: ' + (err && err.message ? err.message : String(err)) + '. Bitte „Neu laden" drücken und den Fehler melden.');
    tickFailed = true;
  }
  if (loop.timer || cal || quiz.playing) requestAnimationFrame(tick);
  else ticking = false;
}

// Kommt vom Mikrofon nichts mehr an oder läuft die Tonausgabe nicht mehr, merkt das sonst niemand.
const INPUT_GAP = 1.2; // Sekunden ohne Pegel vom Mikrofon
function watchInput() {
  const s = session;
  const ctx = audio.getCtx();
  const now = audio.now();
  if (ctx.state !== 'running') {
    if (performance.now() - (s.stateBadAt || (s.stateBadAt = performance.now())) > 1500) {
      micDied('Die Tonausgabe wurde vom System angehalten (Anruf, andere App oder Bildschirmsperre?).');
    }
    return;
  }
  s.stateBadAt = 0;
  if (s.mode !== 'mic' || !s.mic) return;
  // Spur beendet oder stummgeschaltet (dann kommen weiter Pegel, aber nur Stille)
  const tracks = s.mic.stream ? s.mic.stream.getAudioTracks() : [];
  if (tracks.length && tracks.every((tr) => tr.readyState === 'ended')) {
    micDied('Das Mikrofon wurde beendet.');
    return;
  }
  if (tracks.some((tr) => tr.muted)) {
    if (performance.now() - (s.mutedAt || (s.mutedAt = performance.now())) > 1500) micDied('Das Mikrofon ist stummgeschaltet (vom System oder einer anderen App).');
    return;
  }
  s.mutedAt = 0;
  const lv = s.scope.lv;
  if (!s.watchFrom) s.watchFrom = now + 1; // die ersten Pegel abwarten
  const last = lv.length ? lv[lv.length - 1].t + s.cal : s.watchFrom;
  if (now > s.watchFrom && now - last > INPUT_GAP) micDied('Vom Mikrofon kommt nichts mehr an.');
}

function tickBody() {
  if (loop.timer) {
    paintLoop();
    if (session && !session.routeWarn) checkRoute();
    if (session) watchInput();
    if (!session) { /* Runde eben beendet */ } else if (evalAdvance()) {
      renderBars();
      renderEval();
      if (session.needSave) {
        session.needSave = false;
        save(S);
      }
    } else if (session.heard !== session.shownHeard) {
      session.shownHeard = session.heard;
      renderEval();
    } else if (session.dirty) {
      session.dirty = false;
      renderMeter();
    }
    if (session && session.mode === 'mic') drawScope();
  }
  if (cal) calTick();
  if (quiz.playing) quizTick();
}

// ---------- Ereignisse ----------

function setBpm(value, persist = true) {
  S.bpm = Math.min(S.bpmLimit, Math.max(BPM_MIN, Math.round(value)));
  if (session && session.mic && session.mic.tempo) session.mic.tempo(S.bpm);
  if (persist) save(S);
  renderControls();
}

// „Ein Teil" und „… allein üben" legen den ganzen Takt beiseite; zurück zu „Ganzer Takt" holt ihn wieder.
function enterSingle(code) {
  if (!S.single) S.fullBar = S.bar.slice();
  S.single = true;
  S.bar = singleBar(code);
}
function leaveSingle() {
  S.single = false;
  S.bar = S.fullBar ? S.fullBar.slice() : S.bar.map((c) => (isPiece(c) ? c : REST));
}

// Vergleich aus „Erkennen" verlassen: Takt und Art wie vorher
function restoreCompare() {
  const c = ui.compare;
  if (!c) return;
  ui.compare = null;
  if (c.back) {
    S.bar = c.back.bar;
    S.single = c.back.single;
    save(S);
  }
}

// Der Takt ist nicht mehr die Gegenüberstellung aus „Erkennen".
function endCompare() {
  if (!ui.compare) return;
  ui.compare = null;
  renderPractice();
}

function barChanged() {
  ui.slots = [];
  ui.last = null;
  ui.summary = null;
  save(S);
  renderBars();
  renderEval();
}

function pressKey(handler) {
  return (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      e.preventDefault();
      handler(e);
    }
  };
}

$('#bar').addEventListener('click', (e) => {
  // Beim Bewerten: ein Tipp auf den verdeckten Takt zeigt ihn für den Rest dieser Runde
  // (früher schaltete das die Einstellung dauerhaft um, oft aus Versehen)
  if (session) {
    if (S.cover && !session.peek) {
      session.peek = true;
      document.body.classList.remove('covered');
    }
    return;
  }
  const slot = e.target.closest('.slot');
  if (!slot || S.single) return;
  ui.active = Number(slot.dataset.slot);
  renderBars();
});

$('.tray-card').addEventListener('click', (e) => {
  const piece = e.target.closest('.piece');
  if (!piece) return;
  if (S.single) {
    S.bar = singleBar(piece.dataset.code);
  } else {
    S.bar[ui.active] = piece.dataset.code;
    ui.active = (ui.active + 1) % BEATS;
  }
  endCompare();
  barChanged();
});

$('#play').addEventListener('click', () => {
  if (starting) cancelStart();
  else if (loop.timer) stopLoop();
  else if (needsCal()) startMeasure();
  else startLoop();
});

$$('[data-bpm]').forEach((b) => b.addEventListener('click', () => setBpm(S.bpm + Number(b.dataset.bpm))));
// Tempo-Regler: Mit dem Finger zählt nur ein Wischen zur Seite. Wer senkrecht wischt, scrollt die
// Seite, und ein Antippen verstellt nichts. Gezogen wird vom Wert aus, den der Regler hatte, nicht von
// der Stelle des Fingers, damit das Tempo beim Ansetzen nicht springt. Die Maus darf klicken und ziehen.
const SLIDE_START = 10; // so viele Pixel zur Seite, bevor der Regler mitgeht
{
  const r = $('#bpm-range');
  let drag = null;
  const fromX = (x) => {
    const box = r.getBoundingClientRect();
    if (!box.width) return S.bpm; // Regler ohne Breite (noch nicht aufgebaut): nichts verstellen
    return BPM_MIN + ((x - box.left) / box.width) * (BPM_MAX - BPM_MIN);
  };
  r.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, bpm: S.bpm, on: false };
    if (e.pointerType === 'mouse') {
      drag.on = true;
      r.setPointerCapture(e.pointerId);
      setBpm(fromX(e.clientX), false);
      drag.x = e.clientX;
      drag.bpm = S.bpm;
    }
  });
  r.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (!drag.on) {
      const dy = e.clientY - drag.y;
      if (Math.abs(dy) > SLIDE_START && Math.abs(dy) > Math.abs(dx)) { drag = null; return; } // scrollen
      if (Math.abs(dx) < SLIDE_START || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
      drag.on = true;
      drag.x = e.clientX; // ab hier zählt die Bewegung
      r.setPointerCapture(e.pointerId);
      r.classList.add('dragging');
      return;
    }
    const w = r.getBoundingClientRect().width || 1;
    setBpm(drag.bpm + (dx / w) * (BPM_MAX - BPM_MIN), false);
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.on) save(S);
    drag = null;
    r.classList.remove('dragging');
  };
  r.addEventListener('pointerup', end);
  r.addEventListener('pointercancel', end); // der Browser hat das Scrollen übernommen
  r.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key];
    if (step) setBpm(S.bpm + step);
    else if (e.key === 'Home') setBpm(BPM_MIN);
    else if (e.key === 'End') setBpm(S.bpmLimit);
    else return;
    e.preventDefault();
  });
}

$$('.notes-toggle').forEach((b) => b.addEventListener('click', () => {
  S.notes = !S.notes;
  save(S);
  renderBars();
  renderQuizStatus();
}));

$('#shuffle').addEventListener('click', () => {
  // Gewichteter Zufall: Fälliges und zuletzt Fehlerhaftes öfter, nie dasselbe Teil zweimal hintereinander
  const p = pool();
  const now = Date.now();
  let last = S.single ? S.bar.find(isPiece) : null;
  const pick = () => (last = learn.pick(L, 'played', p, now, last));
  S.bar = S.single ? singleBar(pick()) : Array.from({ length: BEATS }, pick);
  endCompare();
  barChanged();
});

$('#tone-toggle').addEventListener('click', () => { S.tone = !S.tone; save(S); renderControls(); });
// Verdecken: Beim Bewerten sind die Teile im Takt nicht zu sehen, nur wo man gerade ist und wie es lief.
// Auch mitten in der Runde umschaltbar, etwa um kurz nachzusehen.
function toggleCover() {
  S.cover = !S.cover;
  save(S);
  renderControls();
  document.body.classList.toggle('covered', !!session && S.cover && !session.peek);
}
$('#cover-toggle').addEventListener('click', toggleCover);

// Stützklick: ein Knopf, der Aus, Viertel und Hi-Hat der Reihe nach durchschaltet
$('#click-cycle').addEventListener('click', () => {
  const order = ['off', 'beat', 'sub'];
  S.clickMode = order[(order.indexOf(S.clickMode) + 1) % order.length];
  save(S);
  renderControls();
});


$$('#practice-mode button').forEach((b) => b.addEventListener('click', () => {
  const single = b.dataset.single === '1';
  if (single === S.single) return;
  if (single) enterSingle(S.bar.find(isPiece) || ALL[0]);
  else leaveSingle();
  ui.active = 0;
  ui.compare = null;
  renderPractice();
  renderTray();
  barChanged();
}));

$$('#eval-mode button').forEach((b) => b.addEventListener('click', () => {
  const kindChange = !!b.dataset.kind && b.dataset.kind !== S.micKind;
  if (starting || (b.dataset.eval === S.evalMode && !kindChange)) return;
  if (kindChange && (cal || session)) return;
  stopLoop();
  if (kindChange) setKind(b.dataset.kind);
  S.evalMode = b.dataset.eval;
  ui.error = null;
  barChanged();
}));


$$('.mic-kind button').forEach((b) => b.addEventListener('click', () => {
  if (cal || starting || session || b.dataset.kind === S.micKind) return;
  setKind(b.dataset.kind);
}));

// Hörweise wechseln. Was zur alten Hörweise gehörte (Lautstärke, Kalibrierung beim Mitspielen), gilt nicht mehr.
function setKind(k) {
  S.micKind = k;
  S.micRise = null; // die Lautstärke der Töne gehört zur Hörweise
  S.micLeak = 0;
  if (S.micAuto && S.cal.mic !== null) {
    // Ohne Spielen gemessen hängt nicht von der Hörweise ab, es bleibt. Ein persönlicher Nullpunkt
    // gehörte zum anderen Instrument und gilt nicht mehr.
    S.cal.mic -= S.calHand.mic || 0;
    S.calHand.mic = 0;
  } else {
    S.cal.mic = null; // mitgespielt: andere Hörweise, andere Erkennung, neu kalibrieren
    S.micAuto = false;
    S.calHand.mic = 0;
    S.calUnc.mic = null;
    S.calRoute.mic = null;
  }
  ui.calResult = null;
  save(S);
  renderSettings();
  renderEval();
}

// Testaufnahme: 30 Sekunden vom Mikrofon, während der Takt läuft (endet früher, wenn die Runde endet).
const REC_MS = 30000;
// Die Datei bleibt auf dem Gerät,
// bis man sie selbst weitergibt. Mit ihr lässt sich die Erkennung an echtem Klang prüfen.
// Der Link steht in der Diagnose; aufgenommen wird beim Start der nächsten Mikrofon-Runde.
const REC_LABEL = 'Nächste Mikrofon-Runde aufnehmen (30 Sekunden, zur Fehlersuche)';
$('#record').addEventListener('click', () => {
  const button = $('#record');
  if (typeof MediaRecorder === 'undefined') {
    button.textContent = 'Aufnahme wird von diesem Browser nicht unterstützt';
    setTimeout(() => { button.textContent = REC_LABEL; }, 2500);
    return;
  }
  ui.recArm = !ui.recArm;
  button.textContent = ui.recArm ? 'Vorgemerkt: Die nächste Mikrofon-Runde wird aufgenommen. Noch einmal tippen nimmt es zurück.' : REC_LABEL;
});

function startRecording() {
  const button = $('#record');
  const stream = session && session.mic ? session.mic.stream : null;
  if (!stream) {
    button.textContent = REC_LABEL;
    return;
  }
  const label = REC_LABEL;
  const fail = (text) => {
    button.disabled = false;
    button.textContent = text;
    setTimeout(() => { button.textContent = label; }, 3000);
  };
  const chunks = [];
  let rec;
  try {
    rec = new MediaRecorder(stream);
  } catch (err) {
    fail('Aufnahme nicht möglich: ' + ((err && err.message) || err));
    return;
  }
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  rec.onerror = () => fail('Aufnahme abgebrochen');
  rec.onstop = () => {
    if (!chunks.length) { fail('Aufnahme leer'); return; }
    const type = rec.mimeType || chunks[0].type || 'audio/webm';
    const blob = new Blob(chunks, { type });
    // Endung nach dem, was der Browser wirklich aufgenommen hat (Safari: mp4)
    const ext = type.includes('ogg') ? 'ogg' : type.includes('mp4') || type.includes('aac') ? 'm4a' : 'webm';
    ui.rec = { blob, name: 'rhythmus-puzzle-aufnahme-' + new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '') + '.' + ext };
    saveRecording(true); // versuchen; Android braucht dafür meist einen Fingertipp
    button.disabled = false;
    button.textContent = label;
    renderRecSave();
  };
  try {
    rec.start();
  } catch (err) {
    fail('Aufnahme nicht möglich: ' + ((err && err.message) || err));
    return;
  }
  button.disabled = true;
  button.textContent = 'Nimmt auf … Danach erscheint „Aufnahme speichern oder teilen".';
  setTimeout(() => { if (rec.state !== 'inactive') rec.stop(); }, REC_MS);
}

// Die fertige Aufnahme: auf dem Handy über „Teilen" (direkt in eine Nachricht), sonst herunterladen.
async function saveRecording(auto = false) {
  if (!ui.rec) return;
  const file = new File([ui.rec.blob], ui.rec.name, { type: ui.rec.blob.type });
  if (!auto && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Rhythmus-Puzzle Aufnahme' });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return; // abgebrochen
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(ui.rec.blob);
  a.download = ui.rec.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function renderRecSave() {
  $$('.rec-save').forEach((b) => { b.hidden = !ui.rec; });
}
$$('.rec-save').forEach((b) => b.addEventListener('click', () => saveRecording(false)));

// Erkennen
$('#quiz-play').addEventListener('click', playQuiz);

$('#quiz-next').addEventListener('click', () => {
  if (!quiz.plays && !quiz.checked) { playQuiz(); return; }
  if (!quiz.checked) { checkQuiz(); return; }
  newQuiz();
  renderQuiz();
  playQuiz();
});

$('#quiz-tray').addEventListener('click', (e) => {
  const piece = e.target.closest('.piece');
  if (!piece || piece.disabled) return;
  const code = piece.dataset.code;
  if (quiz.editing) {
    S.quiz.pick = S.quiz.pick.includes(code) ? S.quiz.pick.filter((c) => c !== code) : [...S.quiz.pick, code];
    save(S);
    renderQuiz();
    return;
  }
  const i = quiz.answer.indexOf(null);
  if (i < 0 || quiz.checked) return;
  quiz.answer[i] = code;
  if (quiz.answer.includes(null)) renderQuiz();
  else checkQuiz();
});

$('#quiz-fix').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) practiceMix({ right: b.dataset.right, wrong: b.dataset.wrong || null });
});

$('#mix-list').addEventListener('click', (e) => {
  const go = e.target.closest('[data-mix]');
  const del = e.target.closest('[data-mix-del]');
  if (go) {
    practiceMix(S.mix[Number(go.dataset.mix)]);
  } else if (del) {
    S.mix.splice(Number(del.dataset.mixDel), 1);
    save(S);
    renderMix();
  }
});

$('#mix-clear').addEventListener('click', () => {
  if (!window.confirm('Liste der falsch erkannten Teile leeren?')) return;
  S.mix = [];
  save(S);
  renderMix();
});

$('#settings-back').addEventListener('click', () => switchView(ui.prev));
$('#compare-back').addEventListener('click', () => switchView('erkennen'));

$('#quiz-slots').addEventListener('click', (e) => {
  const slot = e.target.closest('.slot');
  if (!slot || quiz.checked) return;
  quiz.answer[Number(slot.dataset.qslot)] = null;
  renderQuiz();
});

$$('#quiz-pool button').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.pool === S.quiz.pool) return;
  S.quiz.pool = b.dataset.pool;
  quiz.editing = false;
  quizChanged();
}));

$$('#quiz-len button').forEach((b) => b.addEventListener('click', () => {
  if (Number(b.dataset.len) === S.quiz.len) return;
  S.quiz.len = Number(b.dataset.len);
  quizChanged();
}));

$('#quiz-pick-edit').addEventListener('click', () => {
  quiz.editing = !quiz.editing;
  if (quiz.editing) { stopQuiz(); renderQuiz(); } else quizChanged();
});

$$('#quiz-pick-quick button').forEach((b) => b.addEventListener('click', () => {
  S.quiz.pick = { alle: ALL, vier: P4, drei: P3, keine: [] }[b.dataset.quick].slice();
  save(S);
  renderQuiz();
}));

$('#pad').addEventListener('pointerdown', tap);
$('#pad').addEventListener('keydown', pressKey(tap));
$('#cal-pad').addEventListener('pointerdown', calTap);
$('#cal-pad').addEventListener('keydown', pressKey(calTap));

// Versatz von Hand nachstellen. Kleiner heißt: Dieselben Schläge gelten als später.
$$('[data-nudge]').forEach((b) => b.addEventListener('click', () => {
  const mode = b.dataset.nudge;
  if (cal || starting || S.cal[mode] === null) return;
  // Schritt 0: persönlichen Nullpunkt bzw. Nachstellen von Hand zurücksetzen
  const step = Number(b.dataset.step);
  const next = step === 0 ? S.cal[mode] - S.calHand[mode] : Math.max(-500, Math.min(1000, S.cal[mode] + step * NUDGE));
  S.calHand[mode] += next - S.cal[mode];
  S.cal[mode] = next;
  save(S);
  ui.calResult = null;
  renderSettings();
}));

// Ein versehentlicher zweiter Tipp kurz nach dem Start (der Knopf heißt dann schon „Abbrechen")
// brach die Messung bisher stillschweigend ab. Abbrechen geht deshalb erst nach einer Sekunde.
let calPressed = 0;
$$('[data-cal]').forEach((b) => b.addEventListener('click', () => {
  const mine = (cal && cal.mode === b.dataset.cal) || startingFor === 'cal:' + b.dataset.cal;
  if (mine && performance.now() - calPressed < 1000) return;
  if (cal && cal.mode === b.dataset.cal) calAborted('Abgebrochen.');
  else if (startingFor === 'cal:' + b.dataset.cal) { cancelStart(); calAborted('Abgebrochen.'); }
  else { calPressed = performance.now(); startCal(b.dataset.cal); }
}));

$$('.tabs button').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
$('#level-chip').addEventListener('click', () => switchView('fortschritt'));

// Optionen: ein Fenster von unten, je nach Bereich das für Üben oder für Erkennen
$('#open-opts').addEventListener('click', () => {
  renderSettings();
  $(ui.view === 'erkennen' ? '#quiz-opts' : '#opts').showModal();
});
$$('dialog.sheet').forEach((d) => d.addEventListener('click', (e) => {
  if (e.target === d) d.close(); // Tipp neben das Fenster
}));
$$('dialog.sheet').forEach((d) => d.addEventListener('close', () => {
  if (ui.view === 'erkennen') renderQuiz();
}));
// „Neu messen": zur Kalibrierung in den Einstellungen
$$('[data-goto-cal]').forEach((b) => b.addEventListener('click', gotoCal));
function gotoCal() {
  switchView('einstellungen');
  $('#cal-card').scrollIntoView({ block: 'start' });
}

// Nach der Runde
$('#done-back').addEventListener('click', () => {
  ui.done = false;
  renderEval();
  renderBars();
  window.scrollTo(0, 0);
});
$('#done-tempo').addEventListener('click', (e) => {
  ui.done = false;
  setBpm(Number(e.currentTarget.dataset.bpm));
  startLoop(); // gleich weiter
});
$('#done-mic').addEventListener('click', () => {
  ui.calReturn = true;
  gotoCal();
});
$('#done-next').addEventListener('click', goDue);
$('#due-go').addEventListener('click', goDue);
$('#done-weak').addEventListener('click', (e) => {
  const code = e.currentTarget.dataset.code;
  enterSingle(code);
  ui.active = 0;
  ui.compare = null;
  renderPractice();
  barChanged();
  window.scrollTo(0, 0);
});

// Einrichtung beim ersten Start: wie gespielt wird, dann gleich messen.
let setupPick = 'bass';
function renderSetup() {
  $$('[data-setup]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.setup === setupPick)));
}
function openSetup() {
  setupPick = S.evalMode === 'tap' ? 'tap' : S.micKind || 'bass';
  renderSetup();
  if (!$('#setup').open) $('#setup').showModal();
}
$$('[data-setup]').forEach((b) => b.addEventListener('click', () => { setupPick = b.dataset.setup; renderSetup(); }));
$('[role="radiogroup"]', $('#setup')).addEventListener('keydown', (e) => {
  const keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
  if (!keys[e.key]) return;
  e.preventDefault();
  const all = $$('[data-setup]');
  const i = (all.findIndex((b) => b.dataset.setup === setupPick) + keys[e.key] + all.length) % all.length;
  setupPick = all[i].dataset.setup;
  renderSetup();
  all[i].focus();
});
function finishSetup(pick) {
  S.setup = true;
  if (pick === 'tap') S.evalMode = 'tap';
  else if (pick) {
    if (S.micKind !== pick && !cal && !session) setKind(pick);
    if (S.micKind === pick) S.evalMode = 'mic';
  } else S.evalMode = 'off';
  save(S);
  $('#setup').close();
  barChanged();
}
$('#setup-go').addEventListener('click', () => {
  finishSetup(setupPick);
  // Gleich messen: Der Tipp auf „Weiter" erlaubt den Ton.
  startMeasure();
});
$('#setup-skip').addEventListener('click', () => finishSetup(null));
// Escape oder Zurück: Einstellungen bleiben, wie sie waren.
$('#setup').addEventListener('cancel', () => {
  if (!S.setup) {
    S.setup = true;
    save(S);
  }
});
$('#redo-setup').addEventListener('click', () => { if (!cal) openSetup(); });
$('#cal-back').addEventListener('click', () => {
  ui.calReturn = false;
  switchView('ueben');
});

$('#tol').addEventListener('change', (e) => { S.tol = Number(e.target.value); save(S); });
$('#sens').addEventListener('change', (e) => { S.sens = e.target.value; save(S); });

// Fortschritt: Tafel, Teil wählen, üben
$$('#prog-mode button').forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.prog === prog.mode) return;
  prog.mode = b.dataset.prog;
  prog.sel = null;
  renderStats();
}));
$('#view-fortschritt').addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  const code = t.dataset.code || t.dataset.pick;
  if (code) {
    prog.sel = code;
    renderStats();
    if (t.dataset.pick) $('#prog-detail').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  if (t.dataset.run !== undefined) {
    prog.run = Number(t.dataset.run);
    renderRuns();
    return;
  }
  if (t.dataset.progPlay) {
    practicePiece(t.dataset.progPlay);
    return;
  }
  if (t.dataset.progCompare) {
    practiceMix({ right: prog.sel, wrong: t.dataset.progCompare });
    return;
  }
  if (t.id === 'prog-go') {
    const weak = progWeak(prog.mode);
    if (prog.mode === 'heard') {
      S.quiz.pool = 'auswahl';
      S.quiz.pick = weak.slice();
      quiz.editing = false;
      quiz.target = null;
      save(S);
      switchView('erkennen');
    } else if (weak.length === 1) practicePiece(weak[0]);
    else {
      stopQuiz();
      ui.compare = null;
      S.single = false;
      S.bar = Array.from({ length: BEATS }, (_, k) => weak[k % weak.length]);
      ui.active = 0;
      ui.slots = [];
      ui.last = null;
      ui.summary = null;
      ui.error = null;
      save(S);
      switchView('ueben');
      renderPractice();
      renderTray();
      startLoop();
    }
    return;
  }
  if (t.id === 'run-go') {
    S.quiz.pool = 'durchgang';
    quiz.editing = false;
    quiz.target = null;
    save(S);
    switchView('erkennen');
  }
});

$('#reset-stats').addEventListener('click', () => {
  if (!window.confirm('Fortschritt löschen: alle Teile, die Fälligkeiten, die Durchgänge, die Liste der falsch erkannten und auch Punkte, Sterne und Abzeichen? Das Tempo ist danach wieder nur bis ' + BPM_START + ' BPM frei.')) return;
  L = learn.fresh();
  learn.save(L);
  G = game.fresh();
  game.earnLimit(G, S.bpmLimit);
  game.save(G);
  S.stats = {};
  S.heard = {};
  S.mix = [];
  S.run = null;
  S.runs = [];
  quiz.runDone = null;
  // Ohne Fortschritt gilt wieder der Anfang (so liest es auch sanitize beim nächsten Laden)
  if (S.bpmLimit > BPM_START) {
    S.bpmLimit = BPM_START;
    S.unlock = 0;
    S.bpm = 50;
  }
  save(S);
  renderControls();
  renderStats();
});

$('#copy-diag').addEventListener('click', async () => {
  const button = $('#copy-diag');
  const text = diagText();
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Kopiert';
  } catch (err) {
    // Ohne Zwischenablage-Zugriff: Text markieren, dann lässt er sich von Hand kopieren.
    const range = document.createRange();
    range.selectNodeContents($('#diag'));
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    button.textContent = 'Markiert';
  }
  setTimeout(() => { button.textContent = 'Kopieren'; }, 1500);
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  // z. B. wenn Android beim ersten Mal nach dem Mikrofon fragt und die App dafür kurz verlässt
  const calRunning = !!cal || startingFor.startsWith('cal:');
  cancelStart();
  stopLoop(true);
  if (calRunning) calAborted('Die Messung wurde abgebrochen, weil die App kurz im Hintergrund war (etwa für die Frage nach dem Mikrofon).');
  stopQuiz();
});

// ---------- Start ----------

document.body.dataset.view = ui.view;
renderPractice();
renderBars();
renderControls();
renderEval();
renderSettings();
// Wer schon gemessen hat, kennt die App: keine Einrichtung mehr.
if (!S.setup && S.cal.tap === null && S.cal.mic === null) openSetup();

// Nur für automatische Tests: Seite mit ?debug öffnen.
if (new URLSearchParams(window.location.search).has('debug')) {
  window.__rp = { audio, loop, session: () => session, cal: () => cal, quiz };
}


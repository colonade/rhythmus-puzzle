// Aufruf: node --test test/judge.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { median, mean, spread, score, targetWindows, phaseOffsets, LiveJudge, MAX_WINDOW } from '../public/js/judge.js';
import { ALL, P4, P3, REST, BEATS, onsets, isPiece, isSlot, singleBar, gridOf } from '../public/js/pieces.js';
import { sanitize, defaults } from '../public/js/store.js';

// ---------- Katalog ----------

test('Katalog: 22 verschiedene Teile, 15 Sechzehntel und 7 Triolen', () => {
  assert.equal(P4.length, 15);
  assert.equal(P3.length, 7);
  assert.equal(new Set(ALL).size, 22);
  assert.ok(ALL.every((c) => /^[01]{3,4}$/.test(c) && c.includes('1')));
  assert.ok(isPiece('1010'));
  assert.ok(!isPiece('0000'));
});

test('onsets: Positionen im Schlag', () => {
  assert.deepEqual(onsets('1010'), [0, 0.5]);
  assert.deepEqual(onsets('0001'), [0.75]);
  assert.deepEqual(onsets('101'), [0, 2 / 3]);
});

test('Pause: kein Teil, aber im Takt erlaubt, ohne Anschlag', () => {
  assert.ok(!isPiece(REST));
  assert.ok(isSlot(REST));
  assert.ok(isSlot('101'));
  assert.ok(!isSlot('2'));
  assert.deepEqual(onsets(REST), []);
});

test('singleBar: Teil, Pause, Teil, Pause', () => {
  assert.deepEqual(singleBar('1101'), ['1101', REST, '1101', REST]);
});

test('gridOf: Unterteilung für den Stützklick', () => {
  assert.equal(gridOf(['1010', '111', REST, '0001'], 0), 4);
  assert.equal(gridOf(['1010', '111', REST, '0001'], 1), 3);
  assert.equal(gridOf(['1010', '111', REST, '0001'], 2), 4); // Pause bereitet das Teil danach vor
  assert.equal(gridOf([REST, '101', REST, REST], 0), 3);
  assert.equal(gridOf([REST, '101', REST, REST], 2), 3); // im Kreis gesucht: über die 1 hinweg
  assert.equal(gridOf(['1010', '1010', '111', REST], 3), 4); // letzte Pause: wie die 1 des nächsten Takts
  assert.equal(gridOf(['111', REST, REST, '1010'], 1), 4);
  assert.equal(gridOf([REST, REST, REST, REST], 1), 4);
});

// ---------- Rechenhelfer ----------

test('median, mean, spread', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([]), null);
  assert.equal(mean([1, 2, 3]), 2);
  assert.equal(mean([]), null);
  assert.equal(spread([10, 20, 30]), 20 / 3);
  assert.equal(spread([]), null);
});

test('score: Schläge zu viel drücken die Trefferquote', () => {
  assert.equal(score(8, 8, 0), 100);
  assert.equal(score(8, 8, 8), 50);
  assert.equal(score(0, 0, 0), 0);
  assert.equal(score(3, 4, 0), 75);
});

test('targetWindows: je Anschlag knapp der halbe Abstand zum Nachbarn, auch über die Taktgrenze', () => {
  const bd = 0.5; // 120 BPM
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' statt ' + b);
  // Teil, Pause, Teil, Pause: nach beiden Seiten viel Platz
  assert.deepEqual(targetWindows([0, 2], BEATS, bd), [{ before: MAX_WINDOW, after: MAX_WINDOW }, { before: MAX_WINDOW, after: MAX_WINDOW }]);
  // Sechzehntel: eng, aber vor der 1 nach einer Pause weit
  const w = targetWindows([0, 0.25, 0.5], BEATS, bd);
  assert.equal(w[0].before, MAX_WINDOW);
  near(w[0].after, 0.25 * bd * 0.48);
  near(w[1].before, 0.25 * bd * 0.48);
  assert.equal(w[2].after, MAX_WINDOW);
  // letzter Schlag auf 3,75, erster des nächsten Takts auf 0
  const x = targetWindows([0, 3.75], BEATS, bd);
  near(x[0].before, 0.25 * bd * 0.48);
  near(x[1].after, 0.25 * bd * 0.48);
  assert.deepEqual(targetWindows([1], BEATS, bd), [{ before: MAX_WINDOW, after: MAX_WINDOW }]);
  assert.deepEqual(targetWindows([], BEATS, bd), []);
});

test('phaseOffsets: Versatz im Raster des Klicks, auch größer als ein halber Schlag', () => {
  const bd = 60 / 90;
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' statt ' + b);
  const taps = [0, 1, 2, 3].map((i) => 10 + i * bd + 0.4);
  phaseOffsets(taps, 10, bd).forEach((d) => near(d, 0.4));
  // etwas zu früh bleibt negativ
  phaseOffsets([10 - 0.05, 10 + bd - 0.05], 10, bd).forEach((d) => near(d, -0.05));
});

// ---------- Kalibrierung ----------

test('Kalibrierung findet einen großen, gleichmäßigen Versatz', () => {
  const bd = 60 / 90;
  const taps = Array.from({ length: 8 }, (_, i) => 10 + i * bd + 0.26 + (i % 2 ? 0.01 : -0.01));
  const devs = phaseOffsets(taps, 10, bd);
  assert.ok(Math.abs(median(devs) - 0.26) < 0.011);
  assert.ok(spread(devs) < 0.011);
});

// ---------- laufende Auswertung ----------

function play(bar, bpm, bars, tapFor, { offset = 0, extraTaps = [] } = {}) {
  // Spielt `bars` Takte durch und liefert die Summen wie die App.
  const bd = 60 / bpm;
  const lj = new LiveJudge(0.045);
  const pos = [];
  bar.forEach((code, i) => onsets(code).forEach((f) => pos.push(i + f)));
  const wins = targetWindows(pos, BEATS, bd);
  lj.from = -MAX_WINDOW;
  const totals = { ok: 0, total: 0, extra: 0, n: 0, sum: 0 };
  const apply = (events) => events.forEach((e) => {
    if (e.type === 'extra') { totals.extra++; return; }
    totals.total++;
    if (e.type === 'hit') { totals.n++; totals.sum += e.dev; if (e.ok) totals.ok++; }
  });
  const events = [];
  for (let k = 0; k < bars; k++) {
    for (const [j, p] of pos.entries()) {
      const t = (k * BEATS + p) * bd;
      events.push({ at: t - 0.1, target: { t, before: wins[j].before, after: wins[j].after } });
      const tap = tapFor(t, k, p);
      if (tap !== null) events.push({ at: tap + offset, tap: tap + offset });
    }
  }
  for (const t of extraTaps) events.push({ at: t, tap: t });
  events.sort((a, b) => a.at - b.at);
  for (const e of events) {
    // wie in der App: erst auswerten, was sicher entschieden ist, dann das neue Ereignis aufnehmen
    apply(lj.advance(e.at - 0.15));
    if (e.target) lj.addTarget(e.target); else lj.addTap(e.tap);
  }
  apply(lj.advance(Infinity));
  return totals;
}

const BAR = ['1000', '1010', '1101', '0100'];

test('LiveJudge: genaues Spiel über mehrere Takte', () => {
  const t = play(BAR, 80, 4, (x) => x + 0.01);
  assert.equal(t.total, 28);
  assert.equal(t.ok, 28);
  assert.equal(t.extra, 0);
  assert.ok(Math.abs(t.sum / t.n - 0.01) < 1e-9);
});

test('LiveJudge: verpasste Schläge und Schläge in der Pause', () => {
  const single = singleBar('1000');
  const bd = 60 / 80;
  const t = play(single, 80, 2, (x, k, p) => (k === 1 && p === 2 ? null : x), { extraTaps: [1 * bd, 5 * bd] });
  assert.equal(t.total, 4);
  assert.equal(t.ok, 3);
  assert.equal(t.extra, 2);
  assert.equal(score(t.ok, t.total, t.extra), 50);
});

test('LiveJudge: früher Schlag vor der Taktgrenze gehört zum nächsten Takt', () => {
  const t = play(['1000', REST, REST, REST], 80, 3, (x) => x - 0.03);
  assert.equal(t.total, 3);
  assert.equal(t.ok, 3);
  assert.equal(t.extra, 0);
});

test('Zu früher Einsatz nach einer Pause wird als zu früh gewertet, nicht als verpasst', () => {
  // 100 ms zu früh auf Teil, Pause, Teil, Pause bei 120 BPM
  const t = play(singleBar('1000'), 120, 3, (x) => x - 0.1);
  assert.equal(t.total, 6);
  assert.equal(t.n, 6); // alle zugeordnet
  assert.equal(t.ok, 0); // aber außerhalb der Toleranz
  assert.equal(t.extra, 0);
  assert.ok(Math.abs(t.sum / t.n + 0.1) < 1e-9);
});

test('Zu früher Einsatz auf die 1 vor Sechzehnteln wird zugeordnet', () => {
  // 1111 beginnt nach einer Pause: die 1 kommt 90 ms zu früh, der Rest genau
  const t = play(['1111', REST, REST, REST], 120, 3, (x, k, p) => (p === 0 ? x - 0.09 : x));
  assert.equal(t.total, 12);
  assert.equal(t.n, 12);
  assert.equal(t.ok, 9);
  assert.equal(t.extra, 0);
});

test('LiveJudge.peek: Sofort-Rückmeldung, der nähere Schlag gewinnt', () => {
  const lj = new LiveJudge(0.045);
  lj.addTarget({ t: 0, before: 0.25, after: 0.25 });
  lj.addTarget({ t: 1, before: 0.25, after: 0.25 });
  const a = lj.peek(-0.18);
  assert.ok(a && Math.abs(a.dev + 0.18) < 1e-9 && a.ok === false); // früh, aber zugeordnet
  const b = lj.peek(-0.02);
  assert.ok(b && b.ok === true); // näher dran: übernimmt den Soll-Schlag
  assert.equal(lj.peek(-0.1), null); // weiter weg als der schon gewertete: zusätzlicher Schlag
  assert.equal(lj.peek(0.6), null); // kein Soll-Schlag in Reichweite
  const c = lj.peek(0.9);
  assert.ok(c && Math.abs(c.dev + 0.1) < 1e-9);
});

test('LiveJudge: nimmt vor dem ersten gewerteten Schlag nichts an', () => {
  const lj = new LiveJudge(0.045);
  lj.addTap(1);
  lj.from = 2;
  lj.addTap(1.5);
  lj.addTap(2.5);
  assert.deepEqual(lj.taps, [2.5]);
});

test('Unkalibrierte Verzögerung verfälscht das Ergebnis, die Korrektur behebt es', () => {
  // 120 ms Geräteverzögerung bei genauem Spiel, Sechzehntel bei 80 BPM
  const raw = play(BAR, 80, 4, (x) => x, { offset: 0.12 });
  assert.equal(raw.ok, 0);
  // dieselben Schläge, um den kalibrierten Versatz korrigiert
  const fixed = play(BAR, 80, 4, (x) => x, { offset: 0.12 - 0.12 });
  assert.equal(fixed.ok, fixed.total);
});

// ---------- gespeicherte Daten ----------

test('sanitize: Unsinn fällt auf Vorgaben zurück, Gültiges bleibt', () => {
  const d = defaults();
  assert.deepEqual(sanitize(null), d);
  const s = sanitize({ format: 3, bar: ['111', REST, '1000', '0001'], bpm: 999, tol: 70, evalMode: 'mic', cal: { tap: 38, mic: 'x' }, stats: { 1010: { total: 4, ok: 'drei' }, quatsch: { total: 1 } } });
  assert.deepEqual(s.bar, ['111', REST, '1000', '0001']);
  assert.equal(s.bpm, 160); // höchstes Tempo
  assert.equal(s.tol, 70);
  assert.equal(s.evalMode, 'mic');
  assert.deepEqual(s.cal, { tap: 38, mic: null });
  assert.deepEqual(Object.keys(s.stats), ['1010']);
  assert.equal(s.stats['1010'].ok, 0);
  assert.deepEqual(sanitize({ bar: ['2222', 'x', 'y', 'z'] }).bar, d.bar);
});

test('sanitize: Versatz aus älteren Fassungen verfällt, weil er gegen eine andere Uhr gemessen wurde', () => {
  assert.deepEqual(sanitize({ cal: { tap: 0, mic: 25 } }).cal, { tap: null, mic: null });
  assert.deepEqual(sanitize({ format: 2, cal: { tap: 40, mic: 25 } }).cal, { tap: null, mic: null });
  assert.deepEqual(sanitize({ format: 3, micKind: 'hell', cal: { tap: 0, mic: 25 } }).cal, { tap: 0, mic: 25 });
});

test('sanitize: Standardtempo 50, gespeichertes Tempo bleibt', () => {
  assert.equal(sanitize({}).bpm, 50);
  assert.equal(sanitize({ bpm: 96, stats: { 1010: { total: 12, ok: 9 } } }).bpm, 96);
  assert.equal(sanitize({ bpm: 96 }).bpm, 50); // ohne bewertete Runde wie neu
});

test('sanitize: Einstellungen und Zählung für „Erkennen"', () => {
  assert.deepEqual(sanitize({}).quiz, { pool: 'alle', pick: ['1000', '1010', '1100', '1111'], len: 1 });
  const s = sanitize({ quiz: { pool: 'auswahl', pick: ['111', '111', '0000', 'x', '1001'], len: 3 }, heard: { 111: { total: 4, ok: 9 }, '0000': { total: 2, ok: 1 }, 1001: 'x' } });
  assert.deepEqual(s.quiz, { pool: 'auswahl', pick: ['111', '1001'], len: 1 });
  assert.deepEqual(s.heard, { 111: { total: 4, ok: 4 } });
  assert.equal(sanitize({ quiz: { len: 4 } }).quiz.len, 4);
});

test('sanitize: Liste der Verwechslungen beim Erkennen', () => {
  assert.deepEqual(sanitize({}).mix, []);
  const s = sanitize({ mix: [{ right: '1000', wrong: '0100', n: 2 }, { right: '111', wrong: null, n: 0 }, { right: '1000', wrong: '0100', n: 5 }, { right: '0000', wrong: '111' }, { right: '110', wrong: 'quatsch' }, { right: '101', wrong: '101' }, 'x'] });
  assert.deepEqual(s.mix, [{ right: '1000', wrong: '0100', n: 2 }, { right: '111', wrong: null, n: 1 }]);
  const many = sanitize({ mix: Array.from({ length: 60 }, (_, i) => ({ right: ALL[i % 22], wrong: ALL[(i + 1 + Math.floor(i / 22)) % 22], n: 1 })) });
  assert.equal(many.mix.length, 40);
});

test('sanitize: Mikrofon-Hörweise, ohne sie keine Mikrofon-Kalibrierung', () => {
  assert.equal(sanitize({}).micKind, null);
  assert.equal(sanitize({ micKind: 'bass' }).micKind, 'bass');
  assert.equal(sanitize({ micKind: 'laut' }).micKind, null);
  assert.deepEqual(sanitize({ format: 3, cal: { tap: 5, mic: 80 } }).cal, { tap: 5, mic: null });
  assert.deepEqual(sanitize({ format: 3, micKind: 'hell', cal: { tap: 5, mic: 80 } }).cal, { tap: 5, mic: 80 });
});

test('sanitize: Stützklick, auch aus dem alten Klick-Schalter', () => {
  assert.equal(sanitize({}).clickMode, 'beat');
  assert.equal(sanitize({ click: false }).clickMode, 'off');
  assert.equal(sanitize({ click: false, clickMode: 'sub' }).clickMode, 'sub');
  assert.equal(sanitize({ clickMode: 'quatsch' }).clickMode, 'beat');
});

// ---------- Auslieferung ----------

test('Version: in allen Dateien dieselbe Nummer (sonst tools/set-version.py ausführen)', () => {
  const read = (p) => readFileSync(new URL('../public/' + p, import.meta.url), 'utf8');
  const v = /const VERSION = '([^']+)'/.exec(read('js/app.js'))[1];
  assert.ok(read('sw.js').includes("const CACHE = 'rhythmus-puzzle-" + v + "'"), 'sw.js');
  const html = read('index.html');
  assert.ok(html.includes('name="rp-version" content="' + v + '"'), 'index.html meta');
  for (const ref of ['css/app.css', 'js/app.js', 'js/boot.js']) assert.ok(html.includes(ref + '?v=' + v + '"'), ref);
  for (const f of ['app.js', 'store.js', 'mic.js', 'calib.js']) {
    const stamps = [...read('js/' + f).matchAll(/\.js\?v=([^']+)'/g)].map((m) => m[1]);
    assert.ok(stamps.length > 0 && stamps.every((x) => x === v), f);
  }
  assert.ok(read('js/mic.js').includes("const VERSION = '" + v + "'"), 'mic.js VERSION');
  assert.ok(read('js/onset-worklet.js').includes("version: '" + v + "'"), 'onset-worklet.js version');
});

test('Offline: der Service Worker hält genau die Dateien der App bereit', () => {
  const root = new URL('../public/', import.meta.url);
  const sw = readFileSync(new URL('sw.js', root), 'utf8');
  const listed = [...sw.slice(sw.indexOf('const ASSETS'), sw.indexOf('];')).matchAll(/'([^']+)'/g)].map((m) => m[1]);
  // Was es gibt: alle Dateien unter public außer sw.js selbst und Hilfsdateien des Servers
  const files = [];
  const walk = (dir, rel) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(new URL(e.name + '/', dir), rel + e.name + '/');
      else files.push(rel + e.name);
    }
  };
  walk(root, '');
  const skip = (f) => f === 'sw.js' || f.startsWith('.') || f.endsWith('.txt') || f.endsWith('.md') || f.endsWith('.bak') || f.includes('/LIESMICH') || f.includes('/OFL');
  const wanted = files.filter((f) => !skip(f)).sort();
  // Verzeichnisadressen ('./', 'harmonie/') stehen zusätzlich drin, damit die Seiten auch ohne Netz aufgehen
  const have = listed.filter((f) => !f.endsWith('/')).sort();
  assert.ok(listed.includes('./') && listed.includes('harmonie/'), 'Startadressen fehlen in ASSETS');
  assert.deepEqual(have, wanted, 'ASSETS in sw.js passt nicht zu den Dateien in public/');
});

test('alle Programmteile sind gültiges JavaScript', async () => {
  const { execFileSync } = await import('node:child_process');
  const { readdirSync, copyFileSync, mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = new URL('../public/js/', import.meta.url).pathname;
  const tmp = mkdtempSync(join(tmpdir(), 'rp-'));
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const copy = join(tmp, f.replace(/\.js$/, '.mjs'));
    copyFileSync(join(dir, f), copy);
    execFileSync(process.execPath, ['--check', copy]); // wirft bei Syntaxfehlern
  }
});

test('Tempo-Grenze: frisch 60, alter Stand aufgerundet, ungültige Werte', () => {
  assert.equal(sanitize({}).bpmLimit, 60);
  assert.equal(sanitize({}).bpm, 50);
  const played = { stats: { 1010: { total: 12, ok: 9 } } }; // hat schon bewertet gespielt
  assert.deepEqual([sanitize({ ...played, bpm: 72 }).bpmLimit, sanitize({ ...played, bpm: 72 }).bpm], [80, 72]); // Stand von vor 0.46
  assert.deepEqual([sanitize({ ...played, bpm: 130 }).bpmLimit, sanitize({ ...played, bpm: 61 }).bpmLimit], [140, 80]);
  // Ohne eine bewertete Runde: wie neu, Grenze 60 und Tempo 50 (auch wenn schon eine Grenze gespeichert ist)
  assert.deepEqual([sanitize({ bpm: 180 }).bpmLimit, sanitize({ bpm: 180 }).bpm], [60, 50]);
  assert.deepEqual([sanitize({ bpm: 160, bpmLimit: 160, unlock: 2 }).bpmLimit, sanitize({ bpm: 160, bpmLimit: 160, unlock: 2 }).bpm, sanitize({ bpm: 160, bpmLimit: 160, unlock: 2 }).unlock], [60, 50, 0]);
  assert.deepEqual([sanitize({ bpm: 56 }).bpmLimit, sanitize({ bpm: 56 }).bpm], [60, 56]); // wer unter der Grenze blieb, behält sein Tempo
  assert.deepEqual([sanitize({ ...played, bpm: 160, bpmLimit: 160 }).bpmLimit, sanitize({ ...played, bpm: 160, bpmLimit: 160 }).bpm], [160, 160]);
  assert.deepEqual([sanitize({ bpm: 90, bpmLimit: 60 }).bpm, sanitize({ bpm: 90, bpmLimit: 60 }).bpmLimit], [60, 60]); // über der Grenze
  assert.equal(sanitize({ bpmLimit: 70, bpm: 40 }).bpmLimit, 60); // keine Stufe: neu bestimmt
  assert.equal(sanitize({ bpmLimit: 200 }).bpmLimit, 60);
  assert.equal(sanitize({ unlock: 7 }).unlock, 2);
});

test('Speichern meldet Erfolg und Fehlschlag', async () => {
  const { save, onSaveFail, storageState } = await import('../public/js/store.js');
  const data = {};
  globalThis.localStorage = { setItem: (k, v) => { data[k] = v; }, getItem: (k) => (k in data ? data[k] : null), removeItem: (k) => { delete data[k]; } };
  let failed = null;
  onSaveFail((err) => { failed = err; });
  assert.equal(storageState(), 'ok');
  assert.equal(save({ bpm: 52 }), true);
  assert.equal(JSON.parse(data['rhythmus-puzzle.v1']).bpm, 52);
  assert.equal(failed, null);
  // Der Browser wirft beim Schreiben
  globalThis.localStorage.setItem = () => { const e = new Error('voll'); e.name = 'QuotaExceededError'; throw e; };
  assert.equal(save({ bpm: 48 }), false);
  assert.equal(failed.name, 'QuotaExceededError');
  assert.equal(storageState(), 'QuotaExceededError');
  // Der Browser nimmt den Wert stillschweigend nicht an
  failed = null;
  globalThis.localStorage.setItem = () => {};
  assert.equal(save({ bpm: 44 }), false);
  assert.ok(failed);
  assert.equal(storageState(), 'nimmt nichts an');
  delete globalThis.localStorage;
  onSaveFail(null);
});

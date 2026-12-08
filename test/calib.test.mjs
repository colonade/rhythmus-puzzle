// Aufruf: node --test test/calib.test.mjs
// Prüft die Auswertung der Messungen (public/js/calib.js) und die Prüfung gespeicherter Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { uncertainty, learnedLoudness, routeChanged, lockedCluster } from '../public/js/calib.js';
import { median } from '../public/js/judge.js';
import { sanitize } from '../public/js/store.js';

let seed = 7;
function rand() { // fester Zufall, gleichverteilt in [−1, 1)
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return (seed / 4294967296) * 2 - 1;
}
function gauss() { // Normalverteilung mit Standardabweichung 1
  let s = 0;
  for (let i = 0; i < 12; i++) s += (rand() + 1) / 2;
  return s - 6;
}

const BEAT = 60 / 72;
const T_RUN = 3;

// Schläge mit festem Versatz und zufälliger Streuung (Standardabweichung sd, in s)
function hits(offset, sd, n = 32) {
  return Array.from({ length: n }, (_, i) => T_RUN + i * BEAT + offset + sd * gauss());
}

test('Genauigkeit: die angegebene Spanne enthält den wahren Wert in etwa 95 % der Fälle', () => {
  seed = 11;
  let inside = 0;
  const runs = 400;
  for (let k = 0; k < runs; k++) {
    const v = Array.from({ length: 16 }, () => 50 + 8 * gauss());
    const m = median(v);
    const scatter = v.reduce((a, x) => a + Math.abs(x - m), 0) / v.length;
    if (Math.abs(m - 50) <= uncertainty(scatter, v.length)) inside++;
  }
  assert.ok(inside / runs > 0.88 && inside / runs < 0.995, Math.round((100 * inside) / runs) + ' % innerhalb');
});

test('Lautstärke lernen: aus genug Tönen, Geräusche fallen weg', () => {
  assert.equal(learnedLoudness([0.05, 0.05]), null);
  const v = learnedLoudness([0.05, 0.052, 0.048, 0.05, 0.003, 0.051, 0.049, 0.002, 0.05, 0.05]);
  assert.ok(v > 0.048 && v < 0.052, String(v));
});

test('Tonweg: Wechsel auf Bluetooth, andere Abtastrate oder anderes Mikrofon wird erkannt', () => {
  const cal = { rate: 48000, base: 10, out: 40, mic: 'a' };
  assert.equal(routeChanged(cal, { rate: 48000, base: 10, out: 45, mic: 'a' }), null);
  assert.match(routeChanged(cal, { rate: 48000, base: 10, out: 220, mic: 'a' }), /Tonverzögerung/);
  assert.match(routeChanged(cal, { rate: 44100, base: 10, out: 40 }), /Abtastrate/);
  assert.match(routeChanged(cal, { rate: 48000, base: 10, out: 40, mic: 'b' }), /Mikrofon/);
  assert.equal(routeChanged(null, cal), null, 'ohne gespeicherten Tonweg keine Warnung');
});

test('Genauigkeit: wächst mit der Streuung und sinkt mit der Zahl der Schläge', () => {
  assert.ok(uncertainty(20, 32) > uncertainty(10, 32));
  assert.ok(uncertainty(20, 16) > uncertainty(20, 32));
  assert.equal(uncertainty(0, 32), 1);
  assert.equal(uncertainty(10, 0), null);
});

test('Gespeicherte Daten: unsinnige Werte werden nicht als Kalibrierung oder Ergebnis übernommen', () => {
  const s = sanitize({
    format: 3, micKind: 'hell',
    cal: { tap: '', mic: false },
    calUnc: { tap: 4, mic: 'x' },
    calRoute: { tap: { rate: 48000, out: 40, evil: '<b>' }, mic: 5 },
    stats: { 1000: { total: 2, ok: 9, n: 3.6, sumAbs: 10, best: 1e308 } },
    heard: { 1010: { total: 3, ok: 7 } },
  });
  assert.equal(s.cal.tap, null, 'leerer Text ist keine Kalibrierung');
  assert.equal(s.cal.mic, null, 'false ist keine Kalibrierung');
  assert.equal(s.calUnc.tap, null, 'ohne Kalibrierung keine Genauigkeit');
  assert.deepEqual(s.stats['1000'], { total: 2, ok: 2, n: 2, sumAbs: 10, best: 200 });
  assert.deepEqual(s.heard['1010'], { total: 3, ok: 3 });
  const t = sanitize({ format: 3, micKind: 'hell', cal: { tap: 12, mic: 30 }, calUnc: { tap: 4 }, calRoute: { tap: { rate: 48000, out: 40, evil: '<b>' } } });
  assert.equal(t.cal.tap, 12);
  assert.equal(t.calUnc.tap, 4);
  assert.deepEqual(t.calRoute.tap, { rate: 48000, out: 40 });
});

test('Gespeicherte Daten: Bass-Kalibrierung aus 0.20 und älter gilt nicht mehr', () => {
  const old = sanitize({ format: 3, micKind: 'bass', micRise: 0.05, cal: { tap: 20, mic: 80 }, calUnc: { mic: 5 }, calHand: { mic: 10 } });
  assert.equal(old.cal.mic, null, 'ohne Tonweg: vor 0.21 gespielt');
  assert.equal(old.calUnc.mic, null);
  assert.equal(old.calHand.mic, 0);
  assert.equal(old.cal.tap, 20, 'Tippen bleibt');
  const auto = sanitize({ format: 3, micKind: 'bass', micAuto: true, cal: { mic: 80 } });
  assert.equal(auto.cal.mic, 80, 'ohne Spielen gemessen hängt nicht von der Bass-Erkennung ab');
  const hell = sanitize({ format: 3, micKind: 'hell', cal: { mic: 80 } });
  assert.equal(hell.cal.mic, 80, 'Klatschen wurde nicht geändert');
  const now = sanitize({ format: 3, micKind: 'bass', micRise: 0.05, cal: { mic: 80 }, calRoute: { mic: { rate: 48000, bpm: 90 } } });
  assert.equal(now.cal.mic, 80);
  assert.deepEqual(now.calRoute.mic, { rate: 48000, bpm: 90 });
});

test('Tonweg: Wechsel der Tipp-Zeitquelle wird gemeldet, unbekannte nicht', () => {
  assert.match(routeChanged({ rate: 48000, stamp: 'b' }, { rate: 48000, stamp: 'p' }), /Programm/);
  assert.equal(routeChanged({ rate: 48000, stamp: 'b' }, { rate: 48000 }), null, 'noch nicht bekannt');
  assert.equal(routeChanged({ rate: 48000, bpm: 72 }, { rate: 48000 }), null, 'Tempo ist kein Tonweg');
  const t = sanitize({ format: 3, cal: { tap: 12 }, calRoute: { tap: { rate: 48000, stamp: 'x', bpm: 900 } } });
  assert.deepEqual(t.calRoute.tap, { rate: 48000 });
});

test('Tippen messen: Abstand von Tipp und Klopfen, Fremdgeräusche und fehlende Klopfer', async () => {
  const { evaluateKnock, KNOCK_N, KNOCK_MIN } = await import('../public/js/calib.js');
  seed = 31;
  const taps = [];
  const knocks = [];
  let t = 2;
  for (let i = 0; i < KNOCK_N; i++) {
    t += 0.35 + Math.abs(gauss()) * 0.2; // unregelmäßig, etwa zweimal pro Sekunde
    const phys = t;
    taps.push(phys + 0.045 + 0.003 * gauss()); // Bildschirm meldet 45 ms später
    if (i !== 4) knocks.push(phys + 0.025 + 0.001 * gauss()); // Mikrofon hört es 25 ms später; einmal zu leise
  }
  knocks.push(taps[7] + 0.12, 1.0, taps[10] - 0.2); // Geräusche dazwischen
  knocks.sort((a, b) => a - b);
  const r = evaluateKnock(taps, knocks);
  assert.equal(r.ok, true);
  assert.ok(Math.abs(r.diff - 20) < 2, 'Abstand ' + r.diff);
  assert.equal(r.n, KNOCK_N - 1);
  assert.equal(r.pairs.filter((p) => p.knock === null).length, 1);
  assert.ok(r.unc >= 1 && r.unc <= 4, 'Genauigkeit ' + r.unc);
  // Klopfen vor der Meldung des Tipps ist der Normalfall, das Gegenteil geht auch
  const late = evaluateKnock(taps, taps.map((x) => x + 0.03));
  assert.equal(late.ok, true);
  assert.ok(Math.abs(late.diff + 30) < 0.5);
  // nichts gehört / zu wenig
  assert.equal(evaluateKnock(taps, []).reason, 'nichts');
  assert.equal(evaluateKnock(taps, knocks.slice(0, KNOCK_MIN - 3)).reason, 'wenige');
  // stark streuend
  const wild = evaluateKnock(taps, taps.map((x) => x - 0.02 + 0.02 * gauss()));
  assert.equal(wild.ok, false);
});

test('Mitgehörter Klick der App: auf die Millisekunde gleich, Klatschen und gute Spieler nicht', () => {
  seed = 41;
  // wie im Mitschnitt vom Handy: Klick bei +124,5 ms (±0,3), Klatschen um 0 mit ±40 ms
  const offs = [];
  for (let k = 0; k < 32; k++) {
    offs.push({ d: 0.1245 + 0.0003 * gauss(), k });
    offs.push({ d: 0.04 * gauss(), k });
  }
  const c = lockedCluster(offs, 32);
  assert.ok(c, 'Klick nicht erkannt');
  assert.ok(Math.abs(c.at - 0.1245) < 0.0005, String(c.at));
  assert.equal(c.count, 32);
  // ein guter Spieler allein (±10 ms) gilt nicht als Klick, Klatschen allein auch nicht
  seed = 42;
  assert.equal(lockedCluster(hits(0.03, 0.01).map((t, k) => ({ d: t - T_RUN - k * BEAT, k })), 32), null);
  assert.equal(lockedCluster(offs.filter((o) => Math.abs(o.d - 0.1245) > 0.01), 32), null);
  // früh in der Runde: vier Klicks reichen
  assert.ok(lockedCluster(offs.filter((o) => o.k < 4), 4));
});

test('Tonweg: Wechsel der Puffer-Einstellung wird gemeldet und gespeichert', () => {
  assert.match(routeChanged({ rate: 48000, hint: 'playback' }, { rate: 48000, hint: 0.03 }), /Puffer playback → 0,03 s/);
  assert.equal(routeChanged({ rate: 48000, hint: 0.03 }, { rate: 48000, hint: 0.03 }), null);
  assert.equal(routeChanged({ rate: 48000 }, { rate: 48000, hint: 0.03 }), null, 'ältere Messung ohne Angabe');
  const s = sanitize({ format: 3, micKind: 'bass', cal: { tap: 50, mic: 120 }, micAuto: true, calRoute: { tap: { rate: 48000, hint: 0.03 }, mic: { rate: 48000, hint: 'playback' } } });
  assert.equal(s.calRoute.tap.hint, 0.03);
  assert.equal(s.calRoute.mic.hint, 'playback');
  assert.equal(sanitize({ format: 3, cal: { tap: 50 }, calRoute: { tap: { rate: 48000, hint: 'schnell' } } }).calRoute.tap.hint, undefined);
  assert.equal(sanitize({ format: 3, cover: true }).cover, true);
  assert.equal(sanitize({ format: 3 }).cover, false);
});

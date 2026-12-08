// Aufruf: node --test test/calib.test.mjs
// Prüft die Auswertung der Kalibrierung (public/js/calib.js) und die Prüfung gespeicherter Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAL_BARS, CAL_MIN, CAL_REJECT, LOOP_N, LOOP_MIN, loopPings, uncertainty, selectHits,
  evaluatePlayed, evaluateLoop, learnedLoudness, routeChanged, calBpm,
} from '../public/js/calib.js';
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

// 32 Schläge mit festem Versatz und zufälliger Streuung (Standardabweichung sd, in s)
function hits(offset, sd, n = CAL_BARS * 4) {
  return Array.from({ length: n }, (_, i) => T_RUN + i * BEAT + offset + sd * gauss());
}

test('Kalibrierung: findet den Versatz und gibt an, wie genau er ist', () => {
  seed = 7;
  const r = evaluatePlayed(hits(0.08, 0.015), T_RUN, BEAT);
  assert.equal(r.ok, true);
  assert.ok(Math.abs(r.offset - 80) <= 8, 'Versatz ' + r.offset);
  assert.ok(r.unc >= 2 && r.unc <= 12, 'Genauigkeit ±' + r.unc);
  assert.equal(r.n, 32);
});

test('Kalibrierung: die angegebene Genauigkeit stimmt in etwa 95 % der Fälle', () => {
  seed = 11;
  let inside = 0;
  const runs = 400;
  for (let k = 0; k < runs; k++) {
    const r = evaluatePlayed(hits(0.05, 0.02), T_RUN, BEAT);
    if (Math.abs(r.offset - 50) <= r.unc) inside++;
  }
  assert.ok(inside / runs > 0.88 && inside / runs < 0.995, Math.round((100 * inside) / runs) + ' % innerhalb');
});

test('Kalibrierung: zu wenige oder zu stark streuende Schläge werden nicht gespeichert', () => {
  seed = 3;
  assert.equal(evaluatePlayed(hits(0.05, 0.01, CAL_MIN - 1), T_RUN, BEAT).reason, 'wenige');
  const wild = evaluatePlayed(hits(0.05, 0.07), T_RUN, BEAT);
  assert.equal(wild.ok, false);
  assert.equal(wild.reason, 'streuung');
  assert.ok(wild.scatter > CAL_REJECT);
  const shaky = evaluatePlayed(hits(0.05, 0.03), T_RUN, BEAT);
  assert.equal(shaky.ok, true);
  assert.equal(shaky.warn, true, 'ungenau, aber gespeichert');
});

test('Kalibrierung: großer Versatz über einen halben Schlag wird richtig zugeordnet', () => {
  seed = 5;
  const r = evaluatePlayed(hits(0.55, 0.01), T_RUN, BEAT);
  assert.equal(r.ok, true);
  assert.ok(Math.abs(r.offset - 550) <= 6, 'Versatz ' + r.offset);
});

test('Kalibrierung: zwei Ereignisse zu einem Klick zählen einmal, das nähere zählt', () => {
  seed = 21;
  const base = hits(0.06, 0.012);
  // Nachschwingen 150 ms nach jedem zweiten Anschlag, dazu ein Doppeltipp
  const all = base.concat(base.filter((_, i) => i % 2 === 0).map((t) => t + 0.15), [base[5] + 0.03]).sort((a, b) => a - b);
  const r = evaluatePlayed(all, T_RUN, BEAT, CAL_BARS * 4);
  assert.equal(r.ok, true);
  assert.equal(r.n, 32, 'ein Wert je Klick');
  assert.equal(r.dupes, all.length - 32);
  assert.ok(Math.abs(r.offset - 60) <= 6, 'Versatz ' + r.offset);
  // Anschläge nach dem letzten gewerteten Klick zählen nicht
  const late = evaluatePlayed(base.concat([T_RUN + 32 * BEAT + 0.06]), T_RUN, BEAT, 32);
  assert.equal(late.n, 32);
});

test('Kalibrierung: früh gespielte Schläge werden nicht auf den nächsten Klick gefaltet', () => {
  seed = 8;
  const r = evaluatePlayed(hits(-0.09, 0.025), T_RUN, BEAT, 32);
  assert.equal(r.ok, true);
  assert.ok(Math.abs(r.offset + 90) <= 10, 'Versatz ' + r.offset);
  assert.ok(Math.min(...r.devs) < -120, 'auch Schläge früher als −120 ms bleiben beim richtigen Klick');
  assert.ok(Math.max(...r.devs) < 100);
});

test('Kalibrierung: Genauigkeit stimmt auch, wenn Schläge dem vorigen folgen', () => {
  seed = 13;
  let inside = 0;
  let plain = 0;
  const runs = 400;
  for (let k = 0; k < runs; k++) {
    let e = 0;
    const list = [];
    for (let i = 0; i < 32; i++) {
      e = 0.7 * e + Math.sqrt(1 - 0.49) * 0.015 * gauss(); // wer hinten liegt, bleibt eine Weile hinten
      list.push(T_RUN + i * BEAT + 0.05 + e);
    }
    const r = evaluatePlayed(list, T_RUN, BEAT, 32);
    if (Math.abs(r.offset - 50) <= r.unc) inside++;
    if (Math.abs(r.offset - 50) <= uncertainty(r.scatter, r.n)) plain++;
  }
  assert.ok(inside / runs > 0.86, Math.round((100 * inside) / runs) + ' % innerhalb');
  assert.ok(plain < inside, 'ohne Berücksichtigung wäre die Angabe zu optimistisch');
});

test('Kalibrierung: Tempo folgt dem Übe-Tempo in Grenzen', () => {
  assert.equal(calBpm(90), 90);
  assert.equal(calBpm(160), 100);
  assert.equal(calBpm(30), 50);
  assert.equal(calBpm(undefined), 72);
});

test('Kalibrierung Bass: leise Geräusche zwischen den Tönen zählen nicht', () => {
  const notes = [];
  for (let i = 0; i < 32; i++) notes.push({ t: T_RUN + i * BEAT, level: 0.05 });
  notes.push({ t: T_RUN + 0.3, level: 0.004 }, { t: T_RUN + 5.1, level: 0.006 }); // Griffgeräusche
  notes.push({ t: T_RUN - 2, level: 0.05 }); // im Einzählen
  const sel = selectHits(notes, T_RUN, T_RUN + 32 * BEAT, true);
  assert.equal(sel.kept.length, 32);
  assert.equal(sel.dropped.length, 2);
  // Klatschen: nichts wird nach Lautstärke aussortiert
  assert.equal(selectHits(notes, T_RUN, T_RUN + 32 * BEAT, false).kept.length, 34);
});

test('Messen ohne Spielen: normale Verzögerung, mit Nachhall', () => {
  const pings = loopPings();
  assert.equal(pings.length, LOOP_N);
  const heard = [];
  for (const p of pings) heard.push(p + 0.137, p + 0.158, p + 0.197); // direkt, dann zwei Echos
  const r = evaluateLoop(heard);
  assert.equal(r.ok, true);
  assert.equal(r.offset, 137);
  assert.equal(r.n, LOOP_N);
});

test('Messen ohne Spielen: große Verzögerung (Bluetooth) wird nicht um einen Abstand verkürzt', () => {
  for (const delay of [0.38, 0.5, 0.72, 0.95]) {
    const heard = loopPings().map((p) => p + delay);
    const r = evaluateLoop(heard);
    assert.equal(r.ok, true, delay + ' s');
    assert.equal(r.offset, Math.round(delay * 1000), delay + ' s');
  }
});

test('Messen ohne Spielen: zu wenige gehörte Töne, nichts gehört, Störgeräusch vorher', () => {
  const pings = loopPings();
  assert.equal(evaluateLoop(pings.slice(0, LOOP_MIN - 1).map((p) => p + 0.1)).reason, 'wenige');
  assert.equal(evaluateLoop([]).reason, 'nichts');
  // ein Geräusch vor dem ersten Ton stört nicht
  const heard = [-0.5, ...pings.map((p) => p + 0.12)];
  assert.equal(evaluateLoop(heard).offset, 120);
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

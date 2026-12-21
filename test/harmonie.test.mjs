import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEMS, OPEN, MAXF, INT, N, nm, tr, sigText, midiAt, earSeq, fresh, grade, counts, buildRound, setGerman } from '../public/harmonie/theorie.js';

const item = (id) => ITEMS.find((it) => it.id === id);

test('Jede Aufgabe hat eine eigene Kennung, alle Themen und Abfragearten sind besetzt', () => {
  assert.equal(new Set(ITEMS.map((it) => it.id)).size, ITEMS.length);
  for (const theme of ['iv', 'ch', 'sc', 'ky']) for (const mode of ['card', 'fret', 'ear']) {
    assert.ok(ITEMS.some((it) => it.theme === theme && it.mode === mode), theme + '/' + mode);
  }
});

test('Jede Aufgabe lässt sich in beiden Schreibweisen oft erzeugen und ist spielbar', () => {
  for (const german of [false, true]) {
    setGerman(german);
    for (const it of ITEMS) for (let i = 0; i < 60; i++) {
      const q = it.gen();
      const text = JSON.stringify(q) + it.label();
      assert.doesNotMatch(text, /undefined|NaN|♭♭♭|♯♯/, it.id);
      if (it.mode === 'card') assert.ok(q.q && q.a, it.id);
      if (it.mode === 'fret') {
        if (q.root) assert.ok(q.root.s >= 0 && q.root.s < 2 && q.root.f >= 0 && q.root.f < 12, it.id);
        if (q.exact != null) {
          assert.ok(q.exact <= OPEN[3] + MAXF, it.id + ': liegt auf dem Griffbrett');
          assert.ok(q.names[q.exact % 12], it.id);
          assert.doesNotMatch(q.names[q.exact % 12], /^(?:[BHE]♯|[CF]♭)$/, it.id + ': sperriger Tonname');
        } else if (q.ordered) {
          assert.ok(q.ordered.length === 3 && q.ordered.every((p) => q.names[p]), it.id);
        } else {
          const rootPc = midiAt(q.root.s, q.root.f) % 12;
          assert.ok(q.pcs.length >= 2 && !q.pcs.includes(rootPc) && q.pcs.every((p) => q.names[p]), it.id);
        }
      }
      if (it.mode === 'ear') {
        assert.ok(q.opts.some((o) => o.key === q.correct), it.id);
        for (const o of q.opts) {
          const ev = earSeq(q.kind, o.key, q.root);
          assert.ok(ev.length && ev.every((e) => e.m.every((m) => Number.isFinite(m) && m >= 40 && m <= 90)), it.id + ' ' + o.key);
        }
      }
    }
  }
  setGerman(false);
});

test('Töne werden richtig buchstabiert', () => {
  setGerman(false);
  assert.equal(nm(tr(N(2, 0), '3')), 'G♯'); // große Terz über E
  assert.equal(nm(tr(N(6, -1), 'b7')), 'A♭'); // kleine Septime über B♭
  assert.equal(sigText(3), '3 ♯:  F♯ C♯ G♯');
  assert.equal(item('ky:Eb:sig').gen().a, '3 ♭:  B♭ E♭ A♭');
  assert.equal(item('ky:A:rel').gen().a, 'F♯-Moll');
  assert.equal(item('ky:Bb:251').gen().a, 'Cm7  –  F7  –  B♭maj7');
  assert.equal(item('st:6:typ').gen().a, 'm7♭5  ·  Lokrisch');
});

test('Deutsche Schreibweise: H und B', () => {
  setGerman(true);
  assert.equal(item('ky:B:sig').label(), 'H-Dur');
  assert.equal(item('ky:Bb:251').gen().a, 'Cm7  –  F7  –  Bmaj7');
  setGerman(false);
});

test('Wiederholungsplan: Aufstieg nur am fälligen Tag, Fehler führen zurück', () => {
  let st = grade(undefined, true, false, 100);
  assert.deepEqual([st.f, st.due], [2, 102], 'beim ersten Versuch gewusst: Fach 2');
  st = grade(st, true, false, 100);
  assert.equal(st.f, 2, 'am selben Tag kein Aufstieg');
  st = grade(st, true, false, 102);
  assert.deepEqual([st.f, st.due], [3, 102 + INT[3]]);
  st = grade(st, false, false, 106);
  assert.deepEqual([st.f, st.due], [1, 106], 'Fehler: zwei Fächer zurück, bleibt fällig');
  st = grade(st, true, true, 106);
  assert.deepEqual([st.f, st.due], [1, 107], 'in der Runde nachgeholt: morgen wieder');
  let neu = grade(undefined, false, false, 5);
  neu = grade(neu, true, true, 5);
  assert.deepEqual([neu.f, neu.due], [1, 6]);
  for (let i = 0; i < 12; i++) st = grade(st, true, false, st.due);
  assert.equal(st.f, 5, 'höchstens Fach 5');
});

test('Eine Runde nimmt zuerst Fälliges und füllt mit Neuem auf', () => {
  const S = fresh();
  assert.equal(buildRound(S, false, 100).length, 10);
  const due = ITEMS.slice(0, 4);
  for (const it of due) S.items[it.id] = { f: 1, due: 99, n: 1, ok: 1 };
  S.items[ITEMS[4].id] = { f: 3, due: 104, n: 2, ok: 2 }; // noch nicht fällig
  const round = buildRound(S, false, 100);
  assert.equal(round.length, 10);
  for (const it of due) assert.ok(round.includes(it), it.id);
  assert.ok(!round.includes(ITEMS[4]));
  const c = counts(S, 100);
  assert.deepEqual([c.due, c.neu, c.nextDue], [4, ITEMS.length - 5, 4]);
});

test('Nur gewählte Themen und Abfragearten kommen vor; ohne Fälliges und Neues bleibt die Runde leer', () => {
  const S = fresh();
  S.opt.themes = { iv: 1, ch: 0, sc: 0, ky: 0 };
  S.opt.modes = { card: 0, fret: 0, ear: 1 };
  const round = buildRound(S, false, 100);
  assert.ok(round.length && round.every((it) => it.theme === 'iv' && it.mode === 'ear'));
  for (const it of ITEMS) S.items[it.id] = { f: 2, due: 200, n: 1, ok: 1 };
  assert.equal(buildRound(S, false, 100).length, 0);
  assert.equal(buildRound(S, true, 100).length, 10, 'frei üben geht immer');
});

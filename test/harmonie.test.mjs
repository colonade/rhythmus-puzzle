import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEMS, NW, NL, posText, pool, INSTR, setInstr, instr, migrate, SC, OPEN, MAXF, INT, N, nm, tr, sigText, keyName, twin, ivName, midiAt, earSeq, fresh, grade, counts, buildRound, isOpen, activeSet, HARD_MAX, ACTIVE } from '../public/harmonie/theorie.js';

// Kadenzen sind je EINE Aufgabe mit zufälliger Tonart. Für Prüfungen in einer bestimmten Tonart nimmt item() auch die
// Schreibweise 'ky:C:251' oder 'mk:A:1451f' und zieht so lange, bis diese Tonart kommt.
const item = (id) => {
  const m = /^(ky|mk):([A-G])([sb]?):(251|1451|1625|q4|6251|36251|2514)(f?)$/.exec(id);
  if (!m) return ITEMS.find((it) => it.id === id);
  const it = ITEMS.find((x) => x.id === 'kd:' + (m[1] === 'mk' ? 'm' : '') + m[4] + m[5]);
  const key = ' in ' + m[2] + (m[3] === 's' ? '♯' : m[3] === 'b' ? '♭' : '') + (m[1] === 'mk' ? '-Moll' : '-Dur');
  return { ...it, gen: () => { for (let i = 0; i < 5000; i++) { const g = it.gen(); if ((g.q || g.prompt).includes(key)) return g; } throw new Error('Tonart kommt nicht vor: ' + id); } };
};

test('Jede Aufgabe hat eine eigene Kennung, alle Themen und Abfragearten sind besetzt', () => {
  assert.equal(new Set(ITEMS.map((it) => it.id)).size, ITEMS.length);
  for (const theme of ['iv', 'ch', 'sc', 'ky']) for (const mode of ['card', 'fret', 'ear']) {
    assert.ok(ITEMS.some((it) => it.theme === theme && it.mode === mode), theme + '/' + mode);
  }
});

test('Jede Aufgabe lässt sich oft erzeugen und ist spielbar', () => {
  try {
    for (const it of ITEMS) for (let i = 0; i < 60; i++) {
      setInstr(it.instr || 'bass'); // Notenlesen gehört zu einem Instrument
      const q = it.gen();
      const text = JSON.stringify(q) + it.label();
      assert.doesNotMatch(text, /undefined|NaN|♭♭♭|♯♯|  /, it.id);
      assert.doesNotMatch(text, /\b1 Halbtonschritte/, it.id);
      assert.doesNotMatch(text.replace(/Harmonisch/g, ''), /(?<![A-Za-zäöüÄÖÜ])H(?![a-zäöü])/, it.id + ': ein H wird nie geschrieben');
      if (it.mode === 'card') assert.ok(q.q && q.a, it.id);
      if (it.mode === 'fret') {
        if (q.root) assert.ok(q.root.s >= 0 && q.root.s < 2 && q.root.f >= 0 && q.root.f < 12, it.id);
        if (q.exact != null) {
          assert.ok(q.exact >= INSTR[it.instr || 'bass'].open[0] && q.exact <= INSTR[it.instr || 'bass'].open.at(-1) + MAXF, it.id + ': liegt auf dem Griffbrett');
          assert.ok(q.names[q.exact % 12], it.id);
          assert.doesNotMatch(q.names[q.exact % 12], /^(?:[BHE]♯|[CF]♭)$/, it.id + ': sperriger Tonname');
        } else if (q.ordered) {
          assert.ok(q.ordered.length >= 2 && q.ordered.every((p) => q.names[p]), it.id);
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
  } finally { setInstr('bass'); } // auch nach einem Fehlschlag: spätere Tests rechnen mit Bass
});

test('Töne werden richtig buchstabiert', () => {
  assert.equal(nm(tr(N(2, 0), '3')), 'G♯'); // große Terz über E
  assert.equal(nm(tr(N(6, -1), 'b7')), 'A♭'); // kleine Septime über B♭
  assert.equal(sigText(3), '3 ♯: F♯ C♯ G♯');
  assert.equal(item('ky:Eb:sig').gen().a, '3 ♭: B♭ E♭ A♭');
  assert.equal(item('ky:A:rel').gen().a, 'F♯-Moll');
  assert.equal(item('ky:Bb:251').gen().a, 'Cm7 – F7 – B♭maj7');
  assert.equal(item('ky:Bb:251').gen().x, 'Passende Tonleitern: C-Dorisch – F-Mixolydisch – B♭-Ionisch');
  assert.match(item('ky:Fs:q4').gen().x, /deshalb E♯ und nicht F\.$/);
  assert.match(item('ky:Db:1451').gen().x, /deshalb G♭ und nicht F♯\.$/);
  assert.equal(item('st:6:typ').gen().a, 'm7/♭5 · Lokrisch');
});

test('Notennamen international: B und B♭; bei der Tonart auf B steht ein klärender Zusatz', () => {
  assert.equal(keyName(N(6, 0), false), 'B-Dur');
  assert.equal(keyName(N(6, 0), true), 'B-Moll');
  assert.equal(keyName(N(6, -1), false), 'B♭-Dur');
  assert.equal(item('ky:B:sig').label(), 'B-Dur');
  assert.equal(item('ky:D:rel').gen().a, 'B-Moll (Grundton B, nicht B♭)');
  assert.equal(item('ky:B:sig').gen().q, 'Wie viele und welche Vorzeichen hat B-Dur (Grundton B, nicht B♭)?');
  assert.equal(item('ky:Bb:sig').gen().q, 'Wie viele und welche Vorzeichen hat B♭-Dur?');
  assert.equal(item('ky:Db:rel').gen().a, 'B♭-Moll');
  assert.equal(item('ky:F:sig').gen().a, '1 ♭: B♭');
});

test('Akkorde: vier Basis-Dreiklänge, sieben Haupt-Vierklänge', () => {
  const ids = ITEMS.filter((it) => it.id.endsWith(':form') && it.theme === 'ch').map((it) => it.id.split(':')[1]);
  assert.deepEqual(ids, ['maj', 'min', 'dim', 'aug', 'sus4', 'maj7s5', 'maj7', 'dom7', 'mmaj7', 'm7', 'm7b5', 'dim7', '6', 'm6']);
  assert.equal(item('ch:maj7s5:form').gen().a, '1 3 ♯5 maj7');
  assert.match(item('ch:maj7s5:tone').gen().q, /maj7\/♯5 \(übermäßiger Major-7-Akkord\)/);
  assert.match(item('ch:m7b5:tone').gen().q, /m7\/♭5 \(halbverminderter Septakkord\)/);
  assert.match(item('ch:dim:tone').gen().q, /^Aus welchen Tönen besteht der Akkord \S+° \(verminderter Dreiklang\)\? \(vom Grundton aufwärts\)$/);
  const ear = item('ch:maj7s5:ear').gen();
  assert.deepEqual(earSeq(ear.kind, ear.correct, 48).at(-1).m, [48, 52, 56, 59]);
});

test('Die Aufgabe sagt, was verlangt ist: Akkordart, Zahl der Töne, Oktave', () => {
  for (let i = 0; i < 20; i++) {
    assert.match(item('ch:min:fret').gen().prompt, /^Tippe die 2 übrigen Töne des Akkords \S+m \(Moll-Dreiklang\)\. Der Grundton \S+ ist markiert und muss nicht getippt werden\. Jeder Ton einmal; Oktave und Reihenfolge sind egal\.$/);
    assert.match(item('ch:dom7:fret').gen().prompt, /^Tippe die 3 übrigen Töne des Akkords \S+7 \(Dominantseptakkord\)/);
    assert.match(item('ch:min:tone').gen().q, /^Aus welchen Tönen besteht der Akkord \S+m \(Moll-Dreiklang\)\?/);
    assert.match(item('sc:dor:fret').gen().prompt, /^Tippe die 6 übrigen Töne der Tonleiter \S+-Dorisch\./);
    assert.match(item('sc:pmoll:fret').gen().prompt, /^Tippe die 4 übrigen Töne der Tonleiter \S+-Moll-Pentatonik\./);
    assert.match(item('iv:g7:fret').gen().prompt, /genau eine große Septime höher klingt.*genau diese Tonhöhe sein, nicht ihre Oktave/);
    assert.match(item('st:2:app').gen().q, /^Wie heißt der Vierklang auf der III\. Stufe von /);
    assert.match(item('ky:C:251f').gen().prompt, /^Tippe nacheinander die drei Grundtöne der Kadenz II–V–I in C-Dur: erst II, dann V, dann I\./);
  }
  // Der Hinweis zur Septime steht überall, wo eine Formel mit Septime gefragt oder gezeigt wird, und nur dort
  assert.match(item('sc:mix:name').gen().q, /1 2 3 4 5 6 7\? \(7 = kleine, maj7 = große Septime\)$/);
  assert.match(item('ch:dim7:form').gen().q, /\(7 = kleine, maj7 = große, °7 = verminderte Septime\)$/);
  assert.doesNotMatch(item('ch:maj:form').gen().q, /Septime/);
  assert.doesNotMatch(item('ch:6:form').gen().q, /Septime/);
  // Der Tritonus wird in beiden Schreibweisen gefragt
  const tt = new Set(Array.from({ length: 60 }, () => item('iv:tt:name').gen().a));
  assert.deepEqual([...tt].sort(), ['Tritonus (hier als verminderte Quinte, ♭5)', 'Tritonus (hier als übermäßige Quarte, ♯4)']);
  assert.equal(item('iv:k2:ton').gen().x.split('\n')[0], '1 Halbtonschritt · Kurzschreibweise ♭2');
  // Septimen wie im Akkordsymbol: 7 = kleine, maj7 = große, °7 = verminderte
  assert.equal(item('sc:ion:form').gen().a, '1 2 3 4 5 6 maj7');
  assert.equal(item('sc:mix:form').gen().a, '1 2 3 4 5 6 7');
  assert.equal(item('sc:hm:form').gen().a, '1 2 ♭3 4 5 ♭6 maj7');
  assert.equal(item('sc:ion:name').gen().q, 'Welche Tonleiter hat die Stufenformel 1 2 3 4 5 6 maj7? (7 = kleine, maj7 = große Septime)');
  assert.equal(item('ch:maj7:form').gen().a, '1 3 5 maj7');
  assert.equal(item('ch:dom7:form').gen().a, '1 3 5 7');
  assert.equal(item('ch:dim7:form').gen().a, '1 ♭3 ♭5 °7');
  assert.equal(item('iv:g7:ton').gen().x.split('\n')[0], '11 Halbtonschritte · Kurzschreibweise maj7 (anderswo 7)');
  assert.equal(item('iv:k7:ton').gen().x.split('\n')[0], '10 Halbtonschritte · Kurzschreibweise 7 (wie im Akkordsymbol; anderswo ♭7)');
  assert.match(item('iv:tt:ton').gen().x, /♯4 \(übermäßige Quarte\) oder ♭5 \(verminderte Quinte\)/);
  assert.equal(item('sc:pmoll:name').gen().a, 'Moll-Pentatonik (auch: pentatonisch Moll)');
  assert.equal(item('ky:G:cnt').gen().q, 'Welche Durtonart hat 1 ♯?');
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
  for (const it of due) S.items[it.id] = { f: 2, due: 99, n: 1, ok: 1, last: 97 };
  S.items[ITEMS[4].id] = { f: 3, due: 104, n: 2, ok: 2, last: 100 }; // noch nicht fällig
  const round = buildRound(S, false, 100);
  assert.equal(round.length, 10);
  for (const it of due) assert.ok(round.includes(it), it.id);
  assert.ok(!round.includes(ITEMS[4]));
  const c = counts(S, 100);
  assert.deepEqual([c.due, c.neu, c.nextDue], [4, pool(S).length - 5, 4]); // ohne die Notenlese-Aufgaben des anderen Instruments
});

test('Nur gewählte Themen und Abfragearten kommen vor; ohne Fälliges und Neues bleibt die Runde leer', () => {
  const S = fresh();
  S.opt.themes = { iv: 1, ch: 0, sc: 0, ky: 0 };
  S.opt.modes = { card: 0, fret: 0, ear: 1 };
  const round = buildRound(S, false, 100);
  assert.ok(round.length && round.every((it) => it.theme === 'iv' && it.mode === 'ear'));
  for (const it of ITEMS) S.items[it.id] = { f: 2, due: 200, n: 1, ok: 1, last: 99 };
  assert.equal(buildRound(S, false, 100).length, 0);
  assert.equal(buildRound(S, true, 100).length, 10, 'frei üben geht immer');
});

test('Was noch nicht sitzt, wird dosiert: höchstens drei pro Runde, immer dieselben, der Rest wartet', () => {
  const S = fresh();
  // 30 Aufgaben nicht gewusst, an verschiedenen Tagen zum ersten Mal gesehen
  const open = ITEMS.slice(0, 30);
  open.forEach((it, i) => { S.items[it.id] = { f: 0, due: 100, n: 1, ok: 0, t0: 90 + (i % 10), last: 100 }; });
  const act = activeSet(S);
  assert.equal(act.size, ACTIVE);
  for (let k = 0; k < 20; k++) {
    const round = buildRound(S, false, 100);
    const hard = round.filter((it) => isOpen(S.items[it.id]));
    assert.equal(round.length, 10);
    assert.equal(hard.length, HARD_MAX, 'nie mehr als drei');
    assert.ok(hard.every((it) => act.has(it.id)), 'nur aus dem, was in Arbeit ist');
    assert.equal(round.filter((it) => !S.items[it.id]).length, 10 - HARD_MAX, 'der Rest ist neu');
  }
  const c = counts(S, 100);
  assert.deepEqual([c.open, c.parked, c.openDue, c.due], [30, 30 - ACTIVE, 30, 0], '„fällig" zählt nur Wiederholungen von Gekonntem');

  // Sitzt eine Aufgabe (Fach 2), rückt die nächste nach
  const first = [...act][0];
  S.items[first] = { ...S.items[first], f: 2, due: 102 };
  const act2 = activeSet(S);
  assert.equal(act2.size, ACTIVE);
  assert.ok(!act2.has(first));
  assert.equal([...act2].filter((id) => !act.has(id)).length, 1);
});

test('Ist nichts Neues mehr da, wird mit Bekanntem aufgefüllt statt nur Ungelerntes zu fragen', () => {
  const S = fresh();
  ITEMS.forEach((it, i) => { S.items[it.id] = i < 20
    ? { f: 0, due: 100, n: 2, ok: 0, t0: 95, last: 100 }
    : { f: 3, due: 150, n: 3, ok: 3, t0: 90, last: 60 + (i % 30) }; });
  const round = buildRound(S, false, 100);
  assert.equal(round.length, 10);
  assert.equal(round.filter((it) => isOpen(S.items[it.id])).length, HARD_MAX);
  assert.equal(round.filter((it) => S.items[it.id].f >= 2).length, 10 - HARD_MAX);
  // Auffrischen zählt nicht als fälliger Erfolg: das Fach bleibt
  const known = round.find((it) => S.items[it.id].f >= 2);
  assert.equal(grade(S.items[known.id], true, false, 100).f, 3);
});

test('Sind die sechs in Arbeit heute schon gelungen, rücken Wartende nach, höchstens drei pro Runde', () => {
  const S = fresh();
  ITEMS.forEach((it, i) => { S.items[it.id] = i < 20
    ? { f: i < 6 ? 1 : 0, due: i < 6 ? 101 : 100, n: 2, ok: 0, t0: i < 6 ? 90 : 95, o: 1000 + i, last: 100 }
    : { f: 3, due: 150, n: 3, ok: 3, t0: 90, last: 80 }; });
  const round = buildRound(S, false, 100), hard = round.filter((it) => isOpen(S.items[it.id]));
  assert.equal(round.length, 10);
  assert.deepEqual(hard.map((it) => it.id).sort(), ITEMS.slice(6, 9).map((it) => it.id).sort(), 'die drei, die am längsten warten');
  assert.equal(round.filter((it) => S.items[it.id].f >= 2).length, 7, 'der Rest ist Auffrischen');
  // am nächsten Tag haben die sechs in Arbeit wieder Vorrang
  const next = buildRound(S, false, 101).filter((it) => isOpen(S.items[it.id]));
  assert.ok(next.length === HARD_MAX && next.every((it) => ITEMS.indexOf(it) < 6));
});

test('Wartet schon viel Ungelerntes, kommt nur wenig Neues dazu', () => {
  const S = fresh();
  ITEMS.forEach((it, i) => {
    if (i < 20) S.items[it.id] = { f: 0, due: 100, n: 1, ok: 0, t0: 95, last: 100 }; // 6 in Arbeit, 14 warten
    else if (i < 120) S.items[it.id] = { f: 3, due: 150, n: 3, ok: 3, t0: 90, last: 70 }; // bekannt, nicht fällig
  });
  for (let k = 0; k < 10; k++) {
    const round = buildRound(S, false, 100);
    assert.equal(round.length, 10);
    assert.equal(round.filter((it) => isOpen(S.items[it.id])).length, HARD_MAX);
    assert.equal(round.filter((it) => !S.items[it.id]).length, 2, 'höchstens zwei neue');
    assert.equal(round.filter((it) => S.items[it.id] && S.items[it.id].f >= 2).length, 5);
  }
});

test('Warteschlange: Wer zuerst offen war, bleibt dran, auch wenn am selben Tag weitere Aufgaben misslingen', () => {
  const S = fresh();
  ITEMS.slice(0, 20).forEach((it, i) => { S.items[it.id] = grade(undefined, false, false, 100, 1000 + (19 - i)); }); // spätere Kennung = früher offen
  const first = activeSet(S);
  assert.deepEqual([...first].sort(), ITEMS.slice(14, 20).map((it) => it.id).sort(), 'die sechs zuerst offenen');
  // weitere Fehlversuche derselben Aufgaben und neue offene ändern die Auswahl nicht
  for (const id of first) S.items[id] = grade(S.items[id], false, true, 100, 5000);
  S.items[ITEMS[30].id] = grade(undefined, false, false, 100, 6000);
  assert.deepEqual([...activeSet(S)].sort(), [...first].sort());
  // sitzt eine Aufgabe wieder, verliert sie ihren Platz; fällt sie später erneut, stellt sie sich hinten an
  const id = [...first][0];
  let st = grade(S.items[id], true, true, 100, 7000);
  st = grade(st, true, false, 101, 8000);
  assert.equal(st.f, 2);
  assert.equal(st.o, undefined);
  st = grade(st, false, false, 103, 9000);
  assert.equal(st.o, 9000);
});

test('Enharmonische Verwechslung: der gleich klingende Ton wird genannt und richtig benannt', () => {
  const C = N(0, 0), n = (l, a) => N(l, a);
  // gleich klingender Ton mit gewöhnlichem Namen; sperrige Namen (F♭, B♯) werden nicht angeboten
  assert.equal(nm(twin(n(1, -1))), 'C♯'); // D♭
  assert.equal(nm(twin(n(3, 1))), 'G♭'); // F♯
  assert.equal(nm(twin(n(6, -1))), 'A♯'); // B♭
  assert.equal(twin(n(2, 0)), null); // E: F♭ zählt nicht
  for (const t of [n(1, -1), n(2, -1), n(3, 1), n(4, 1), n(5, -1), n(6, -1), n(0, 1)]) {
    const u = twin(t);
    assert.equal((([0, 2, 4, 5, 7, 9, 11][u.l] + u.a) % 12 + 12) % 12, (([0, 2, 4, 5, 7, 9, 11][t.l] + t.a) % 12 + 12) % 12, nm(t));
    assert.notEqual(u.l, t.l);
  }
  // Name des Intervalls, das der andere Name ergäbe
  assert.equal(ivName(C, n(0, 1)), 'übermäßige Prime'); // C → C♯
  assert.equal(ivName(C, n(1, 1)), 'übermäßige Sekunde'); // C → D♯
  assert.equal(ivName(n(6, 0), n(1, -1)), 'verminderte Terz'); // B → D♭
  assert.equal(ivName(n(3, 1), n(6, -1)), 'verminderte Quarte'); // F♯ → B♭
  assert.equal(ivName(C, n(4, 1)), 'übermäßige Quinte'); // C → G♯
  assert.equal(ivName(n(6, 0), n(4, -1)), 'verminderte Sexte'); // B → G♭
  assert.equal(ivName(n(0, 1), n(6, -1)), 'verminderte Septime'); // C♯ → B♭
  assert.equal(ivName(n(1, 0), n(1, -1)), 'verminderte Oktave'); // D → D♭
  assert.equal(ivName(C, n(2, -1)), 'kleine Terz');
  assert.equal(ivName(C, n(4, 0)), 'reine Quinte');

  // Auf den Karten: Hinweis genau dann, wenn die Antwort ein Vorzeichen trägt; der genannte Ton klingt gleich
  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }, pcOf = (s) => (PC[s[0]] + (s.includes('♯') ? 1 : 0) - (s.includes('♭') ? 1 : 0) + 12) % 12;
  for (const id of ['k2', 'g2', 'k3', 'g3', 'r4', 'r5', 'k6', 'g6', 'k7', 'g7']) for (let i = 0; i < 80; i++) {
    const q = item('iv:' + id + ':ton').gen(), hint = q.x.split('\n')[1];
    if (/[♯♭]/.test(q.a) && hint !== undefined) { // ohne gewöhnlichen Namen für das andere Intervall (D♭ → D♯) entfällt der Hinweis
      assert.match(hint, /^\S+ klingt gleich, wäre aber eine (übermäßige|verminderte) (Prime|Sekunde|Terz|Quarte|Quinte|Sexte|Septime|Oktave)\.$/, id + ' ' + q.q);
      assert.equal(pcOf(hint.split(' ')[0]), pcOf(q.a), id + ' ' + q.q);
      assert.notEqual(hint.split(' ')[0][0], q.a[0]);
    } else if (!/[♯♭]/.test(q.a)) assert.equal(hint, undefined, id + ' ' + q.q);
  }
  assert.equal(ivName(n(1, -1), n(1, 1)), null); // D♭ → D♯: kein gewöhnlicher Name
  assert.equal(item('iv:tt:ton').gen().x.includes('\n'), false, 'der Tritonus nennt ohnehin beide Schreibweisen');
  // Akkord- und Tonleitertöne, II–V–I
  for (let i = 0; i < 80; i++) {
    for (const id of ['ch:min:tone', 'ch:m7b5:tone', 'sc:dor:tone', 'sc:blues:tone']) {
      const q = item(id).gen(), hint = q.x.split('\n')[1], altered = q.a.split(' ').slice(1).some((x) => /[♯♭]/.test(x));
      if (hint) assert.match(hint, /; deshalb \S+ und nicht \S+\.$/, id);
      if (!altered) assert.equal(hint, undefined, id + ' ' + q.a);
    }
  }
  assert.match(item('sc:dor:tone').gen().x + item('sc:lyd:tone').gen().x, /Stufenformel/);
  assert.equal(item('ky:C:251').gen().x.includes('\n'), false);
  assert.match(item('ky:E:251').gen().x, /\nDie Stufen heißen nach den Tönen von E-Dur; deshalb F♯ und nicht G♭\.$/);
});

test('Kadenzen: Dur-Kadenz, Turnaround, Kadenz in Quarten und Moll-Kadenz in allen zwölf Tonarten', () => {
  assert.equal(ITEMS.length, 437);
  // je Kadenz genau eine Karte und eine Griffbrett-Aufgabe, keine Kadenz mehr je Tonart
  assert.deepEqual(ITEMS.filter((it) => it.id.startsWith('kd:')).map((it) => it.id).sort(),
    ['251', '1451', '1625', 'q4', '6251', '36251', '2514', 'm251', 'm1451'].flatMap((k) => ['kd:' + k, 'kd:' + k + 'f']).sort());
  assert.equal(ITEMS.filter((it) => /^(ky|mk):.*:(251|1451|1625|q4|6251|36251|2514)f?$/.test(it.id)).length, 0);
  // jede der zwölf Tonarten kommt vor
  for (const id of ['kd:251', 'kd:q4f', 'kd:m251', 'kd:m1451f']) { const seen = new Set(); const it = item(id);
    for (let i = 0; i < 600; i++) { const g = it.gen(); seen.add((g.q || g.prompt).match(/ in (\S+?)-(?:Dur|Moll)/)[1]); } assert.equal(seen.size, 12, id + ': ' + [...seen].join(' ')); }
  assert.equal(item('ky:C:1451').gen().q, 'Wie heißen die Dreiklänge der Kadenz I–IV–V–I in C-Dur?');
  assert.equal(item('ky:C:1451').gen().a, 'C – F – G – C');
  assert.equal(item('ky:A:1451').gen().a, 'A – D – E – A');
  assert.equal(item('ky:C:1625').gen().a, 'Cmaj7 – Am7 – Dm7 – G7');
  assert.equal(item('ky:Bb:1625').gen().a, 'B♭maj7 – Gm7 – Cm7 – F7');
  assert.equal(item('ky:C:q4').gen().a, 'Cmaj7 – Fmaj7 – Bm7/♭5 – Em7 – Am7 – Dm7 – G7 – Cmaj7');
  assert.equal(item('ky:E:q4').gen().a, 'Emaj7 – Amaj7 – D♯m7/♭5 – G♯m7 – C♯m7 – F♯m7 – B7 – Emaj7');
  assert.equal(item('mk:A:251').gen().a, 'Bm7/♭5 – E7 – Am');
  assert.equal(item('mk:C:251').gen().a, 'Dm7/♭5 – G7 – Cm');
  assert.equal(item('mk:Eb:251').gen().a, 'Fm7/♭5 – B♭7 – E♭m');
  assert.equal(item('mk:Fs:251').gen().a, 'G♯m7/♭5 – C♯7 – F♯m');
  assert.equal(item('mk:B:251').gen().q, 'Wie heißen die Akkorde der Moll-Kadenz II–V–I in B-Moll (Grundton B, nicht B♭)?');
  // Griffbrett: Grundtöne in der genannten Reihenfolge
  const pcs = (id) => item(id).gen().ordered;
  assert.deepEqual(pcs('ky:C:1451f'), [0, 5, 7, 0]);
  assert.deepEqual(pcs('ky:C:1625f'), [0, 9, 2, 7]);
  assert.deepEqual(pcs('ky:C:q4f'), [0, 5, 11, 4, 9, 2, 7, 0]);
  assert.deepEqual(pcs('ky:G:q4f'), [7, 0, 6, 11, 4, 9, 2, 7]);
  assert.deepEqual(pcs('mk:A:251f'), [11, 4, 9]);
  assert.match(item('ky:C:q4f').gen().prompt, /^Tippe nacheinander die acht Grundtöne der Kadenz in Quarten I–IV–VII–III–VI–II–V–I in C-Dur: I – IV – VII – III – VI – II – V – I\. Die Oktave ist egal\.$/);
  // in jeder Tonart: Akkorde leitereigen, ein Buchstabe je Stufe
  for (const it of ITEMS.filter((x) => /^kd:(1451|1625|q4|m251)$/.test(x.id))) {
    const a = it.gen().a;
    assert.doesNotMatch(a, /undefined|NaN|♯♯|♭♭|B♯|C♭|F♭/, it.id + ' ' + a);
  }
});

test('Moll: klassische Kadenz I–IV–V–I und die Stufenvierklänge von Harmonisch Moll', () => {
  assert.equal(item('mk:A:1451').gen().a, 'Am – Dm – E (oder E7) – Am');
  assert.equal(item('mk:C:1451').gen().a, 'Cm – Fm – G (oder G7) – Cm');
  assert.equal(item('mk:Eb:1451').gen().a, 'E♭m – A♭m – B♭ (oder B♭7) – E♭m');
  assert.equal(item('mk:Fs:1451').gen().a, 'F♯m – Bm – C♯ (oder C♯7) – F♯m');
  assert.match(item('mk:A:1451').gen().x, /große Terz G♯ ist der Leitton aus A-Harmonisch-Moll/);
  assert.match(item('mk:C:1451').gen().x, /große Terz B ist der Leitton aus C-Harmonisch-Moll/);
  assert.match(item('mk:Gs:1451').gen().x, /große Terz F mit Doppelkreuz \(klingt wie G\) ist der Leitton/);
  assert.deepEqual(item('mk:A:1451f').gen().ordered, [9, 2, 4, 9]);
  assert.deepEqual(item('mk:C:1451f').gen().ordered, [0, 5, 7, 0]);
  // Typen: Im(maj7) IIm7/♭5 IIImaj7/♯5 IVm7 V7 VImaj7 VII°7
  const typ = [0, 1, 2, 3, 4, 5, 6].map((i) => item('hm:' + i + ':typ').gen());
  assert.deepEqual(typ.map((t) => t.a), ['m(maj7)', 'm7/♭5', 'maj7/♯5', 'm7', '7 (Dominantseptakkord)', 'maj7', '°7']);
  assert.match(typ[0].x, /^In A-Harmonisch-Moll: Am\(maj7\)\nAlle Stufen: Im\(maj7\) · IIm7\/♭5 · IIImaj7\/♯5 · IVm7 · V7 · VImaj7 · VII°7$/);
  assert.equal(typ[6].x.split('\n')[0], 'In A-Harmonisch-Moll: G♯°7');
  // Anwendung: in jeder gezogenen Tonart stimmt der Akkord Ton für Ton mit Harmonisch Moll überein
  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }, pcOf = (n) => (PC[n[0]] + (n.match(/♯/g) || []).length - (n.match(/♭/g) || []).length + 12) % 12;
  const STEPS = [0, 2, 3, 5, 7, 8, 11], seen = new Set();
  for (let i = 0; i < 7; i++) for (let n = 0; n < 60; n++) {
    const g = item('hm:' + i + ':app').gen(), key = g.q.match(/von (\S+?)-Harmonisch-Moll/)[1], root = g.a.match(/^[A-G][♯♭]?/)[0];
    seen.add(key);
    assert.equal(pcOf(root), (pcOf(key) + STEPS[i]) % 12, g.q + ' ' + g.a);
    assert.equal(g.a.slice(root.length), ['m(maj7)', 'm7/♭5', 'maj7/♯5', 'm7', '7', 'maj7', '°7'][i]);
    const scale = g.x.split('\n')[0].split(': ')[1].split(' ');
    assert.equal(scale.length, 7); assert.equal(scale[i], root);
    assert.deepEqual(scale.map(pcOf), STEPS.map((s) => (pcOf(key) + s) % 12));
    assert.equal(new Set(scale.map((x) => x[0])).size, 7, 'jeder Stammton einmal: ' + scale);
    assert.doesNotMatch(g.a + g.x, /undefined|NaN|♯♯|♭♭|𝄪|𝄫/);
  }
  assert.ok(seen.size >= 10 && !seen.has('G♯'), [...seen].join(' '));
});

test('Weitere Inhalte: Akkordfolgen, Schlüsse, Funktionen, Synonyme, Umkehrungen, Optionen, Skalenpaare', () => {
  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const pcOf = (n) => (PC[n[0]] + (n.match(/♯/g) || []).length - (n.match(/♭/g) || []).length + 12) % 12;
  const QUAL = { '': [0, 4, 7], m: [0, 3, 7], '°': [0, 3, 6], '+': [0, 4, 8], maj7: [0, 4, 7, 11], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9],
    'm(maj7)': [0, 3, 7, 11], 'm7/♭5': [0, 3, 6, 10], '°7': [0, 3, 6, 9], 'maj7/♯5': [0, 4, 8, 11] };
  const parse = (ch) => { const m = /^([A-G][♯♭]?)(.*)$/.exec(ch); assert.ok(m[2] in QUAL, ch); return { root: pcOf(m[1]), q: m[2] }; };
  const set = (ch) => { const c = parse(ch); return QUAL[c.q].map((s) => (c.root + s) % 12).sort((a, b) => a - b).join(','); };
  // Akkordfolgen
  assert.equal(item('ky:C:6251').gen().a, 'Am7 – Dm7 – G7 – Cmaj7');
  assert.equal(item('ky:C:36251').gen().a, 'Em7 – Am7 – Dm7 – G7 – Cmaj7');
  assert.equal(item('ky:C:2514').gen().a, 'Dm7 – G7 – Cmaj7 – Fmaj7');
  assert.deepEqual(item('ky:G:36251f').gen().ordered, [11, 4, 9, 2, 7]);
  assert.deepEqual(item('ky:F:2514f').gen().ordered, [7, 0, 5, 10]);
  // Schlüsse: Stufen stimmen in jeder gezogenen Tonart
  const MAJ = [0, 2, 4, 5, 7, 9, 11];
  for (const [id, degs, quals] of [['auth', [4, 0], ['', '']], ['plag', [3, 0], ['', '']], ['trug', [4, 5], ['', 'm']]]) for (let n = 0; n < 60; n++) {
    const g = item('sl:' + id + ':app').gen(), key = pcOf(g.q.match(/ in (\S+?)-Dur/)[1]), chs = g.a.split(' – ').map(parse);
    assert.deepEqual(chs.map((c) => c.root), degs.map((d) => (key + MAJ[d]) % 12), g.q + g.a);
    assert.deepEqual(chs.map((c) => c.q), quals);
    const f = item('sl:' + id + ':fret').gen(), fk = pcOf(f.prompt.match(/ in (\S+?)-Dur/)[1]);
    assert.deepEqual(f.ordered, degs.map((d) => (fk + MAJ[d]) % 12), f.prompt);
  }
  for (let n = 0; n < 40; n++) { const g = item('sl:plagv:app').gen(), [a, b, c, d] = g.a.split(' – ').map(parse), key = pcOf(g.q.match(/ in (\S+?)-Dur/)[1]);
    assert.deepEqual([a.root, b.root, c.root, d.root, a.q, b.q, c.q, d.q], [key, (key + 5) % 12, (key + 5) % 12, key, '', '', 'm', '']); }
  // Funktionen
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((i) => item('fn:' + i + ':ber').gen().a[0]), ['T', 'S', 'T', 'S', 'D', 'T', 'D']);
  for (const [id, d] of [['Tp', 5], ['Sp', 1], ['Dp', 2]]) for (let n = 0; n < 40; n++) { const g = item('fn:' + id + ':app').gen(), c = parse(g.a);
    assert.equal(c.root, (pcOf(g.q.match(/ in (\S+?)-Dur/)[1]) + MAJ[d]) % 12, g.q); assert.equal(c.q, 'm'); }
  for (let n = 0; n < 40; n++) { const g = item('qz:nb').gen(), k = pcOf(g.q.match(/mit (\S+?)-Dur/)[1]);
    assert.deepEqual(g.a.match(/[A-G][♯♭]?(?=-Dur)/g).map(pcOf), [(k + 5) % 12, (k + 7) % 12]); }
  // Synonyme: gleiche Töne, anderer Grundton
  for (const id of ['6', 'm7', 'm6', 'm7b5']) for (let n = 0; n < 60; n++) { const g = item('syn:' + id + ':card').gen(), from = g.q.match(/wie (\S+)\?$/)[1];
    assert.equal(set(g.a), set(from), g.q + ' ' + g.a); assert.notEqual(parse(g.a).root, parse(from).root); }
  for (const [id, k] of [['dim7', 3], ['aug', 2]]) for (let n = 0; n < 60; n++) { const g = item('syn:' + id + ':card').gen(), from = g.q.match(/wie (\S+)\?$/)[1], others = g.a.split(', ');
    assert.equal(others.length, k); for (const o of others) assert.equal(set(o), set(from), g.q + ' ' + g.a);
    assert.equal(new Set(others.concat(from).map((x) => parse(x).root)).size, k + 1); }
  // verkürzte Vierklänge und Dreiklang mit Basston: Dreiklang = Vierklang ohne Grundton
  for (const id of ['maj7s5', 'maj7', 'dom7', 'mmaj7', 'm7', 'm7b5', 'dim7']) for (let n = 0; n < 60; n++) { const g = item('vk:' + id + ':card').gen(), four = parse(g.q.match(/bei (\S+) den/)[1]);
    assert.equal(set(g.a), QUAL[four.q].slice(1).map((s) => (four.root + s) % 12).sort((a, b) => a - b).join(','), g.q + ' ' + g.a); }
  for (const id of ['maj7', 'm7', 'maj7s5', 'm7b5']) for (let n = 0; n < 60; n++) { const g = item('slc:' + id + ':card').gen(), [tri, bass] = g.q.match(/ist (\S+),/)[1].split('/'), four = parse(g.a);
    assert.equal(four.root, pcOf(bass)); assert.equal(set(tri), QUAL[four.q].slice(1).map((s) => (four.root + s) % 12).sort((a, b) => a - b).join(','), g.q + ' ' + g.a); }
  // terzverwandt: zwei gemeinsame Töne, Grundton eine Terz höher
  for (const id of ['maj', 'min', 'aug', 'dim']) for (let n = 0; n < 60; n++) { const g = item('tv:' + id + ':card').gen(), a = set(g.q.match(/Dreiklang (\S+) zwei/)[1]).split(','), b = set(g.a).split(',');
    assert.equal(a.filter((x) => b.includes(x)).length, 2, g.q + ' ' + g.a); assert.ok(['', 'm'].includes(parse(g.a).q)); }
  // Umkehrungen
  for (const n of [1, 2]) for (let i = 0; i < 60; i++) { const g = item('um:' + n + ':app').gen(), [ch, bass] = g.a.split('/'), c = parse(ch);
    assert.equal(pcOf(bass), (c.root + QUAL[c.q][n]) % 12, g.a); assert.ok(g.q.includes('von ' + ch + ' als')); }
  for (let i = 0; i < 60; i++) { const g = item('um:x:name').gen(), [ch, bass] = g.q.match(/ist (\S+)\?$/)[1].split('/'), c = parse(ch);
    assert.equal(pcOf(bass), (c.root + QUAL[c.q][+g.a[0]]) % 12, g.q + g.a); }
  // Optionen
  const OPT = { '♭9': 1, 9: 2, '♯9': 3, 11: 5, '♯11': 6, '♭13': 8, 13: 9 };
  for (const id of ['b9', '9', 's9', '11', 's11', 'b13', '13']) { const sym = item('op:' + id + ':name').gen().a; assert.ok(sym in OPT, sym);
    for (let i = 0; i < 60; i++) { const g = item('op:' + id + ':tone').gen(), m = g.q.match(/Option (\S+) über dem Grundton (\S+)\?/);
      assert.equal(m[1], sym); assert.equal(pcOf(g.a), (pcOf(m[2]) + OPT[sym]) % 12, g.q + g.a); assert.doesNotMatch(g.a, /^(?:[BE]♯|[CF]♭)$/); } }
  // Skalenpaare: genau ein Ton verschieden
  const F = Object.fromEntries(SC.map((s) => [s.id, s.f.split(' ')]));
  for (const [a, b] of [['ion', 'lyd'], ['ion', 'mix'], ['dor', 'aeo'], ['dor', 'mix'], ['aeo', 'phr'], ['phr', 'lok']]) {
    const diff = F[a].map((t, i) => [t, F[b][i]]).filter(([x, y]) => x !== y); assert.equal(diff.length, 1, a + b);
    const show = (t) => ({ 7: 'maj7', b7: '7' }[t] || t.replace('b', '♭').replace('#', '♯')), g = item('sp:' + a + b).gen();
    assert.ok(g.a.endsWith(' hat die ' + show(diff[0][0]) + ', ' + g.a.split(', ')[1].split(' ')[0] + ' die ' + show(diff[0][1])), g.a);
  }
});

test('Lernstände der früheren Kadenz-Aufgaben je Tonart gehen auf die eine Aufgabe je Kadenz über', () => {
  const st = (f, due, n, ok) => ({ f, due, n, ok, t0: 1, last: 2 });
  const items = { 'ky:C:251': st(4, 50, 5, 5), 'ky:G:251': st(1, 20, 3, 1), 'ky:D:251': st(1, 30, 2, 1), 'ky:C:251f': st(3, 40, 2, 2),
    'mk:A:251': st(2, 60, 1, 1), 'mk:E:1451f': st(0, 10, 1, 0), 'ky:F:q4': st(5, 90, 6, 6), 'ky:C:1625f': st(2, 33, 1, 1),
    'ky:C:sig': st(3, 70, 2, 2), 'iv:g3:name': st(2, 15, 1, 1), 'kd:1451': st(5, 99, 9, 9), 'ky:A:1451': st(0, 5, 1, 0) };
  const out = migrate(JSON.parse(JSON.stringify(items)));
  assert.deepEqual(Object.keys(out).sort(), ['iv:g3:name', 'kd:1451', 'kd:1625f', 'kd:251', 'kd:251f', 'kd:m1451f', 'kd:m251', 'kd:q4', 'ky:C:sig'].sort());
  assert.deepEqual([out['kd:251'].f, out['kd:251'].due, out['kd:251'].n, out['kd:251'].ok], [1, 20, 10, 7], 'schwächster Stand, Zähler addiert');
  assert.deepEqual(out['kd:251f'], items['ky:C:251f']);
  assert.equal(out['kd:m1451f'].f, 0); assert.equal(out['kd:q4'].f, 5);
  assert.deepEqual(out['kd:1451'], items['kd:1451'], 'ein vorhandener neuer Stand wird nicht überschrieben');
  assert.deepEqual(out['ky:C:sig'], items['ky:C:sig']); assert.deepEqual(out['iv:g3:name'], items['iv:g3:name']);
  assert.deepEqual(migrate(JSON.parse(JSON.stringify(out))), out, 'zweimal anwenden ändert nichts');
  for (const id of Object.keys(out)) assert.ok(ITEMS.some((it) => it.id === id), id);
});

test('Auffrischen: eine gekonnte Aufgabe kommt höchstens einmal am Tag, auch bei vielen Runden', () => {
  const S = fresh(), day = 20000, ids = ITEMS.map((it) => it.id);
  // 12 gekonnte Aufgaben, noch nicht fällig, zuletzt gestern gesehen; alles andere ist neu
  for (const id of ids.slice(0, 12)) S.items[id] = { f: 3, due: day + 5, n: 3, ok: 3, t0: day - 9, last: day - 1 };
  // dazu 20 Aufgaben, die noch nicht sitzen, aber erst morgen wieder dran sind: So viel Ungelerntes bremst Neues auf zwei je Runde,
  // der Rest der Runde wird aufgefrischt. Genau in dieser Lage drehten sich die gekonnten Aufgaben im Kreis.
  for (const id of ids.slice(12, 32)) S.items[id] = { f: 1, due: day + 1, n: 2, ok: 1, t0: day - 3, o: 1, last: day - 1 };
  assert.equal(buildRound(S, false, day).filter((it) => S.items[it.id] && S.items[it.id].f === 3).length, 8, 'erste Runde: 2 neu, 8 aufgefrischt');
  const count = {}; let rounds = 0;
  for (; rounds < 25; rounds++) {
    const r = buildRound(S, false, day); if (!r.length) break;
    assert.equal(new Set(r.map((it) => it.id)).size, r.length);
    for (const it of r) { count[it.id] = (count[it.id] || 0) + 1; S.items[it.id] = grade(S.items[it.id], true, false, day); }
  }
  assert.ok(rounds >= 20, 'es gibt weiter Runden: ' + rounds);
  for (const [id, n] of Object.entries(count)) assert.equal(n, 1, id + ' kam ' + n + '-mal an einem Tag');
  assert.equal(ids.slice(0, 12).filter((id) => count[id]).length, 12, 'jede gekonnte Aufgabe wurde einmal aufgefrischt');
  // am nächsten Tag darf wieder aufgefrischt werden
  const next = buildRound(S, false, day + 1).filter((it) => S.items[it.id]);
  assert.ok(next.length >= 1);
});

test('Kachel „gekonnt": alles ab Fach 2; „sicher" ist die Teilmenge ab Fach 4', () => {
  const S = fresh(), day = 20000, ids = pool(S).map((it) => it.id);
  const fs = [0, 1, 2, 2, 3, 4, 5];
  fs.forEach((f, i) => { S.items[ids[i]] = { f, due: day + 3, n: 2, ok: 1, t0: day - 5, last: day - 1 }; });
  const c = counts(S, day);
  assert.deepEqual([c.known, c.safe, c.open, c.neu], [5, 2, 2, ids.length - 7]);
  // einmal richtig beim ersten Versuch zählt sofort als gekonnt, aber noch nicht als sicher
  const T = fresh(); T.items[ids[0]] = grade(undefined, true, false, day);
  assert.deepEqual([counts(T, day).known, counts(T, day).safe], [1, 0]);
  // falsch beantwortet fällt aus „gekonnt" wieder heraus
  T.items[ids[0]] = grade(T.items[ids[0]], false, false, day + 2);
  assert.equal(counts(T, day + 2).known, 0);
});

test('Gitarre: Griffbrett-Aufgaben rechnen mit sechs Saiten E A D G B E und bleiben spielbar', () => {
  assert.deepEqual(INSTR.git.open, [40, 45, 50, 55, 59, 64]);
  assert.deepEqual(INSTR.git.open.map((m) => 'C C♯ D D♯ E F F♯ G G♯ A A♯ B'.split(' ')[m % 12]), INSTR.git.strings);
  assert.deepEqual(INSTR.bass.open.map((m) => 'C C♯ D D♯ E F F♯ G G♯ A A♯ B'.split(' ')[m % 12]), INSTR.bass.strings);
  assert.deepEqual(INSTR.git.open.slice(0, 4), INSTR.bass.open.map((m) => m + 12), 'die tiefen vier Gitarrensaiten liegen eine Oktave über dem Bass');
  try {
    assert.equal(setInstr('git'), 'git'); assert.equal(instr().name, 'Gitarre');
    assert.equal(midiAt(5, 0), 64); assert.equal(midiAt(4, 1), 60); assert.equal(midiAt(0, 12), 52);
    const all = []; for (let st = 0; st < 6; st++) for (let f = 0; f <= MAXF; f++) all.push(midiAt(st, f));
    for (const it of ITEMS.filter((x) => x.mode === 'fret' && x.instr !== 'bass')) for (let n = 0; n < 40; n++) {
      const q = it.gen();
      if (q.root) { assert.ok(q.root.s <= 1 && q.root.f >= 0 && q.root.f <= 11, it.id); assert.equal(([0, 2, 4, 5, 7, 9, 11]['CDEFGAB'.indexOf(q.rootName[0])] + (q.rootName.match(/♯/g) || []).length - (q.rootName.match(/♭/g) || []).length + 12) % 12, midiAt(q.root.s, q.root.f) % 12, it.id + ' ' + q.rootName); }
      if (q.exact != null) { assert.ok(all.includes(q.exact), it.id + ': Zielton liegt auf dem Griffbrett'); if (q.root) assert.ok(q.exact > midiAt(q.root.s, q.root.f) && q.exact - midiAt(q.root.s, q.root.f) <= 12); }
      for (const p of q.pcs || q.ordered || []) assert.ok(all.some((m) => m % 12 === p));
    }
    assert.equal(setInstr('unbekannt'), 'bass', 'unbekanntes Instrument fällt auf Bass zurück');
    for (const bad of ['constructor', 'toString', '__proto__', ['git'], 5, null, undefined, 'GIT']) { assert.equal(setInstr(bad), 'bass', String(bad)); assert.equal(midiAt(3, 0), 43); }
  } finally { setInstr('bass'); }
  assert.equal(midiAt(3, 0), 43); assert.equal(fresh().opt.instr, 'bass');
});

test('Notenlesen: Bassschlüssel für Bass, Violinschlüssel für Gitarre; Name, Lage und Griffbrett-Ton stimmen', () => {
  const LET = 'CDEFGAB', SEMI = [0, 2, 4, 5, 7, 9, 11];
  // Unabhängig nachgerechnet: unterste Linie im Bassschlüssel ist G2, im Violinschlüssel E4 (als MIDI 43 und 64)
  const BOTTOM = { F: { l: 4, o: 2 }, G: { l: 2, o: 4 } };
  const written = (clef, step, acc) => { const b = BOTTOM[clef], d = b.o * 7 + b.l + step; return { name: LET[d % 7] + (acc > 0 ? '♯' : acc < 0 ? '♭' : ''), midi: 12 * (Math.floor(d / 7) + 1) + SEMI[d % 7] + acc }; };
  assert.equal(written('F', 0, 0).midi, 43); assert.equal(written('G', 0, 0).midi, 64); assert.equal(written('G', -2, 0).midi, 60, 'C auf der 1. Hilfslinie unten');
  assert.equal(written('F', 10, 0).midi, 60, 'dasselbe C auf der 1. Hilfslinie über dem Bassschlüssel');
  assert.deepEqual([0, 1, 8, 9, 10, 11, 12, -1, -2, -3, -6, -7].map(posText), ['1. Linie', '1. Zwischenraum', '5. Linie', 'über dem System', '1. Hilfslinie oben', 'über der 1. Hilfslinie oben',
    '2. Hilfslinie oben', 'unter dem System', '1. Hilfslinie unten', 'unter der 1. Hilfslinie unten', '3. Hilfslinie unten', 'unter der 3. Hilfslinie unten']);
  const no = ITEMS.filter((it) => it.theme === 'no'), nurNoten = (it) => it.theme === 'no' && it.instr;
  assert.deepEqual([no.filter((it) => it.instr === 'bass').length, no.filter((it) => it.instr === 'git').length, no.filter((it) => !it.instr).length], [35, 41, 28]);
  try {
    for (const id of ['bass', 'git']) {
      setInstr(id); const c = NL[id], I = INSTR[id], names = new Set();
      for (const it of no.filter((x) => x.instr === id)) for (let n = 0; n < (/kreuz|be|sig/.test(it.id) ? 80 : 3); n++) {
        const q = it.gen(); assert.equal(q.staff.clef, c.clef, it.id);
        if (/:sig$/.test(it.id)) { assert.equal(q.staff.notes.length, 0); assert.ok(q.staff.sig !== 0 && Math.abs(q.staff.sig) <= 6);
          const fifths = ['C', 'G', 'D', 'A', 'E', 'B', 'F♯'], fourths = ['C', 'F', 'B♭', 'E♭', 'A♭', 'D♭'];
          assert.ok(q.a.startsWith((q.staff.sig > 0 ? fifths : fourths)[Math.abs(q.staff.sig)] + '-Dur'), q.staff.sig + ' → ' + q.a); continue; }
        const nt = q.staff.notes[0], w = written(c.clef, nt.step, nt.acc);
        if (it.mode === 'card') { assert.equal(q.a, w.name, it.id); if (!nt.acc) names.add(nt.step + w.name); assert.ok(q.x.length > 10); }
        else { assert.equal(q.exact, w.midi - 12, it.id + ': klingt eine Oktave tiefer als notiert'); assert.equal(q.names[q.exact % 12], w.name);
          assert.ok(q.exact >= I.open[0] && q.exact <= I.open.at(-1) + MAXF, it.id + ' liegt auf dem Griffbrett'); assert.equal(q.root, null); }
        if (/kreuz/.test(it.id)) assert.equal(nt.acc, 1); if (/:be:/.test(it.id)) assert.equal(nt.acc, -1);
        assert.doesNotMatch(w.name, /^(?:[BE]♯|[CF]♭)$/, it.id);
      }
      // Stichproben mit festem Ergebnis
      const at = (step) => [...names].find((x) => x.startsWith(step + '')).slice(String(step).length);
      if (id === 'bass') assert.deepEqual([-2, 0, 2, 4, 6, 8, 10].map(at), ['E', 'G', 'B', 'D', 'F', 'A', 'C']);
      else assert.deepEqual([-7, -2, 0, 2, 4, 6, 8, 10].map(at), ['E', 'C', 'E', 'G', 'B', 'D', 'F', 'A']);
      // tiefste Note = tiefste leere Saite
      const low = no.find((x) => x.instr === id && x.mode === 'fret').gen(); assert.equal(low.exact, I.open[0]);
      // nur die Aufgaben des gewählten Instruments zählen
      const S = fresh(); assert.ok(pool(S).filter(nurNoten).every((it) => it.instr === id)); assert.equal(pool(S).filter(nurNoten).length, id === 'bass' ? 35 : 41); assert.equal(pool(S).filter((it) => it.theme === 'no').length, (id === 'bass' ? 35 : 41) + 28);
    }
  } finally { setInstr('bass'); }
  assert.equal(fresh().opt.themes.no, 1);
});

test('Notenwerte und Pausen: Namen, Dauer im 4/4-Takt und Zeichen passen zusammen', () => {
  // unabhängig festgelegt: Dauer in Schlägen (Viertel = 1), SMuFL-Zeichen der Notenschrift
  const SOLL = { g: ['ganze Note', 4, 0xE1D2], h: ['halbe Note', 2, 0xE1D3], v: ['Viertelnote', 1, 0xE1D5], a: ['Achtelnote', 0.5, 0xE1D7], s: ['Sechzehntelnote', 0.25, 0xE1D9],
    hp: ['punktierte halbe Note', 3, 0xE1D3], vp: ['punktierte Viertelnote', 1.5, 0xE1D5], ap: ['punktierte Achtelnote', 0.75, 0xE1D7],
    gr: ['ganze Pause', 4, 0xE4E3], hr: ['halbe Pause', 2, 0xE4E4], vr: ['Viertelpause', 1, 0xE4E5], ar: ['Achtelpause', 0.5, 0xE4E6], sr: ['Sechzehntelpause', 0.25, 0xE4E7] };
  const TEXT = { 4: '4 Schläge', 3: '3 Schläge', 2: '2 Schläge', 1.5: 'anderthalb Schläge', 1: '1 Schlag', 0.75: 'einen Dreiviertelschlag', 0.5: 'einen halben Schlag', 0.25: 'einen Viertelschlag' };
  assert.deepEqual(NW.map((v) => v.id).sort(), Object.keys(SOLL).sort());
  for (const v of NW) {
    const [name, beats, ch] = SOLL[v.id], a = item('nw:' + v.id + ':name').gen(), b = item('nw:' + v.id + ':dauer').gen();
    assert.equal(a.a, name); assert.equal(b.a, TEXT[beats]); assert.ok(a.x.includes('Dauert im 4/4-Takt ' + TEXT[beats] + '.'), a.x); assert.ok(b.x.startsWith(name[0].toUpperCase() + name.slice(1) + '.'));
    for (const q of [a, b]) { assert.equal(q.staff.sym.ch, ch, v.id); assert.equal(!!q.staff.sym.dot, /^punktierte/.test(name)); assert.equal(!!q.staff.sym.rest, /Pause|pause/.test(name));
      assert.equal(q.staff.sym.step, v.id === 'gr' ? 6 : q.staff.sym.rest ? 4 : 3); assert.equal(q.staff.clef, undefined); }
    assert.equal(a.q, /ause/.test(name) ? 'Wie heißt diese Pause?' : 'Wie heißt dieser Notenwert?');
    // ein Punkt verlängert um die Hälfte
    if (v.dot) { const base = NW.find((x) => x.ch === v.ch && !x.dot); assert.equal(v.beats, base.beats * 1.5); assert.match(a.x, /um die Hälfte/); }
    assert.equal(item('nw:' + v.id + ':name').instr, undefined, 'gilt für beide Instrumente');
  }
  // jede Pause dauert so lang wie die gleichnamige Note
  for (const [r, n] of [['gr', 'g'], ['hr', 'h'], ['vr', 'v'], ['ar', 'a'], ['sr', 's']]) assert.equal(NW.find((v) => v.id === r).beats, NW.find((v) => v.id === n).beats);
  assert.match(item('nw:punkt').gen().a, /Hälfte/); assert.match(item('nw:pausen').gen().a, /ganze Pause hängt unter der vierten Linie, die halbe liegt auf der dritten/);
});

test('Auswahl ohne Aufgaben ist erkennbar: Notenlesen hat keine Gehör-Aufgaben, alle anderen Kombinationen haben welche', () => {
  for (const th of ['iv', 'ch', 'sc', 'ky', 'no']) for (const mode of ['card', 'fret', 'ear']) {
    const S = fresh(); for (const k in S.opt.themes) S.opt.themes[k] = k === th ? 1 : 0; for (const k in S.opt.modes) S.opt.modes[k] = k === mode ? 1 : 0;
    const c = counts(S, 100), leer = th === 'no' && mode === 'ear';
    assert.equal(c.size === 0, leer, th + '/' + mode + ': ' + c.size); assert.equal(c.size, pool(S).length); assert.equal(buildRound(S, true, 100).length > 0, !leer);
  }
});
test('Lernstand mit Notenlese-Aufgaben des anderen Instruments: zählt nur beim passenden Instrument, bleibt aber erhalten', () => {
  const S = fresh(), day = 100; let n = 0;
  for (const it of ITEMS) if (it.instr === 'bass' && n < 20) { S.items[it.id] = { f: 1, due: day, n: 2, ok: 0, t0: day - 2, o: n++, last: day - 1 }; }
  try {
    setInstr('git'); let c = counts(S, day); assert.deepEqual([c.openDue, c.open, c.due], [0, 0, 0]); assert.ok(buildRound(S, false, day).every((it) => it.instr !== 'bass'));
    setInstr('bass'); c = counts(S, day); assert.equal(c.open, 20); assert.equal(Object.keys(S.items).length, 20);
  } finally { setInstr('bass'); }
});

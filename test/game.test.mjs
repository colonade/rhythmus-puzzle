import test from 'node:test';
import assert from 'node:assert/strict';
import { levelOf, hitPoints, starsFor, settle, fresh, sanitize, earnLimit, starTotal } from '../public/js/game.js';

const PIECES = ['1000', '1010', '111'];

test('Stufen: Stufe n braucht n mal 500 Punkte', () => {
  assert.deepEqual(levelOf(0), { level: 1, have: 0, need: 500 });
  assert.deepEqual(levelOf(499), { level: 1, have: 499, need: 500 });
  assert.deepEqual(levelOf(500), { level: 2, have: 0, need: 1000 });
  assert.deepEqual(levelOf(1500), { level: 3, have: 0, need: 1500 });
  assert.deepEqual(levelOf(4760), { level: 4, have: 1760, need: 2000 });
});

test('Punkte je Treffer wachsen mit der Serie', () => {
  assert.equal(hitPoints(1), 10);
  assert.equal(hitPoints(9), 10);
  assert.equal(hitPoints(10), 11);
  assert.equal(hitPoints(25), 12);
});

test('Sterne: Grenzen, Mindestzahl, Tempo für den dritten', () => {
  assert.equal(starsFor(7, 7, 0, 100), 0, 'zu wenige Töne');
  assert.equal(starsFor(5, 8, 0, 60), 0);
  assert.equal(starsFor(6, 8, 0, 60), 1);
  assert.equal(starsFor(7, 8, 0, 60), 2);
  assert.equal(starsFor(8, 8, 0, 60), 2, 'ohne Tempo kein dritter');
  assert.equal(starsFor(8, 8, 0, 80), 3);
  assert.equal(starsFor(8, 8, 2, 80), 1, 'Schläge zu viel zählen mit');
});

test('Abrechnung: Punkte, Sterne nur aufwärts, Abzeichen einmal', () => {
  const g = fresh();
  const round = { perPiece: { 1000: { ok: 8, total: 8, extra: 0 }, 1010: { ok: 6, total: 8, extra: 0 } }, ok: 14, total: 16, extra: 0, points: 150, bestStreak: 26, bpm: 60, bpmLimit: 60, aborted: false };
  const a = settle(g, round, PIECES);
  assert.equal(a.points, 170);
  assert.equal(g.points, 170);
  assert.deepEqual(a.newStars, { 1000: 2, 1010: 1 });
  assert.deepEqual(a.newBadges, ['erste', 'serie25']);
  assert.equal(g.best, 26);
  const worse = { ...round, perPiece: { 1000: { ok: 6, total: 8, extra: 0 } }, bestStreak: 3 };
  const b = settle(g, worse, PIECES);
  assert.deepEqual(b.newStars, {});
  assert.equal(g.stars['1000'], 2, 'Sterne bleiben');
  assert.deepEqual(b.newBadges, []);
  assert.equal(g.best, 26);
  assert.equal(starTotal(g), 3);
});

test('Abgebrochene oder zu kurze Runde: Treffer zählen, aber keine Rundenpunkte und kein Abzeichen', () => {
  const g = fresh();
  const a = settle(g, { perPiece: {}, ok: 4, total: 4, extra: 0, points: 40, bestStreak: 4, bpm: 60, bpmLimit: 60, aborted: false }, PIECES);
  assert.equal(a.points, 40);
  assert.deepEqual(a.newBadges, []);
  const b = settle(g, { perPiece: {}, ok: 16, total: 16, extra: 0, points: 160, bestStreak: 16, bpm: 60, bpmLimit: 60, aborted: true }, PIECES);
  assert.equal(b.roundPoints, 0);
  assert.deepEqual(b.newBadges, []);
});

test('Stufenaufstieg und Sammel-Abzeichen', () => {
  const g = fresh();
  g.points = 480;
  g.stars = { 1000: 3, 1010: 1 };
  const a = settle(g, { perPiece: { 111: { ok: 8, total: 8, extra: 0 } }, ok: 8, total: 8, extra: 0, points: 80, bestStreak: 8, bpm: 80, bpmLimit: 100, aborted: false }, PIECES);
  assert.equal(a.levelUp, 2);
  assert.ok(a.newBadges.includes('allestern'));
  assert.ok(a.newBadges.includes('hundert'));
  assert.ok(a.newBadges.includes('bpm80') && a.newBadges.includes('bpm100'));
});

test('Gespeichertes wird geprüft', () => {
  const isPiece = (c) => PIECES.includes(c);
  const g = sanitize({ points: -5, best: 'x', stars: { 1000: 7, quatsch: 2, 1010: 0 }, badges: ['erste', 'gibtsnicht'] }, isPiece);
  assert.deepEqual(g, { points: 0, stars: { 1000: 3 }, best: 0, badges: ['erste'] });
  assert.deepEqual(sanitize(null, isPiece), fresh());
  assert.deepEqual(earnLimit(g, 80), ['bpm80']);
  assert.deepEqual(earnLimit(g, 80), []);
});

// SPDX-License-Identifier: GPL-3.0-or-later
// Katalog der 22 Rhythmus-Puzzleteile.
// 1 = Anschlag, 0 = Pause. Jedes Teil füllt genau einen Schlag:
// vier Stellen = Sechzehntel, drei Stellen = Triole.

export const P4 = ['1000', '0100', '0010', '0001', '1100', '0110', '0011', '1010', '0101', '1001', '1110', '1101', '1011', '0111', '1111'];
export const P3 = ['100', '010', '001', '110', '011', '101', '111'];
export const ALL = [...P4, ...P3];
export const BEATS = 4;

// Ein Schlag Pause. Kein Puzzleteil, aber ein Takt darf leere Schläge enthalten.
export const REST = '0000';

// Positionen der Anschläge innerhalb eines Schlags, als Bruchteil 0..1.
export function onsets(code) {
  const out = [];
  for (let k = 0; k < code.length; k++) {
    if (code[k] === '1') out.push(k / code.length);
  }
  return out;
}

export function isPiece(code) {
  return ALL.includes(code);
}

// Darf in einem Takt stehen: ein Teil oder eine Pause.
export function isSlot(code) {
  return code === REST || isPiece(code);
}

// Unterteilung eines Schlags für den Stützklick: 4 bei Sechzehntel-Teilen, 3 bei Triolen.
// Eine Pause übernimmt die Unterteilung des Teils danach, damit man den nächsten Schlag schon hört
// (im Kreis gesucht: nach dem letzten Schlag die 1 des nächsten Durchgangs).
export function gridOf(bar, i) {
  for (let k = 0; k < bar.length; k++) {
    const code = bar[(i + k) % bar.length]; // ab hier vorwärts, nach dem letzten Schlag wieder die 1
    if (isPiece(code)) return code.length;
  }
  return 4;
}

// Ein einzelnes Teil üben: Teil, ein Schlag Pause, Teil, ein Schlag Pause.
export function singleBar(code) {
  return Array.from({ length: BEATS }, (_, i) => (i % 2 === 0 ? code : REST));
}

// SPDX-License-Identifier: GPL-3.0-or-later
// Stufen der Mikrofon-Empfindlichkeit. Eigenes Modul ohne Abhängigkeiten, damit die Tests
// dieselben Werte benutzen wie die App.

// Was die Empfindlichkeit einstellt.
// Bass: threshold ist der leiseste Pegel, der überhaupt zählen darf; fluxMin und breadthMin legen
// fest, wie deutlich ein Anschlag sein muss (wie viel Neues im Klang, in wie vielen Teilen des
// Frequenzbands). Höhere Empfindlichkeit wertet auch sehr leise gezupfte Töne, löst aber eher
// einmal mitten in einem klingenden Ton aus.
// Klatschen: nur der Mindestpegel.
export const SENSITIVITY = {
  bass: {
    niedrig: { threshold: 0.002, fluxMin: 9, breadthMin: 6 },
    mittel: { threshold: 0.0007, fluxMin: 6.5, breadthMin: 5 },
    hoch: { threshold: 0.0003, fluxMin: 5, breadthMin: 4 },
  },
  hell: {
    niedrig: { threshold: 0.03 },
    mittel: { threshold: 0.012 },
    hoch: { threshold: 0.005 },
  },
};

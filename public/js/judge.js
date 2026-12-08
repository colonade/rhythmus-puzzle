// SPDX-License-Identifier: GPL-3.0-or-later
// Bewertung: ordnet gespielte Schläge den Soll-Schlägen zu.
// Reine Funktionen ohne Browser-Abhängigkeit, damit sie sich testen lassen.
// Alle Zeiten in Sekunden.

export const MAX_WINDOW = 0.25;

export function mean(a) {
  return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
}

export function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// Gleichmäßigkeit: robuste Standardabweichung (Median der Abstände zum Median × 1,4826). Einzelne
// Ausreißer verschieben sie kaum; bei normal verteilten Werten ist sie die Standardabweichung.
export function robustSd(a) {
  const m = median(a);
  return m === null ? null : 1.4826 * median(a.map((x) => Math.abs(x - m)));
}

// Streuung: mittlere absolute Abweichung vom Median.
export function spread(a) {
  const m = median(a);
  return m === null ? null : mean(a.map((x) => Math.abs(x - m)));
}

// Zuordnungsfenster je Anschlag in einem Takt, der sich wiederholt: nach vorn und
// hinten jeweils knapp die Hälfte des Abstands zum Nachbarn. Ein gespielter Schlag
// gehört damit immer zum nächstgelegenen Soll-Schlag, und nach einer Pause wird
// auch ein deutlich zu früher Schlag noch zugeordnet (und als zu früh gewertet).
// positions: Anschläge im Takt in Schlägen (0 bis beats), aufsteigend.
export function targetWindows(positions, beats, beatDur) {
  const n = positions.length;
  return positions.map((p, j) => {
    const prev = n > 1 ? (j > 0 ? p - positions[j - 1] : p + beats - positions[n - 1]) : beats;
    const next = n > 1 ? (j < n - 1 ? positions[j + 1] - p : positions[0] + beats - p) : beats;
    return {
      before: Math.min(MAX_WINDOW, prev * beatDur * 0.48),
      after: Math.min(MAX_WINDOW, next * beatDur * 0.48),
    };
  });
}

// Kalibrierung: Versatz jedes Schlags gegen einen gleichmäßigen Klick ab t0.
// Rechnet im Raster des Klicks, findet also auch einen Versatz, der größer ist
// als ein halber Schlag (Bluetooth). Schläge bis `early` vor dem Klick gelten als zu früh.
export function phaseOffsets(taps, t0, period, early = 0.12) {
  return taps.map((t) => {
    let d = (t - t0) % period;
    if (d < 0) d += period;
    if (d > period - early) d -= period;
    return d;
  });
}

// Trefferquote: Ein Schlag zu viel ist genauso ein Fehler wie ein verpasster.
export function score(ok, total, extra) {
  const all = total + extra;
  return all ? Math.round((100 * ok) / all) : 0;
}

// Laufende Auswertung, während der Takt in Schleife läuft.
// Soll-Schläge kommen in Zeitreihenfolge herein, gespielte Schläge beliebig.
// advance(now) entscheidet alles, was sich nicht mehr ändern kann.
export class LiveJudge {
  constructor(tol) {
    this.tol = tol;
    this.targets = [];
    this.taps = [];
    this.from = Infinity; // bis kurz vor dem ersten gewerteten Schlag wird nichts angenommen
  }

  // target: { t, before, after, ... }, Fenster höchstens MAX_WINDOW
  addTarget(target) {
    this.targets.push(target);
  }

  addTap(t) {
    if (!(t >= this.from)) return;
    let i = this.taps.length;
    while (i > 0 && this.taps[i - 1] > t) i--;
    this.taps.splice(i, 0, t);
  }

  // Wie weit läge ein Schlag zur Zeit t neben dem nächsten offenen Soll-Schlag? Ändert nichts
  // (für eine vorläufige Anzeige). null, wenn kein Soll-Schlag in Reichweite ist.
  near(t) {
    if (!(t >= this.from)) return null;
    let best = null;
    for (const tg of this.targets) {
      if (t < tg.t - tg.before) break;
      if (t > tg.t + tg.after) continue;
      if (!best || Math.abs(t - tg.t) < Math.abs(t - best.t)) best = tg;
    }
    return best ? t - best.t : null;
  }

  // Sofort-Rückmeldung für einen eben gespielten Schlag: zu welchem offenen Soll-Schlag
  // gehört er, und wie weit liegt er daneben? Vorläufig; endgültig entscheidet advance().
  // Liefert { target, dev, ok } oder null, wenn kein Soll-Schlag in Reichweite ist oder
  // ein anderer Schlag schon näher dran war.
  peek(t) {
    let best = null;
    let bestDist = Infinity;
    for (const tg of this.targets) {
      if (t < tg.t - tg.before) break;
      if (t > tg.t + tg.after) continue;
      const d = Math.abs(t - tg.t);
      if (d < bestDist) { best = tg; bestDist = d; }
    }
    if (!best) return null;
    if (best.claim !== undefined && best.claim <= bestDist) return null;
    best.claim = bestDist;
    const dev = t - best.t;
    return { target: best, dev, ok: Math.abs(dev) <= this.tol };
  }

  // Liefert Ereignisse: { type: 'hit', target, dev, ok }, { type: 'miss', target }, { type: 'extra', t }
  advance(now) {
    const out = [];
    while (this.targets.length && this.targets[0].t + this.targets[0].after < now) {
      const tg = this.targets.shift();
      let best = -1;
      let bestDist = Infinity;
      for (let j = 0; j < this.taps.length; j++) {
        const tap = this.taps[j];
        if (tap < tg.t - tg.before) continue;
        if (tap > tg.t + tg.after) break;
        const d = Math.abs(tap - tg.t);
        if (d < bestDist) { best = j; bestDist = d; }
      }
      if (best < 0) {
        out.push({ type: 'miss', target: tg });
      } else {
        const dev = this.taps[best] - tg.t;
        this.taps.splice(best, 1);
        out.push({ type: 'hit', target: tg, dev, ok: Math.abs(dev) <= this.tol });
      }
    }
    // Ein Schlag ist "zu viel", sobald kein offener oder kommender Soll-Schlag ihn noch treffen kann.
    const firstOpen = this.targets.length ? this.targets[0].t - this.targets[0].before : Infinity;
    const horizon = now - MAX_WINDOW - 0.01;
    while (this.taps.length && this.taps[0] < horizon && this.taps[0] < firstOpen) {
      out.push({ type: 'extra', t: this.taps.shift() });
    }
    return out;
  }
}

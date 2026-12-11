// SPDX-License-Identifier: GPL-3.0-or-later
// Der Takt in Noten: eine Linie (Rhythmus ohne Tonhöhe), 4/4, Wiederholungszeichen, je Schlag ein Teil.
// Gezeichnet als SVG mit den Zeichen der Notenschrift Bravura (SMuFL, OFL-Lizenz, nur die nötigen
// Zeichen in fonts/bravura-rhythm.woff2). Maße in Linienabständen (SP) wie in SMuFL; dort zeigt y
// nach oben, im SVG nach unten.

const SP = 10; // ein Linienabstand in SVG-Einheiten
const FONT = 4 * SP; // Schriftgröße: ein Geviert sind vier Linienabstände

const G = {
  head: '',
  restQuarter: '',
  rest8th: '',
  rest16th: '',
  flag8: '',
  flag16: '',
  dot: '',
  three: '',
  four: '',
};

const HEAD_W = 1.18; // Breite des Notenkopfs
const FLAG_W = 1.06; // Breite des Fähnchens
const STEM_W = 0.12;
const STEM_TOP = 3.5; // Hals nach oben, Länge vom Kopf aus
const BEAM_H = 0.5;
const BEAM_GAP = 0.25;
const THIN = 0.16;
const THICK = 0.5;

// Werte je Länge (in Stellen des Teils): Sechzehntel-Teile (4 Stellen) und Triolen (3 Stellen)
const NOTE = {
  4: { 1: { flags: 2 }, 2: { flags: 1 }, 3: { flags: 1, dot: true }, 4: { flags: 0 } },
  3: { 1: { flags: 1 }, 2: { flags: 0 }, 3: { flags: 0 } },
};
// Pausen als Folge [Zeichen, Stellen]. Drei Sechzehntel Pause im geraden Takt nicht punktiert, sondern
// so, dass die Mitte des Schlags sichtbar bleibt: Achtelpause, dann Sechzehntelpause (Gould, Behind Bars).
export const REST_OF = {
  4: { 1: [['rest16th', 1]], 2: [['rest8th', 2]], 3: [['rest8th', 2], ['rest16th', 1]], 4: [['restQuarter', 4]] },
  3: { 1: [['rest8th', 1]], 2: [['restQuarter', 2]], 3: [['restQuarter', 3]] },
};

// Ein Teil zerlegt in Pause am Anfang und Noten: [{ k, len, rest }]
export function events(code) {
  const n = code.length;
  const out = [];
  const on = [];
  for (let k = 0; k < n; k++) if (code[k] === '1') on.push(k);
  if (!on.length) return [{ k: 0, len: n, rest: true }];
  if (on[0] > 0) out.push({ k: 0, len: on[0], rest: true });
  on.forEach((k, j) => out.push({ k, len: (j + 1 < on.length ? on[j + 1] : n) - k, rest: false }));
  return out;
}

// Balken eines Schlags: alle Noten mit Fähnchen, wenn es mindestens zwei sind. Zweiter Balken für
// Sechzehntel: über benachbarte Sechzehntel ganz, eine einzelne als Stummel zur Nachbarnote hin.
export function beams(code) {
  const n = code.length;
  const notes = events(code).filter((e) => !e.rest);
  const flagged = notes.filter((e) => NOTE[n][e.len].flags > 0);
  if (flagged.length < 2) return { beamed: [], second: [] };
  const second = [];
  if (n === 4) {
    let j = 0;
    while (j < flagged.length) {
      if (NOTE[4][flagged[j].len].flags < 2) { j++; continue; }
      let e = j;
      while (e + 1 < flagged.length && NOTE[4][flagged[e + 1].len].flags === 2) e++;
      if (e > j) second.push({ from: j, to: e });
      else second.push({ from: j, to: j, stub: j === flagged.length - 1 ? 'left' : 'right' });
      j = e + 1;
    }
  }
  return { beamed: flagged, second };
}

const f = (v) => Math.round(v * 100) / 100;
const text = (x, y, g, extra = '') => `<text x="${f(x)}" y="${f(y)}"${extra}>${g}</text>`;
const rect = (x, y, w, h) => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"/>`;

// Ein Schlag ab x (SVG), Breite w; y0 ist die Linie. Gibt SVG-Teile zurück.
function beat(code, x, w, y0) {
  const n = code.length;
  const out = [];
  const pad = 0.6 * SP;
  const cell = (w - 2 * pad - HEAD_W * SP) / (n === 4 ? 3.4 : 2.4); // Platz für den letzten Kopf lassen
  const at = (k) => x + pad + k * cell;
  const up = (v) => y0 - v * SP; // SMuFL-Höhe in SVG-y
  const evs = events(code);
  if (evs.length === 1 && evs[0].rest) {
    out.push(text(x + w / 2 - 0.54 * SP, y0, G.restQuarter));
    return out;
  }
  const { beamed, second } = beams(code);
  const stemX = (e) => at(e.k) + (HEAD_W - STEM_W) * SP;
  for (const e of evs) {
    if (e.rest) {
      let k = e.k;
      for (const [g, len] of REST_OF[n][e.len]) {
        out.push(text(at(k), y0, G[g]));
        k += len;
      }
      continue;
    }
    const v = NOTE[n][e.len];
    out.push(text(at(e.k), y0, G.head));
    out.push(rect(stemX(e), up(STEM_TOP), STEM_W * SP, (STEM_TOP - 0.168) * SP));
    const flag = v.flags && !beamed.some((b) => b.k === e.k);
    if (flag) out.push(text(stemX(e), up(STEM_TOP + 0.04), v.flags === 2 ? G.flag16 : G.flag8));
    // Punkt im Zwischenraum über der Linie, rechts vom Kopf; hat die Note ein Fähnchen, reicht dieses
    // bis fast auf die Linie herab, dann steht der Punkt rechts vom Fähnchen
    if (v.dot) out.push(text(flag ? stemX(e) + (FLAG_W + 0.3) * SP : at(e.k) + (HEAD_W + 0.35) * SP, up(0.5), G.dot));
  }
  if (beamed.length) {
    const x1 = stemX(beamed[0]);
    const x2 = stemX(beamed[beamed.length - 1]) + STEM_W * SP;
    out.push(rect(x1, up(STEM_TOP), x2 - x1, BEAM_H * SP));
    const y2 = up(STEM_TOP - BEAM_H - BEAM_GAP);
    for (const s of second) {
      let a = stemX(beamed[s.from]);
      let b = stemX(beamed[s.to]) + STEM_W * SP;
      if (s.stub === 'right') b = a + 1.1 * SP;
      if (s.stub === 'left') a = b - 1.1 * SP;
      out.push(rect(a, y2, b - a, BEAM_H * SP));
    }
  }
  // Triole: eine 3 darüber; eine Klammer, wenn nicht alle Noten am Balken hängen
  const plainQuarter = evs.length === 1;
  if (n === 3 && !plainQuarter) {
    const top = up(STEM_TOP + 1.1);
    const left = x + pad;
    const right = at(n - 1) + HEAD_W * SP;
    const mid = (left + right) / 2;
    const allBeamed = beamed.length === evs.length; // keine Pause, keine Viertel in der Triole
    out.push(text(mid - 0.63 * SP, top + 0.25 * SP, G.three, ' class="tuplet"'));
    if (!allBeamed) {
      const gap = 1.1 * SP;
      out.push(rect(left, top - 0.4 * SP, mid - gap - left, THIN * SP));
      out.push(rect(mid + gap, top - 0.4 * SP, right - mid - gap, THIN * SP));
      out.push(rect(left, top - 0.4 * SP, THIN * SP, 0.7 * SP));
      out.push(rect(right - THIN * SP, top - 0.4 * SP, THIN * SP, 0.7 * SP));
    }
  }
  return out;
}

// Wiederholungszeichen: dick, dünn, zwei Punkte (links) bzw. gespiegelt (rechts)
function repeat(x, y0, side) {
  const h = 4 * SP;
  const top = y0 - 2 * SP;
  const o = [];
  if (side === 'start') {
    o.push(rect(x, top, THICK * SP, h), rect(x + (THICK + 0.4) * SP, top, THIN * SP, h));
    o.push(text(x + (THICK + 0.4 + THIN + 0.4) * SP, y0 - 0.5 * SP, G.dot), text(x + (THICK + 0.4 + THIN + 0.4) * SP, y0 + 0.5 * SP, G.dot));
  } else {
    o.push(text(x, y0 - 0.5 * SP, G.dot), text(x, y0 + 0.5 * SP, G.dot));
    o.push(rect(x + 0.8 * SP, top, THIN * SP, h), rect(x + (0.8 + THIN + 0.4) * SP, top, THICK * SP, h));
  }
  return o;
}

const REPEAT_W = (THICK + 0.4 + THIN + 0.4 + 0.4 + 0.6) * SP;
const TIME_W = 2.6 * SP;

// Der ganze Takt als SVG-Text. bar: vier Codes (Teile oder Pause '0000').
export function barSvg(bar) {
  const y0 = 6.5 * SP;
  const height = 10 * SP;
  const W = 40 * SP; // skaliert per CSS auf die Breite; bei 340 px sind das gut 8 px je Linienabstand
  const lead = REPEAT_W + TIME_W;
  const tail = REPEAT_W;
  const bw = (W - lead - tail) / bar.length;
  const parts = [];
  parts.push(rect(0, y0 - (0.13 * SP) / 2, W, 0.13 * SP)); // die Linie
  parts.push(...repeat(0, y0, 'start'));
  parts.push(text(REPEAT_W + 0.3 * SP, y0 - 1 * SP, G.four), text(REPEAT_W + 0.3 * SP, y0 + 1 * SP, G.four));
  const beats = bar.map((code, i) => `<g class="nb" data-beat="${i}">${beat(code, lead + i * bw, bw, y0).join('')}</g>`);
  parts.push(...repeat(W - tail + 0.6 * SP, y0, 'end'));
  return `<svg class="notes" viewBox="0 0 ${f(W)} ${height}" role="img" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><g class="staff">${parts.join('')}</g>${beats.join('')}</svg>`;
}

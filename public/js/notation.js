// SPDX-License-Identifier: GPL-3.0-or-later
// Der Takt in Noten: eine Linie (Rhythmus ohne Tonhöhe), 4/4, Wiederholungszeichen, je Schlag ein Teil;
// jede Stelle eines Teils ist eine Note oder Pause (Sechzehntel bzw. Triolenachtel).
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
const STEM_W = 0.12;
const STEM_TOP = 3.5; // Hals nach oben, Länge vom Kopf aus
const BEAM_H = 0.5;
const BEAM_GAP = 0.25;
const THIN = 0.16;
const THICK = 0.5;

// Jede Stelle eines Teils ist eine Sechzehntel (4 Stellen) bzw. eine Triolenachtel (3 Stellen):
// 1 eine Note, 0 eine Pause dieses Werts. Punktierte Noten gibt es deshalb nicht. Pausen werden nur
// zusammengefasst, wo die Hälften des Schlags sichtbar bleiben: zwei Sechzehntelpausen auf einer
// Hälfte zur Achtelpause, ein ganzer Schlag Pause zur Viertelpause. In Triolen bleibt jede Pause einzeln.
const REST_GLYPH = { 4: { 1: 'rest16th', 2: 'rest8th', 4: 'restQuarter' }, 3: { 1: 'rest8th' } };

// Ein Teil zerlegt in Noten und Pausen: [{ k, len, rest }]; Noten haben immer len 1
export function events(code) {
  const n = code.length;
  if (!code.includes('1')) return [{ k: 0, len: n, rest: true }];
  const out = [];
  let k = 0;
  while (k < n) {
    if (code[k] === '1') { out.push({ k, len: 1, rest: false }); k++; continue; }
    let end = k;
    while (end < n && code[end] === '0') end++;
    while (k < end) {
      const len = n === 4 && k % 2 === 0 && end - k >= 2 ? 2 : 1;
      out.push({ k, len, rest: true });
      k += len;
    }
  }
  return out;
}

// Balken: Ab zwei Noten hängen alle Noten eines Schlags an einem Balken, auch über Pausen hinweg.
// Zweiter Balken bei Sechzehnteln: über direkt benachbarte Noten ganz, eine einzelne Note bekommt
// einen Stummel nach innen (die letzte nach links, sonst nach rechts).
export function beams(code) {
  const notes = events(code).filter((e) => !e.rest);
  if (notes.length < 2) return { beamed: [], second: [] };
  const second = [];
  if (code.length === 4) {
    let j = 0;
    while (j < notes.length) {
      let e = j;
      while (e + 1 < notes.length && notes[e + 1].k === notes[e].k + 1) e++;
      if (e > j) second.push({ from: j, to: e });
      else second.push({ from: j, to: j, stub: j === notes.length - 1 ? 'left' : 'right' });
      j = e + 1;
    }
  }
  return { beamed: notes, second };
}

const f = (v) => Math.round(v * 100) / 100;
const text = (x, y, g, extra = '') => `<text x="${f(x)}" y="${f(y)}"${extra}>${g}</text>`;
const rect = (x, y, w, h) => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"/>`;

// Ein Schlag ab x (SVG), Breite w; y0 ist die Linie. Gibt SVG-Teile zurück.
function beat(code, x, w, y0) {
  const n = code.length;
  const out = [];
  const pad = 0.5 * SP; // Luft zwischen den Schlägen
  const cell = (w - 2 * pad - 1.8 * SP) / (n - 1); // gleiche Abstände; hinten Platz für Kopf und Fähnchen
  const at = (k) => x + pad + k * cell;
  const up = (v) => y0 - v * SP; // SMuFL-Höhe in SVG-y
  const evs = events(code);
  if (evs.length === 1 && evs[0].rest) {
    out.push(text(x + w / 2 - 0.54 * SP, y0, G.restQuarter));
    return out;
  }
  const { beamed, second } = beams(code);
  const stemX = (e) => at(e.k) + (HEAD_W - STEM_W) * SP;
  let flagEnd = -Infinity; // eine Pause nicht ins Fähnchen der Note davor setzen
  for (const e of evs) {
    if (e.rest) {
      out.push(text(Math.max(at(e.k), flagEnd), y0, G[REST_GLYPH[n][e.len]]));
      continue;
    }
    out.push(text(at(e.k), y0, G.head));
    out.push(rect(stemX(e), up(STEM_TOP), STEM_W * SP, (STEM_TOP - 0.168) * SP));
    if (!beamed.length) {
      out.push(text(stemX(e), up(STEM_TOP + 0.04), n === 4 ? G.flag16 : G.flag8));
      flagEnd = stemX(e) + 1.35 * SP;
    }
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
  // Triole: immer eine 3; eine Klammer, wenn der Balken nicht von der ersten bis zur letzten Stelle reicht
  if (n === 3) {
    const top = up(STEM_TOP + 1.1);
    const left = x + pad;
    const right = at(n - 1) + HEAD_W * SP;
    const mid = (left + right) / 2;
    const allBeamed = code[0] === '1' && code[n - 1] === '1';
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
  const W = 46 * SP; // skaliert per CSS auf die Breite; bei 340 px knapp 8 px je Linienabstand, Platz für Fähnchen vor einer Pause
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

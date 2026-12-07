// Anschlag-Erkennung im Audio-Thread.
//
// Zwei Hörweisen:
//   'bass'  achtet nur auf Töne zwischen etwa 90 und 1300 Hz und dort auf neu
//           hinzukommende Energie im Frequenzbild ("spektraler Fluss"). Ein neuer Ton
//           wird so auch erkannt, während der vorige noch klingt. Die App spielt ihre
//           eigenen Töne in dieser Hörweise oberhalb von 2 kHz, damit sie sich über
//           Lautsprecher nicht selbst als Anschlag erkennt.
//           Ein Anschlag muss vier Dinge erfüllen: Es kommt genug Neues dazu (fluxMin),
//           und zwar in mehreren Teilen des Bands zugleich (breadthMin); der Ton danach
//           ist laut genug, gemessen an den Tönen des Spielers (reference) und an einem
//           festen Mindestpegel (threshold); und er klingt weiter. Bricht der Klang danach
//           ab, war es das Abdämpfen einer Saite.
//           Ausgemessen an Aufnahmen eines echten E-Basses und an einer Testaufnahme
//           aus der App (Bass über Lautsprecher im Raum, Töne der App im Hintergrund).
//   'hell'  achtet auf den hellen Einschwingvorgang (Klatschen, Schlagwerk). Hier
//           braucht es Kopfhörer, weil Klick und Hi-Hat genauso hell sind.
//
// Meldungen an die App:
//   { t, flux, level, kept }            gewerteter Anschlag
//   { damped, kept }                    als Abdämpfen verworfen
//   { weak, flux, level, why, gate }    gehört, aber nicht gewertet: 'leise', 'schwach' oder 'unruhig'

const N = 2048; // Fensterlänge für das Frequenzbild (43 ms bei 48 kHz): trennt die Obertöne benachbarter Töne
const HOP = 256; // alle 256 Abtastwerte ein neues Bild (gut 5 ms bei 48 kHz)
const BAND = [90, 1300]; // Hz

// Zuwachs im Frequenzbild
const LAG = 6; // verglichen wird mit dem Stand von vor sechs Bildern (gut 30 ms): So zählt der ganze Anstieg, nicht nur sein letzter Schritt
const LOOKBACK = 3; // und zwar mit dem Höchstwert aus drei Bildern dort, damit das Schwanken eines klingenden Tons nichts auslöst
const PART = 4; // das Band wird in Abschnitte von vier Frequenzstellen geteilt (knapp 100 Hz)
const PART_MIN = 0.3; // ab diesem Zuwachs zählt ein Abschnitt als beteiligt
const RELATIVE_FLOOR = 0.04; // Frequenzanteile unter 4 % des lautesten der letzten Zeit zählen kaum

// Was als Anschlag gilt (FLUX_MIN und BREADTH_MIN sind die Werte der Empfindlichkeit „mittel")
const FLUX_MIN = 6.5; // Mindest-Zuwachs
const BREADTH_MIN = 5; // in so vielen Abschnitten des Bands muss etwas dazukommen
const FLUX_RATIO = 4; // der Zuwachs muss so viel größer sein als das übliche Maß der letzten Bilder
const USUAL = 36; // so viele Bilder zurück reicht „üblich" (190 ms)
const RELATIVE_GATE = 0.08; // schon beim Einsetzen mindestens 8 % so laut wie das Lauteste der letzten Zeit
const CONFIRM = 4; // so viele Bilder abwarten, bis ein Gipfel feststeht und genug Signal danach vorliegt
const REFRACTORY = 0.06; // Sekunden Sperrzeit nach einem Anschlag
const ECHO = 0.12; // bis hierhin nach einem Anschlag zählt nur, was ähnlich stark ist ...
const ECHO_RATIO = 0.4; // ... nämlich mindestens 40 % seiner Stärke
const REF_GATE = 0.2; // ein Ton muss mindestens ein Fünftel so laut sein wie die Töne des Spielers sonst
const REF_DECAY = 0.99975; // die Bezugslautstärke halbiert sich in etwa 15 Sekunden ohne Töne
const APP_FROM = 2000; // Hz: darüber liegen die Töne der App
const APP_GATE = 0.01; // beim Kalibrieren: Spielt die App gerade, muss ein Ton mindestens 1 % so laut sein wie sie, denn ein Rest ihrer Töne kommt auch in den Tiefen an
const EARLY = 0.5; // liegt ein Ansatz schon beim Feststehen unter der Hälfte des Nötigen, wird er sofort verworfen
const WEAK_MIN = 3; // ab diesem Zuwachs wird ein nicht gewerteter Ansatz für die Diagnose gemeldet

// Zeit des Anschlags
const NEAR = 6; // grobe Zeit: Zuwachs gegenüber dem Höchstwert der sechs Bilder unmittelbar davor ...
const RECENT = 16; // ... und davon der Gipfel in den letzten 16 Bildern (85 ms)
const BLOCK = 64; // Abtastwerte je Energie-Block für die genaue Zeit (gut 1 ms)
const SEARCH = [0.025, 0.015]; // die genaue Zeit liegt höchstens so weit vor und nach der groben
const QUIET = 0.008; // ein Sprung zählt gegen den Höchstwert der 8 ms davor
const JUMP = 4; // und muss ihn um das Vierfache übertreffen
const SIDE = 9; // Ersatzweg: Blöcke davor und danach, die verglichen werden (12 ms)

// Abdämpfen einer klingenden Saite macht ein Geräusch, ist aber kein Anschlag. Der Unterschied:
// Nach einem Anschlag klingt ein Ton, nach dem Abdämpfen ist es still. Verglichen wird die
// Energie kurz vor dem Ereignis mit der Energie kurz danach.
const BEFORE = [0.045, 0.008]; // Sekunden vor dem Ereignis: von, bis
const AFTER = [0.06, 0.1]; // Sekunden nach dem Ereignis: von, bis
const DAMP = 0.25; // bleibt weniger als ein Viertel der Energie, war es ein Abdämpfen

// Tiefpass 2. Ordnung; vier hintereinander halten die hohen Töne der App aus der Energie heraus,
// an der die genaue Zeit und das Abdämpfen abgelesen werden.
function lowpass(fc) {
  const w = (2 * Math.PI * fc) / sampleRate;
  const alpha = Math.sin(w) / (2 * Math.SQRT1_2);
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  return { b0: (1 - cos) / 2 / a0, b1: (1 - cos) / a0, b2: (1 - cos) / 2 / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0, z1: 0, z2: 0 };
}

function run(f, x) {
  const y = f.b0 * x + f.z1;
  f.z1 = f.b1 * x - f.a1 * y + f.z2;
  f.z2 = f.b2 * x - f.a2 * y;
  return y;
}

class OnsetDetector extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.kind = o.kind === 'bass' ? 'bass' : 'hell';
    this.threshold = o.threshold || 0.012; // leisester Pegel, der überhaupt zählen darf
    this.fluxMin = o.fluxMin || FLUX_MIN; // wie viel Neues im Klang ein Anschlag bringen muss
    this.breadthMin = o.breadthMin || BREADTH_MIN; // und in wie vielen Teilen des Bands
    // Wie laut die Töne dieses Spielers sind. Kommt aus der Kalibrierung und wird beim Spielen
    // nachgeführt. Was weit darunter liegt (Griffgeräusche, Abdämpfen), zählt nicht als Anschlag.
    this.ref = o.reference || 0;
    // Solange diese Lautstärke unbekannt ist (beim Kalibrieren), schützt ein zweites Maß davor,
    // dass der Rest eines App-Tons als Anschlag zählt. Danach reicht der Vergleich mit dem Spieler,
    // und laute Hi-Hat oder Snare der App sollen keinen leisen Ton verdrängen.
    this.appGate = o.reference ? 0 : APP_GATE;
    this.alive = true;
    this.last = -1;
    this.port.onmessage = (e) => {
      if (e.data && e.data.stop) this.alive = false;
    };
    if (this.kind === 'bass') this.setupBass();
    else this.setupHell();
  }

  // ---------- Bass: spektraler Fluss im tiefen und mittleren Bereich ----------

  setupBass() {
    this.ring = new Float32Array(N);
    this.pos = 0;
    this.filled = 0;
    this.sinceHop = 0;
    this.hann = new Float32Array(N);
    for (let i = 0; i < N; i++) this.hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
    this.kLo = Math.max(1, Math.round((BAND[0] * N) / sampleRate));
    this.kHi = Math.round((BAND[1] * N) / sampleRate);
    // Tabellen für die schnelle Fourier-Transformation
    this.re = new Float32Array(N);
    this.im = new Float32Array(N);
    this.rev = new Uint16Array(N);
    const bits = Math.log2(N);
    for (let i = 0; i < N; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.twCos = new Float32Array(N / 2);
    this.twSin = new Float32Array(N / 2);
    for (let i = 0; i < N / 2; i++) {
      this.twCos[i] = Math.cos((2 * Math.PI * i) / N);
      this.twSin[i] = Math.sin((2 * Math.PI * i) / N);
    }
    this.history = []; // die letzten Frequenzbilder (logarithmische Beträge)
    this.kApp = Math.round((APP_FROM * N) / sampleRate);
    this.his = []; // Lautstärke oberhalb von 2 kHz in den letzten Bildern
    this.ampHistory = []; // dieselben Bilder mit den Amplituden selbst
    this.before = new Float32Array(this.kHi - this.kLo + 1);
    this.fluxes = []; // die letzten Fluss-Werte, für das übliche Maß
    this.pending = null; // möglicher Anschlag, wartet auf Bestätigung als Gipfel
    this.lastFlux = 0; // Stärke des letzten Anschlags
    this.recent = []; // [Zeit, scharfer Zuwachs] der letzten Bilder, für die grobe Zeit
    this.parts = new Float32Array(Math.ceil((this.kHi - this.kLo + 1) / PART)); // Zuwachs je Abschnitt des Bands
    this.waiting = []; // zeitlich bestimmte Anschläge, die noch auf den Klang danach warten
    this.weak = null; // stärkster Zuwachs, der nicht für einen Anschlag gereicht hat
    this.peak = 0; // lautester Frequenzanteil der letzten Zeit
    // Für die genaue Zeit: Energie des tiefpassgefilterten Signals in kurzen Blöcken
    this.lp = [lowpass(900), lowpass(900), lowpass(900), lowpass(900)];
    this.acc = 0;
    this.accCount = 0;
    this.energy = new Float32Array(256); // gut 340 ms
    this.energyEnd = new Float64Array(256); // Endzeit jedes Blocks
    this.ePos = 0;
  }

  bassFrame(tEnd) {
    // Fenster in zeitlicher Reihenfolge zusammensetzen und transformieren
    const re = this.re;
    const im = this.im;
    for (let i = 0; i < N; i++) {
      re[this.rev[i]] = this.ring[(this.pos + i) % N] * this.hann[i];
      im[i] = 0;
    }
    for (let size = 2; size <= N; size *= 2) {
      const half = size / 2;
      const stride = N / size;
      for (let start = 0; start < N; start += size) {
        for (let k = 0; k < half; k++) {
          const c = this.twCos[k * stride];
          const sn = this.twSin[k * stride];
          const a = start + k;
          const b = a + half;
          const tr = re[b] * c + im[b] * sn;
          const ti = im[b] * c - re[b] * sn;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
    const bins = this.kHi - this.kLo + 1;
    const mags = new Float32Array(bins);
    const amps = new Float32Array(bins);
    // Unter dieser Größe zählt ein Frequenzanteil kaum: So lösen Rauschen und schwache Reste
    // anderer Klänge nichts aus. Die Grenze wächst mit der Lautstärke des Instruments.
    const floor = Math.max(this.threshold, this.peak) * RELATIVE_FLOOR;
    let level = 0;
    for (let b = 0; b < bins; b++) {
      const k = this.kLo + b;
      const amp = (Math.sqrt(re[k] * re[k] + im[k] * im[k]) * 4) / N; // etwa die Amplitude dieses Anteils
      level = Math.max(level, amp);
      amps[b] = amp;
      mags[b] = Math.log1p(amp / floor);
    }
    this.peak = Math.max(level, this.peak * 0.995); // klingt in etwa einer Sekunde ab
    this.ref *= REF_DECAY;
    // Wie laut es gerade oberhalb von 2 kHz ist, wo die Töne der App liegen
    let hi = 0;
    for (let k = this.kApp; k < N / 2; k++) hi += re[k] * re[k] + im[k] * im[k];
    hi = (Math.sqrt(hi) * 4) / N;
    this.his.push(hi);
    if (this.his.length > RECENT) this.his.shift();
    for (const c of this.waiting) {
      c.rise = Math.max(c.rise, this.riseOver(amps, c.base)); // wie viel lauter als vor dem Anschlag
      if (hi > c.hi) c.hi = hi; // und das Lauteste, was die App um den Anschlag herum gespielt hat
    }
    if (this.pending) this.pending.rise = Math.max(this.pending.rise, this.riseOver(amps, this.pending.base));
    // Zuwachs je Frequenzanteil gegenüber dem Höchstwert der letzten Bilder. Ein klingender Ton
    // schwankt im Frequenzbild leicht; der Höchstwert fängt das ab, nur wirklich Neues zählt.
    let flux = 0;
    // Daneben der Zuwachs gegenüber den unmittelbar letzten Bildern: Er ist klein, aber sein Gipfel
    // sitzt näher am Anschlag und dient als grobe Zeit.
    let sharp = 0;
    this.parts.fill(0);
    const depth = LAG + LOOKBACK - 1;
    // Der Stand vor einem möglichen Anschlag: je Frequenzanteil das Lauteste aus denselben alten Bildern
    const before = this.before;
    before.fill(0);
    if (this.history.length === depth) {
      for (let b = 0; b < bins; b++) {
        let top = 0;
        for (let h = 0; h < LOOKBACK; h++) {
          if (this.history[h][b] > top) top = this.history[h][b];
          if (this.ampHistory[h][b] > before[b]) before[b] = this.ampHistory[h][b];
        }
        if (mags[b] > top) {
          flux += mags[b] - top;
          this.parts[Math.floor(b / PART)] += mags[b] - top;
        }
        let near = 0;
        for (let h = depth - NEAR; h < depth; h++) if (this.history[h][b] > near) near = this.history[h][b];
        if (mags[b] > near) sharp += mags[b] - near;
      }
    }
    this.history.push(mags);
    if (this.history.length > depth) this.history.shift();
    this.ampHistory.push(amps);
    if (this.ampHistory.length > depth) this.ampHistory.shift();
    // In wie vielen Abschnitten des Bands kam etwas dazu? Ein Anschlag regt viele Obertöne zugleich an.
    let breadth = 0;
    for (const v of this.parts) if (v > PART_MIN) breadth++;

    // Das untere Viertel der letzten Werte: Es bleibt unten, auch wenn schnelle Töne dicht folgen
    // und jeder davon den Zuwachs für etliche Bilder hochzieht.
    const sorted = [...this.fluxes].sort((a, x) => a - x);
    const usual = sorted.length ? sorted[Math.floor(sorted.length / 4)] : 0;
    this.fluxes.push(flux);
    if (this.fluxes.length > USUAL) this.fluxes.shift();

    // Ein Anschlag ist der Gipfel des Zuwachses. Das Frequenzbild sagt, dass etwas Neues kam,
    // aber nur auf etwa 20 ms genau wann. Die genaue Zeit liefert danach refine().
    const t = tEnd - N / 2 / sampleRate;
    this.recent.push([t, sharp]);
    if (this.recent.length > RECENT) this.recent.shift();
    if (this.pending) {
      if (flux > this.pending.flux) {
        this.pending.flux = flux;
        this.pending.waited = 0;
      } else if (++this.pending.waited >= CONFIRM) {
        // grobe Zeit: der schärfste Zuwachs in den Bildern rund um den Gipfel
        let coarse = this.recent[0];
        for (const r of this.recent) if (r[1] > coarse[1]) coarse = r;
        const at = this.refine(coarse[0]);
        // Ein tiefer Ton baut sich über Zehntelsekunden auf; das sieht wie ein zweiter, schwacher
        // Anschlag aus. Kurz nach einem Anschlag zählt deshalb nur, was ähnlich stark ist.
        const echo = at - this.last < ECHO && this.pending.flux < ECHO_RATIO * this.lastFlux;
        const hiNow = Math.max(...this.his);
        const need = this.needed(hiNow);
        if (this.pending.rise <= EARLY * need) {
          // Schon jetzt klar zu leise (Rest eines App-Tons, Griffgeräusch): gleich verwerfen, ohne
          // die Sperrzeit auszulösen. Sonst ginge ein Ton verloren, der kurz danach gespielt wird.
          this.port.postMessage({ weak: at, flux: this.pending.flux, level: this.pending.rise, why: 'leise', gate: need });
        } else if (at - this.last >= REFRACTORY && !echo) {
          this.last = at;
          this.lastFlux = this.pending.flux;
          this.waiting.push({ t: at, flux: this.pending.flux, rise: this.pending.rise, base: this.pending.base, hi: hiNow });
        }
        this.pending = null;
      }
      return;
    }
    // Am Beginn eines Anschlags ist der Pegel noch klein; ob der Ton laut genug ist, entscheidet release().
    const gate = Math.max(this.threshold * 0.5, this.peak * RELATIVE_GATE);
    if (flux >= this.fluxMin && breadth >= this.breadthMin && flux > FLUX_RATIO * usual && level > gate && t - this.last >= REFRACTORY) {
      this.pending = { flux, waited: 0, base: before.slice(), rise: this.riseOver(amps, before) };
      this.weak = null; // war nur der Anlauf zu diesem Anschlag
      return;
    }
    // Für die Diagnose: etwas Neues war da, hat aber nicht gereicht. Gemeldet wird der Gipfel.
    if (flux >= WEAK_MIN && level > gate * 0.25 && t - this.last >= REFRACTORY) {
      if (!this.weak || flux > this.weak.flux) {
        const why = level <= gate ? 'leise' : flux < this.fluxMin || breadth < this.breadthMin ? 'schwach' : 'unruhig';
        this.weak = { weak: t, flux, level, why, gate };
      }
    } else if (this.weak) {
      this.port.postMessage(this.weak);
      this.weak = null;
    }
  }

  // Genaue Zeit des Anschlags. Das Frequenzbild trifft sie nur auf etwa 20 ms. Gesucht wird
  // deshalb in der Energie selbst: die erste Stelle, an der sie deutlich über alles steigt, was
  // in den Millisekunden davor war. Tiefe Töne kommen als Folge von Stößen im Abstand ihrer
  // Periode an; der Anschlag ist der erste Stoß, nicht der stärkste.
  refine(coarse) {
    const size = this.energy.length;
    const blockDur = BLOCK / sampleRate;
    const lo = Math.round(SEARCH[0] / blockDur);
    const hi = Math.round(SEARCH[1] / blockDur);
    const quiet = Math.round(QUIET / blockDur);
    // Block, in dem die grobe Zeit liegt
    let c = -1;
    for (let back = 1; back < size; back++) {
      const i = (this.ePos - back + size) % size;
      if (this.energyEnd[i] - blockDur <= coarse) { c = i; break; }
    }
    if (c < 0) return coarse;
    const at = (k) => this.energy[(c + k + size * 4) % size];
    const startOf = (k) => this.energyEnd[(c + k + size * 4) % size] - blockDur;
    const tiny = (this.threshold * 0.05) ** 2 * BLOCK;
    let top = 0;
    for (let k = -lo; k <= hi + SIDE; k++) top = Math.max(top, at(k));
    for (let k = -lo; k <= hi; k++) {
      const here = Math.max(at(k), at(k + 1));
      if (here < top * 0.05) continue;
      let prior = 0;
      for (let q = 1; q <= quiet; q++) prior = Math.max(prior, at(k - q));
      if (here > JUMP * (prior + tiny)) return startOf(k);
    }
    // Kein klarer Sprung (der alte Ton klingt gleich laut weiter): die Stelle des stärksten Anstiegs.
    let best = coarse;
    let bestRatio = 0;
    for (let k = -lo; k <= hi; k++) {
      let after = 0;
      let before = 0;
      for (let q = 0; q < SIDE; q++) { after += at(k + q); before += at(k - 1 - q); }
      const ratio = (after + tiny * SIDE) / (before + tiny * SIDE);
      if (ratio > bestRatio) { bestRatio = ratio; best = startOf(k); }
    }
    return best;
  }

  // Mittlere Energie der Blöcke, die zwischen t0 und t1 enden.
  meanEnergy(t0, t1) {
    const size = this.energy.length;
    let sum = 0;
    let n = 0;
    for (let back = 1; back <= size; back++) {
      const i = (this.ePos - back + size) % size;
      const end = this.energyEnd[i];
      if (end <= t0) break;
      if (end <= t1) { sum += this.energy[i]; n++; }
    }
    return n ? sum / n : 0;
  }

  // Wie laut ein Anschlag ist: der größte Zuwachs eines Frequenzanteils gegenüber dem Stand davor.
  // Der bloße Pegel taugt dafür nicht, denn klingt noch ein Ton, wäre jedes leise Geräusch „laut".
  riseOver(amps, base) {
    let rise = 0;
    for (let b = 0; b < amps.length; b++) if (amps[b] - base[b] > rise) rise = amps[b] - base[b];
    return rise;
  }

  // So laut muss ein Anschlag mindestens sein: fester Mindestpegel, ein Fünftel der Töne des
  // Spielers und, solange deren Lautstärke unbekannt ist, ein Hundertstel dessen, was die App gerade spielt.
  needed(hi) {
    return Math.max(this.threshold, this.ref * REF_GATE, hi * this.appGate);
  }

  // Meldet wartende Anschläge, sobald genug Klang danach vorliegt, und sortiert das Abdämpfen aus.
  release(now) {
    while (this.waiting.length && now >= this.waiting[0].t + AFTER[1]) {
      const c = this.waiting.shift();
      const before = this.meanEnergy(c.t - BEFORE[0], c.t - BEFORE[1]);
      const after = this.meanEnergy(c.t + AFTER[0], c.t + AFTER[1]);
      const kept = after / (before + 1e-12);
      const gate = this.needed(c.hi);
      if (c.rise <= gate) {
        this.port.postMessage({ weak: c.t, flux: c.flux, level: c.rise, why: 'leise', gate });
      } else if (kept < DAMP) {
        this.port.postMessage({ damped: c.t, kept });
      } else {
        if (c.rise > this.ref) this.ref = c.rise;
        this.port.postMessage({ t: c.t, flux: c.flux, level: c.rise, kept, hi: c.hi });
      }
    }
  }

  // ---------- Hell: Anstieg der Hüllkurve des differenzierten Signals ----------

  setupHell() {
    this.prev = 0;
    this.env = 0;
    this.valley = 0;
    this.up = 1 - Math.exp(-1 / (0.001 * sampleRate));
    this.down = 1 - Math.exp(-1 / (0.015 * sampleRate));
    this.creep = Math.exp(1 / (0.2 * sampleRate)); // das Tal steigt langsam nach
  }

  hellSample(x, t) {
    const v = Math.abs(x - this.prev);
    this.prev = x;
    this.env += (v > this.env ? this.up : this.down) * (v - this.env);
    if (t - this.last < 0.07) {
      // Direkt nach einem Anschlag folgt das Tal der Hüllkurve, damit ihr Gipfel nicht noch einmal auslöst.
      this.valley = this.env;
      return;
    }
    if (this.env > this.threshold && this.env > 3 * this.valley) {
      this.last = t;
      this.valley = this.env;
      this.port.postMessage({ t });
      return;
    }
    this.valley = Math.min(this.env, this.valley * this.creep + 1e-9);
  }

  process(inputs) {
    if (!this.alive) return false; // gibt den Prozessor frei
    const x = inputs[0] && inputs[0][0];
    if (!x) return true;
    if (this.kind === 'hell') {
      for (let i = 0; i < x.length; i++) this.hellSample(x[i], currentTime + i / sampleRate);
      return true;
    }
    for (let i = 0; i < x.length; i++) {
      let y = x[i];
      for (const f of this.lp) y = run(f, y);
      this.acc += y * y;
      if (++this.accCount === BLOCK) {
        this.energy[this.ePos] = this.acc;
        this.energyEnd[this.ePos] = currentTime + (i + 1) / sampleRate;
        this.ePos = (this.ePos + 1) % this.energy.length;
        this.acc = 0;
        this.accCount = 0;
        if (this.waiting.length) this.release(currentTime + (i + 1) / sampleRate);
      }
      this.ring[this.pos] = x[i];
      this.pos = (this.pos + 1) % N;
      if (this.filled < N) this.filled++;
      if (++this.sinceHop >= HOP && this.filled === N) {
        this.sinceHop = 0;
        this.bassFrame(currentTime + (i + 1) / sampleRate);
      }
    }
    return true;
  }
}

registerProcessor('onset-detector', OnsetDetector);

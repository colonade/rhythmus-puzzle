// SPDX-License-Identifier: GPL-3.0-or-later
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
//           Die genaue Zeit steht erst fest, wenn gut eine Zehntelsekunde Klang danach
//           vorliegt (refine). Damit die Anzeige trotzdem schnell reagiert, kommt vorher
//           eine vorläufige Meldung mit der groben Zeit.
//           Ausgemessen an Aufnahmen eines echten E-Basses und an einer Testaufnahme
//           aus der App (Bass über Lautsprecher im Raum, Töne der App im Hintergrund).
//   'hell'  achtet auf den hellen Einschwingvorgang (Klatschen, Schlagwerk). Hier
//           braucht es Kopfhörer, weil Klick und Hi-Hat genauso hell sind.
//
// Alle Zeiten sind Zeiten der Audio-Uhr (currentTime) und auf den Abtastwert genau
// gerechnet. Bei 88,2 bis 192 kHz rechnet die Hörweise Bass das Signal zuerst auf 44,1 oder
// 48 kHz herunter (Mittel aus 2 oder 4 Werten); das spart Rechenzeit im Audio-Thread, und
// alles Weitere läuft wie bei 44,1 oder 48 kHz. Darunter wachsen die Größen mit der Rate mit.
//
// Meldungen an die App:
//   { t, flux, level, kept, hi }        gewerteter Anschlag (level: wie viel lauter als davor)
//   { pending, flux }                   vorläufig: ein Anschlag um diese Zeit, noch nicht geprüft
//   { damped, kept }                    als Abdämpfen verworfen
//   { weak, flux, level, why, gate }    gehört, aber nicht gewertet: 'leise', 'schwach' oder 'unruhig'

// 1 bei 44,1 und 48 kHz, 2 bei 88,2 und 96 kHz, 4 bei 192 kHz, 1/2 bei 22,05 und 24 kHz
const SCALE = 2 ** Math.max(-2, Math.min(2, Math.round(Math.log2(sampleRate / 48000))));
const DECIM = SCALE >= 2 ? SCALE : 1; // so viele Abtastwerte werden zu einem gemittelt
const RATE = sampleRate / DECIM; // Rate, mit der die Hörweise Bass rechnet
const SIZE = SCALE >= 2 ? 1 : SCALE; // Größen in Abtastwerten wachsen nur unterhalb von 44,1 kHz mit
const N = 2048 * SIZE; // Fensterlänge für das Frequenzbild (43 ms): trennt die Obertöne benachbarter Töne
const HOP = 256 * SIZE; // alle gut 5 ms ein neues Bild
const BAND = [40, 1300]; // Hz: ab 40 Hz, damit der Grundton tiefer Töne (E 41 Hz, A 55 Hz) mitzählt

// Zuwachs im Frequenzbild
const LAG = 6; // verglichen wird mit dem Stand von vor sechs Bildern (gut 30 ms): So zählt der ganze Anstieg, nicht nur sein letzter Schritt
const LOOKBACK = 3; // und zwar mit dem Höchstwert aus drei Bildern dort, damit das Schwanken eines klingenden Tons nichts auslöst
const DEPTH = LAG + LOOKBACK - 1; // so viele frühere Bilder werden aufgehoben
const PART = 4; // das Band wird in Abschnitte von vier Frequenzstellen geteilt (knapp 100 Hz)
const PART_MIN = 0.3; // ab diesem Zuwachs zählt ein Abschnitt als beteiligt
const RELATIVE_FLOOR = 0.04; // Frequenzanteile unter 4 % des lautesten der letzten Zeit zählen kaum

// Was als Anschlag gilt (FLUX_MIN und BREADTH_MIN sind die Werte der Empfindlichkeit „mittel")
const FLUX_MIN = 6.5; // Mindest-Zuwachs
const BREADTH_MIN = 5; // in so vielen Abschnitten des Bands muss etwas dazukommen
const FLUX_RATIO = 4; // der Zuwachs muss so viel größer sein als das übliche Maß der letzten Bilder
const USUAL = 36; // so viele Bilder zurück reicht „üblich" (190 ms)
const RELATIVE_GATE = 0.08; // schon beim Einsetzen mindestens 8 % so laut wie das Lauteste der letzten Zeit
const CONFIRM = 4; // so viele Bilder abwarten, bis ein Gipfel feststeht
const REFRACTORY = 0.06; // Sekunden Sperrzeit nach einem Anschlag
const ECHO = 0.14; // bis hierhin nach einem Anschlag (gemessen an der groben Zeit) zählt nur, was ähnlich stark ist ...
const ECHO_MIN = 0.05; // bei schnellem Tempo kürzer, aber nie unter 50 ms
const ECHO_SHARE = 0.6; // höchstens 60 % einer Sechzehntel (die App nennt das Tempo)
const ECHO_RATIO = 0.4; // ... nämlich mindestens 40 % seiner Stärke
// Bezugslautstärke: wie laut der Spieler üblicherweise anschlägt. Früher war das der lauteste Ton,
// der nur langsam abklang (halbiert in 15 s). Ein harter erster Ton oder ein Handy, das nach der
// Stille des Einzählens die Mikrofon-Lautstärke herunterregelt, sperrte dann alle folgenden Töne
// als „leise". Jetzt: der Median der letzten Töne, der ohne Töne in wenigen Sekunden abklingt.
const REF_GATE = 0.2; // ein Ton muss mindestens ein Fünftel so laut sein wie die Töne des Spielers sonst ...
const REF_GATE_NEAR = 0.06; // ... nahe einem erwarteten Ton reicht ein Sechzehntel (Griffgeräusche liegen selten genau dort)
const REF_KEEP = 12; // so viele der letzten Töne bilden die Bezugslautstärke
const REF_HALF = 4; // Sekunden, in denen sie sich ohne gewertete Töne halbiert
const APP_FROM = 2000; // Hz: darüber liegen die Töne der App
const APP_GATE = 0.01; // beim Kalibrieren: Spielt die App gerade, muss ein Ton mindestens 1 % so laut sein wie sie, denn ein Rest ihrer Töne kommt auch in den Tiefen an
// Eigene Töne der App über Lautsprecher: Sie liegen über 2 kHz, aber ein kleiner Rest kommt auch
// in den Tiefen an (Lautsprecher und Gehäuse klirren). Wie groß dieser Rest im Verhältnis ist, lernt
// die Erkennung beim Einzählen, wo nur die App spielt. Danach zählt ein Anschlag, während die App
// spielt, nur, wenn er deutlich mehr ist als dieser Rest.
const LEAK_MARGIN = 3; // so viel lauter als der zu erwartende Rest muss ein Anschlag sein ...
const LEAK_MARGIN_NEAR = 1.5; // ... nahe einem erwarteten Ton weniger: Dort spielt die App ihren Vorspiel-Ton mit
const LEAK_MAX = 0.25; // mehr Rest ist unglaubwürdig (dann hat jemand im Einzählen gespielt)
const LEAK_MIN_N = 2; // so viele App-Töne im Einzählen braucht es zum Lernen
// Erwartete Töne: Die App sagt, wann laut Takt ein Ton kommen soll (schon um den gemessenen Versatz
// verschoben). Wird derselbe Ton noch einmal angeschlagen, während er klingt, kommt im Frequenzbild
// kaum Neues dazu, oft nur ein Drittel bis die Hälfte des Üblichen (an einer Aufnahme mit dem Bass
// über den Verstärker ausgemessen). In der Nähe eines erwarteten Tons reicht deshalb weniger Neues.
// Außerhalb bleibt alles streng, damit ein klingender Ton nicht als zweiter zählt.
const EXPECT_BEFORE = 0.06; // so lange vor einem erwarteten Ton (grobe Zeit liegt eher später) ...
const EXPECT_AFTER = 0.12; // ... und bis so lange danach gilt die Erleichterung
const EXPECT_FLUX = 3; // so viel Neues reicht dann
const EXPECT_BREADTH = 2; // in so vielen Abschnitten des Bands
const EARLY = 0.5; // liegt ein Ansatz schon beim Feststehen unter der Hälfte des Nötigen, wird er sofort verworfen
const WEAK_MIN = 3; // ab diesem Zuwachs wird ein nicht gewerteter Ansatz für die Diagnose gemeldet

// Zeit des Anschlags
const NEAR = 6; // grobe Zeit: Zuwachs gegenüber dem Höchstwert der sechs Bilder unmittelbar davor ...
const RECENT = 16; // ... und davon der Gipfel in den letzten 16 Bildern (85 ms)
const COARSE_LATE = 0.015; // die grobe Zeit liegt im Mittel so viel nach dem Anschlag (nur für die vorläufige Meldung)
const BLOCK = 64 * SIZE; // Abtastwerte je Energie-Block für die genaue Zeit (gut 1 ms)
const ENERGY_SPAN = 0.4; // so viele Sekunden Energie-Blöcke werden aufgehoben
const PERIOD = 0.026; // Energie wird über so lange Abschnitte verglichen: eine Schwingung des tiefen E (24 ms) passt hinein
const FINE_SPAN = 0.04; // die genaue Zeit liegt höchstens so weit vor oder nach der groben
const FINE_PEAK = 0.8; // der früheste Gipfel des Verhältnisses, der mindestens 80 % des höchsten erreicht
const FINE_BACK = 0.026; // bis zu einer Periode davor wird nach einem Sprung aus der Stille gesucht
const FINE_AFTER = 0.012; // ... und bis kurz danach: Beginnt der Ton aus der Stille, liegt der Gipfel oft etwas zu früh
const FINE_REL = 0.15; // der Sprung muss mindestens 15 % des Lautesten in der Nähe erreichen ...
const FINE_JUMP = 10; // ... das Zehnfache der 8 ms davor ...
const FINE_RATIO = 0.3; // ... und an seiner Stelle ein Verhältnis von mindestens 30 % des Gipfels haben
const SILENT = 0.01; // vor dem Suchbereich weniger als 1 % der Energie des Tons: Er kommt aus der Stille
const FINE_NEW = 1.5; // erst ab so viel mehr Energie als eine Schwingung davor gilt das als neuer Ton
const JUMP_SEARCH = [0.025, 0.015]; // sonst: erster Sprung in diesem Bereich um die grobe Zeit
const QUIET = 0.008; // „davor" heißt: der Höchstwert der 8 ms davor
const LATE = 0.13; // so lange nach der groben Zeit liegt genug Klang für genaue Zeit und Abdämpf-Prüfung vor

// Kammfilter gegen die Stöße des alten Tons. Ein klingender tiefer Ton wiederholt sich mit seiner
// Schwingung fast genau; zieht man ihn um eine Schwingung verschoben von sich ab, bleibt kaum etwas.
// Ein neuer Anschlag dagegen lässt einen deutlichen Rest. Gerechnet wird auf dem tiefpassgefilterten
// Signal mit einem Viertel der Rate (12 kHz).
const Y_DECIM = 4;
const PERIOD_RANGE = [0.009, 0.034]; // gesuchte Schwingungsdauer: G-Saite bis tiefes H
const PERIOD_WINDOW = [0.1, 0.045]; // ermittelt in diesem Abschnitt vor der groben Zeit (von, bis)
const PERIODIC = 0.5; // ab dieser Ähnlichkeit (Korrelation) gilt der alte Ton als gleichmäßig klingend
const GONE = 0.1; // ist es in den 8 ms davor so viel leiser als vorhergesagt, war der alte Ton abgedämpft
const NEW_SHARE = 0.5; // so viel der Energie eines Sprungs muss neu sein (nicht vom alten Ton)
const REST_JUMP = 4; // der Rest muss gegenüber den 8 ms davor so stark springen ...
const REST_SHARE = 0.3; // ... einen solchen Anteil der Energie ausmachen ...
const REST_KEPT = 0.3; // ... und danach darf es nicht viel leiser werden als vorhergesagt (sonst: Abdämpfen)

// Abdämpfen einer klingenden Saite macht ein Geräusch, ist aber kein Anschlag. Der Unterschied:
// Nach einem Anschlag klingt ein Ton, nach dem Abdämpfen ist es still. Verglichen wird die
// Energie kurz vor dem Ereignis mit der Energie kurz danach.
const BEFORE = [0.045, 0.008]; // Sekunden vor dem Ereignis: von, bis
const AFTER = [0.06, 0.1]; // Sekunden nach dem Ereignis: von, bis
const DAMP = 0.25; // bleibt weniger als ein Viertel der Energie, war es ein Abdämpfen
// Kurzer dumpfer Schlag ohne Ton (Fuß, der mitklopft; Klopfen auf den Korpus): Er fällt nach dem
// Anschlag schnell ab, ein Basston hält. Gemessen an einer Aufnahme (Bass über Verstärker, Fuß
// auf dem Boden): 60–90 ms nach dem Anschlag waren Fußschläge 10 bis 12 dB leiser als in den ersten
// 40 ms, Basstöne höchstens 3 dB, auch kurz nach einem Wiederanschlag.
const THUMP_AT = [0.06, 0.09]; // hier wird nachgesehen (Sekunden nach dem Anschlag) ...
const THUMP_RATIO = 0.2; // ... und ist weniger als ein Fünftel der Energie der ersten 40 ms übrig (−7 dB), zählt es nicht
const THUMP_SPIKE = 8; // klang vorher ein Ton: Der Schlag war mindestens achtmal so laut wie er (ein Wiederanschlag derselben Saite: zwei- bis fünfmal) ...
const THUMP_BACK = 1.3; // ... und danach ist es kaum lauter als vorher: nichts Neues klingt

// Ein einzelner ungültiger Abtastwert (NaN, unendlich) würde die Filter für immer vergiften.
const LIMIT = 8;
const LEVEL_BLOCKS = 4; // je so viele Blöcke zu 128 Werten ein Pegel für die Anzeige

// Tiefpass 2. Ordnung; vier hintereinander halten die hohen Töne der App aus der Energie heraus,
// an der die genaue Zeit und das Abdämpfen abgelesen werden.
function lowpass(fc, rate) {
  const w = (2 * Math.PI * fc) / rate;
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
    // 'capture': keine Erkennung, nur die Aufnahme in Stücken weiterreichen (Messen ohne Spielen)
    this.kind = o.kind === 'bass' || o.kind === 'capture' ? o.kind : 'hell';
    this.threshold = o.threshold || 0.012; // leisester Pegel, der überhaupt zählen darf
    this.fluxMin = o.fluxMin || FLUX_MIN; // wie viel Neues im Klang ein Anschlag bringen muss
    this.breadthMin = o.breadthMin || BREADTH_MIN; // und in wie vielen Teilen des Bands
    // Wie laut die Töne dieses Spielers sind. Kommt aus der Kalibrierung und wird beim Spielen
    // nachgeführt. Was weit darunter liegt (Griffgeräusche, Abdämpfen), zählt nicht als Anschlag.
    this.ref = o.reference || 0;
    this.refs = []; // die letzten gewerteten Töne: Anstieg r und Bild f
    this.refDecay = Math.pow(0.5, HOP / RATE / REF_HALF); // je Bild
    // Solange diese Lautstärke unbekannt ist (beim Kalibrieren), schützt ein zweites Maß davor,
    // dass der Rest eines App-Tons als Anschlag zählt. Danach reicht der Vergleich mit dem Spieler,
    // und laute Hi-Hat oder Snare der App sollen keinen leisen Ton verdrängen.
    this.appGate = o.reference ? 0 : APP_GATE;
    this.leak = Math.min(LEAK_MAX, o.leak > 0 ? o.leak : 0); // gelernter Rest der App-Töne (Verhältnis)
    // Bis zu dieser Zeit (Audio-Uhr) spielt nur die App. Die App nennt sie erst kurz vor dem ersten
    // gewerteten Schlag; bis dahin wird alles gesammelt. -1: fertig gelernt.
    this.learnUntil = Infinity;
    this.leaks = [];
    this.alive = true;
    this.last = -1;
    // Aufnahme zusätzlich zur Erkennung (Messtöne beim Tippen-Messen und beim Einzählen).
    // Die App schaltet sie ab, sobald sie die Messtöne hat.
    this.capturing = !!o.capture;
    // Pegel für die Eingangsanzeige beim Bewerten: höchster Ausschlag je LEVEL_BLOCKS Blöcke (~11 ms).
    this.level = !!o.level;
    this.lvPeak = 0;
    this.lvBlocks = 0;
    this.port.onmessage = (e) => {
      if (e.data && e.data.stop) this.alive = false;
      if (e.data && e.data.capture === false) this.capturing = false;
      if (e.data && e.data.learnUntil !== undefined) this.learnUntil = e.data.learnUntil;
      if (e.data && e.data.expect !== undefined) this.expectAt(e.data.expect);
      if (e.data && e.data.bpm > 0) this.echo = Math.max(ECHO_MIN, Math.min(ECHO, (ECHO_SHARE * 15) / e.data.bpm));
    };
    // Die App prüft damit, ob dieser Programmteil zu ihrer Fassung passt.
    this.port.postMessage({ ready: true, version: '0.57.1' });
    if (this.kind === 'bass') this.setupBass();
    else if (this.kind !== 'capture') this.setupHell();
    if (this.kind === 'capture' || this.capturing) this.setupCapture();
  }

  // ---------- Aufnahme für „Messen ohne Spielen" ----------

  setupCapture() {
    this.cap = new Float32Array(2048);
    this.capN = 0;
    this.capFrom = 0;
  }

  captureBlock(x, t0, rate) {
    for (let i = 0; i < x.length; i++) {
      if (this.capN === 0) this.capFrom = t0 + i / rate; // Zeit des ersten Abtastwerts im Stück
      const v = x[i];
      this.cap[this.capN++] = v > -LIMIT && v < LIMIT ? v : 0;
      if (this.capN === this.cap.length) {
        this.port.postMessage({ cap: this.cap, from: this.capFrom }, [this.cap.buffer]);
        this.cap = new Float32Array(2048);
        this.capN = 0;
      }
    }
  }

  levelBlock(x, end) {
    let peak = this.lvPeak;
    for (let i = 0; i < x.length; i++) {
      const a = x[i] < 0 ? -x[i] : x[i];
      if (a > peak && a < LIMIT) peak = a;
    }
    this.lvPeak = peak;
    if (++this.lvBlocks < LEVEL_BLOCKS) return;
    this.port.postMessage({ lv: peak, at: end });
    this.lvPeak = 0;
    this.lvBlocks = 0;
  }

  // ---------- Bass: spektraler Fluss im tiefen und mittleren Bereich ----------

  setupBass() {
    this.ring = new Float32Array(N);
    this.pos = 0;
    this.filled = 0;
    this.sinceHop = 0;
    this.hann = new Float32Array(N);
    for (let i = 0; i < N; i++) this.hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
    this.kLo = Math.max(1, Math.round((BAND[0] * N) / RATE));
    this.kHi = Math.round((BAND[1] * N) / RATE);
    this.kApp = Math.round((APP_FROM * N) / RATE);
    this.dSum = 0; // Herunterrechnen: Summe und Zahl der bisher gesammelten Werte
    this.dCount = 0;
    const bins = this.kHi - this.kLo + 1;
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
    // Alles, was laufend gebraucht wird, liegt fest bereit: Im Audio-Thread wird kein Speicher
    // angelegt, sonst könnte das Aufräumen des Browsers dort Aussetzer verursachen.
    this.mags = []; // die letzten Frequenzbilder, logarithmisch, im Kreis
    this.amps = []; // dieselben mit den Amplituden selbst
    for (let h = 0; h <= DEPTH; h++) {
      this.mags.push(new Float32Array(bins));
      this.amps.push(new Float32Array(bins));
    }
    this.row = 0; // Platz des neuesten Bilds
    this.frames = 0; // wie viele Bilder es schon gab
    this.before = new Float32Array(bins); // Stand vor einem möglichen Anschlag
    this.fluxes = new Float32Array(USUAL); // die letzten Fluss-Werte, für das übliche Maß
    this.sorted = new Float32Array(USUAL);
    this.fluxCount = 0;
    this.fluxPos = 0;
    this.recentT = new Float64Array(RECENT); // Zeit und scharfer Zuwachs der letzten Bilder, für die grobe Zeit
    this.recentS = new Float32Array(RECENT);
    this.recentCount = 0;
    this.his = new Float32Array(RECENT); // Lautstärke oberhalb von 2 kHz in den letzten Bildern
    this.parts = new Float32Array(Math.ceil(bins / PART)); // Zuwachs je Abschnitt des Bands
    this.pending = null; // möglicher Anschlag, wartet auf Bestätigung als Gipfel
    this.lastFlux = 0; // Stärke des letzten Anschlags
    this.waiting = []; // Anschläge, die noch auf den Klang danach warten
    this.weak = null; // stärkster Zuwachs, der nicht für einen Anschlag gereicht hat
    this.peak = 0; // lautester Frequenzanteil der letzten Zeit
    // Für die genaue Zeit: Energie des tiefpassgefilterten Signals in kurzen Blöcken
    this.lp = [lowpass(900, RATE), lowpass(900, RATE), lowpass(900, RATE), lowpass(900, RATE)];
    this.acc = 0;
    this.accCount = 0;
    const blocks = Math.ceil((ENERGY_SPAN * RATE) / BLOCK);
    this.energy = new Float32Array(blocks);
    this.energyEnd = new Float64Array(blocks); // Endzeit jedes Blocks
    this.ePos = 0;
    this.blockCount = 0; // wie viele Blöcke es schon gab
    this.ratio = new Float64Array(2 * Math.ceil((FINE_SPAN * RATE) / BLOCK) + 2);
    // tiefpassgefiltertes Signal mit einem Viertel der Rate, für den Kammfilter
    this.yPer = BLOCK / Y_DECIM; // Werte je Energie-Block
    this.yRing = new Float32Array(blocks * this.yPer);
    this.yCount = 0;
    this.yRate = RATE / Y_DECIM;
    this.yBuf = new Float32Array(Math.ceil(0.3 * this.yRate)); // Ausschnitt für den Kammfilter
    const kSpan = Math.ceil(((FINE_BACK + FINE_AFTER + 2 * FINE_SPAN + 2 * QUIET) * RATE) / BLOCK) + 8;
    this.combEY = new Float64Array(kSpan);
    this.combPR = new Float64Array(kSpan);
    this.combRS = new Float64Array(kSpan);
    this.gain = 0;
  }

  bassFrame(tEnd) {
    this.finishLeak(tEnd);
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
    const rows = DEPTH + 1;
    const cur = (this.row + 1) % rows; // hierhin kommt das neue Bild; dort lag das älteste
    const mags = this.mags[cur];
    const amps = this.amps[cur];
    // Unter dieser Größe zählt ein Frequenzanteil kaum: So lösen Rauschen und schwache Reste
    // anderer Klänge nichts aus. Die Grenze wächst mit der Lautstärke des Instruments.
    const floor = Math.max(this.threshold, this.peak) * RELATIVE_FLOOR;
    let level = 0;
    for (let b = 0; b < bins; b++) {
      const k = this.kLo + b;
      const amp = (Math.sqrt(re[k] * re[k] + im[k] * im[k]) * 4) / N; // etwa die Amplitude dieses Anteils
      if (amp > level) level = amp;
      amps[b] = amp;
      mags[b] = Math.log1p(amp / floor);
    }
    this.peak = Math.max(level, this.peak * 0.995); // klingt in etwa einer Sekunde ab
    this.ref *= this.refDecay;
    // Wie laut es gerade oberhalb von 2 kHz ist, wo die Töne der App liegen
    let hi = 0;
    for (let k = this.kApp; k < N / 2; k++) hi += re[k] * re[k] + im[k] * im[k];
    hi = (Math.sqrt(hi) * 4) / N;
    this.his[this.frames % RECENT] = hi;
    // Die früheren Bilder, vom ältesten zum neuesten: Platz (cur + 1 + h) % rows für h = 0 … DEPTH − 1
    const ready = this.frames >= DEPTH;
    // Stand vor einem möglichen Anschlag: je Frequenzanteil das Leiseste der früheren Bilder. Wird
    // dieselbe Saite neu gezupft, sinkt der alte Ton kurz davor ab; gegen diesen Tiefpunkt gemessen
    // ist der neue Ton so laut, wie er klingt. Gegen den Höchststand gemessen wäre er viel zu leise.
    const before = this.before;
    // Zuwachs je Frequenzanteil gegenüber dem Höchstwert der alten Bilder. Ein klingender Ton
    // schwankt im Frequenzbild leicht; der Höchstwert fängt das ab, nur wirklich Neues zählt.
    let flux = 0;
    // Daneben der Zuwachs gegenüber den unmittelbar letzten Bildern: Er ist klein, aber sein Gipfel
    // sitzt näher am Anschlag und dient als grobe Zeit.
    let sharp = 0;
    this.parts.fill(0);
    if (ready) {
      for (let b = 0; b < bins; b++) {
        let top = 0;
        let low = Infinity;
        let near = 0;
        for (let h = 0; h < DEPTH; h++) {
          const r = (cur + 1 + h) % rows;
          const m = this.mags[r][b];
          if (h < LOOKBACK && m > top) top = m;
          if (h >= DEPTH - NEAR && m > near) near = m;
          if (this.amps[r][b] < low) low = this.amps[r][b];
        }
        before[b] = low;
        if (mags[b] > top) {
          flux += mags[b] - top;
          this.parts[Math.floor(b / PART)] += mags[b] - top;
        }
        if (mags[b] > near) sharp += mags[b] - near;
      }
    } else {
      before.fill(0);
    }
    this.row = cur;
    this.frames++;
    for (const c of this.waiting) {
      const rise = this.riseOver(amps, c.base);
      if (rise > c.rise) c.rise = rise; // wie viel lauter als vor dem Anschlag
      if (hi > c.hi) c.hi = hi; // und das Lauteste, was die App um den Anschlag herum gespielt hat
    }
    if (this.pending) {
      const rise = this.riseOver(amps, this.pending.base);
      if (rise > this.pending.rise) this.pending.rise = rise;
    }
    // In wie vielen Abschnitten des Bands kam etwas dazu? Ein Anschlag regt viele Obertöne zugleich an.
    let breadth = 0;
    for (let i = 0; i < this.parts.length; i++) if (this.parts[i] > PART_MIN) breadth++;

    // Das untere Viertel der letzten Werte: Es bleibt unten, auch wenn schnelle Töne dicht folgen
    // und jeder davon den Zuwachs für etliche Bilder hochzieht.
    const usual = this.lowerQuartile();
    this.fluxes[this.fluxPos] = flux;
    this.fluxPos = (this.fluxPos + 1) % USUAL;
    if (this.fluxCount < USUAL) this.fluxCount++;

    // Ein Anschlag ist der Gipfel des Zuwachses. Das Frequenzbild sagt, dass etwas Neues kam,
    // aber nur auf etwa 20 ms genau wann. Die genaue Zeit liefert später refine().
    const t = tEnd - N / 2 / RATE;
    const slot = this.recentCount % RECENT;
    this.recentT[slot] = t;
    this.recentS[slot] = sharp;
    this.recentCount++;
    if (this.pending) {
      if (flux > this.pending.flux) {
        this.pending.flux = flux;
        this.pending.waited = 0;
      } else if (++this.pending.waited >= CONFIRM) {
        // grobe Zeit: der schärfste Zuwachs in den Bildern rund um den Gipfel
        const n = Math.min(this.recentCount, RECENT);
        let best = -1;
        let coarse = t;
        for (let i = 0; i < n; i++) if (this.recentS[i] > best) { best = this.recentS[i]; coarse = this.recentT[i]; }
        // Ein tiefer Ton baut sich über Zehntelsekunden auf; das sieht wie ein zweiter, schwacher
        // Anschlag aus. Kurz nach einem Anschlag zählt deshalb nur, was ähnlich stark ist.
        // Bei einem erwarteten Ton gilt das nicht: Schnelle Sechzehntel liegen näher beieinander.
        const echo = !this.pending.near && coarse - this.last < (this.echo || ECHO) && this.pending.flux < ECHO_RATIO * this.lastFlux;
        let hiNow = 0;
        for (let i = 0; i < RECENT; i++) if (this.his[i] > hiNow) hiNow = this.his[i];
        const need = this.needed(hiNow, this.pending.near || this.expectedNear(coarse) >= 0);
        if (this.pending.rise <= EARLY * need) {
          this.learnLeak(coarse, this.pending.rise, hiNow);
          // Schon jetzt klar zu leise (Rest eines App-Tons, Griffgeräusch): gleich verwerfen, ohne
          // die Sperrzeit auszulösen. Sonst ginge ein Ton verloren, der kurz danach gespielt wird.
          this.port.postMessage({ weak: coarse - COARSE_LATE, flux: this.pending.flux, level: this.pending.rise, why: 'leise', gate: need });
        } else if (coarse - this.last >= REFRACTORY && !echo) {
          // Sperrzeit und Nachklang-Regel gelten ab hier; wird der Ton später doch verworfen,
          // kommt der vorige Stand zurück (prevLast), damit er keinen echten Ton danach sperrt.
          const prevLast = this.last;
          const prevFlux = this.lastFlux;
          this.last = coarse;
          this.lastFlux = this.pending.flux;
          const used = this.expectedNear(coarse);
          if (used >= 0) this.expected.splice(used, 1); // dieser erwartete Ton ist gespielt
          const near = this.pending.near || used >= 0;
          this.waiting.push({ coarse, flux: this.pending.flux, rise: this.pending.rise, base: this.pending.base, hi: hiNow, near, prevLast, prevFlux });
          this.port.postMessage({ pending: this.provisional(coarse), flux: this.pending.flux });
        } else if (echo) {
          // für die Diagnose: kurz nach dem vorigen Ton und viel schwächer, als Nachklang verworfen
          this.port.postMessage({ weak: coarse - COARSE_LATE, flux: this.pending.flux, level: this.pending.rise, why: 'echo', gate: ECHO_RATIO * this.lastFlux });
        }
        this.pending = null;
      }
      return;
    }
    // Am Beginn eines Anschlags ist der Pegel noch klein; ob der Ton laut genug ist, entscheidet release().
    const gate = Math.max(this.threshold * 0.5, this.peak * RELATIVE_GATE);
    const near = this.expectedNear(t) >= 0;
    const strong = flux >= this.fluxMin && breadth >= this.breadthMin;
    const hinted = near && flux >= EXPECT_FLUX && breadth >= EXPECT_BREADTH;
    if ((strong || hinted) && flux > FLUX_RATIO * usual && level > gate && t - this.last >= REFRACTORY) {
      this.pending = { flux, waited: 0, base: before.slice(), rise: this.riseOver(amps, before), near };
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

  // Unteres Viertel der gespeicherten Fluss-Werte, ohne neuen Speicher (Einfügesortieren, 36 Werte).
  lowerQuartile() {
    const n = this.fluxCount;
    if (!n) return 0;
    const s = this.sorted;
    for (let i = 0; i < n; i++) {
      const v = this.fluxes[i];
      let j = i - 1;
      while (j >= 0 && s[j] > v) { s[j + 1] = s[j]; j--; }
      s[j + 1] = v;
    }
    return s[Math.floor(n / 4)];
  }

  // Genaue Zeit des Anschlags. Das Frequenzbild trifft sie nur auf etwa 20 ms; gesucht wird in der
  // Energie unter 900 Hz in Blöcken von gut 1 ms. Ein klingender tiefer Ton kommt dort als Folge
  // von Stößen im Abstand seiner Schwingung an, mit Stille dazwischen. Jeder Stoß sieht für sich
  // wie ein Anschlag aus. Deshalb zwei Schritte:
  //  1. Verglichen wird die Energie einer ganzen Schwingung ab einer Stelle mit der Schwingung davor.
  //     Das Pulsieren hebt sich dabei auf; das Verhältnis ist dort am größten, wo Neues beginnt.
  //     Genommen wird der früheste Gipfel, der an den höchsten heranreicht.
  //  2. Wurde die alte Saite vorher abgedämpft, beginnt der neue Ton aus der Stille, und sein erster
  //     Stoß ist oft schwächer als die späteren. Dann liegt der Gipfel aus Schritt 1 eine Schwingung
  //     zu spät; bei einem Ton nach längerer Stille dagegen etwas zu früh. Gibt es von einer
  //     Schwingung davor bis kurz danach einen klaren Sprung aus der Stille, gilt der früheste.
  // Ausgemessen an Folgen echter Basstöne (abgedämpft, weiterklingend, abwechselnde Saiten): in
  // 94 % der Fälle auf 5 ms genau (das alte Verfahren: 81 %).
  refine(coarse) {
    const blocks = this.blocksAround(coarse);
    if (!blocks) return coarse;
    const { E, startOf, ahead, blockDur, first } = blocks;
    const P = Math.max(2, Math.round(PERIOD / blockDur));
    const span = Math.round(FINE_SPAN / blockDur);
    const lo = -span;
    const hi = Math.min(span, ahead - P);
    if (hi <= lo) return coarse;
    const tiny = Math.max((this.threshold * 0.05) ** 2 * BLOCK, 1e-20) * P;
    // Kommt der Ton aus der Stille (vorher nur Rauschen), sagt der erste Sprung am meisten. Das
    // Verhältnis wäre dort unzuverlässig: Gegen Rauschen gerechnet macht schon ein Griffgeräusch
    // vor dem Ton einen großen Ausschlag.
    let pre = 0;
    for (let k = lo - P; k < lo; k++) pre = Math.max(pre, E(k));
    let near = 0;
    for (let k = lo; k <= hi + P; k++) near = Math.max(near, E(k));
    if (pre < SILENT * near) return this.firstJump(coarse);
    // 1. Verhältnis der Energie einer Schwingung ab k zur Schwingung davor (laufende Summen)
    const ratio = this.ratio;
    let a = 0;
    let b = 0;
    for (let q = 0; q < P; q++) { a += E(lo + q); b += E(lo - 1 - q); }
    let best = 0;
    let bestK = lo;
    for (let k = lo; k <= hi; k++) {
      const r = (Math.max(a, 0) + tiny) / (Math.max(b, 0) + tiny);
      ratio[k - lo] = r;
      if (r > best) { best = r; bestK = k; }
      a += E(k + P) - E(k);
      b += E(k) - E(k - P);
    }
    if (best < FINE_NEW) return this.firstJump(coarse);
    let peakK = bestK;
    for (let k = lo + 1; k < hi; k++) {
      const r = ratio[k - lo];
      if (r >= FINE_PEAK * best && r >= ratio[k - lo - 1] && r >= ratio[k - lo + 1]) { peakK = k; break; }
    }
    const peakR = ratio[peakK - lo];
    // 2. ein klarer Sprung bis eine Schwingung vor dem Gipfel? Klingt der alte Ton gleichmäßig,
    // prüft der Kammfilter, dass der Sprung wirklich neu ist, und findet auch Anschläge, vor denen
    // es nicht still war (alte Saite klingt bis zum Anschlag).
    let top = 0;
    for (let k = peakK - span; k <= peakK + Math.round(0.03 / blockDur); k++) top = Math.max(top, E(k));
    const quiet = Math.round(QUIET / blockDur);
    const from = peakK - Math.round(FINE_BACK / blockDur);
    const to = peakK + Math.round(FINE_AFTER / blockDur);
    const comb = this.comb(first, from, to);
    for (let k = from; k <= to; k++) {
      let a2 = 0;
      let b2 = 0;
      for (let q = 0; q < P; q++) { a2 += E(k + q); b2 += E(k - 1 - q); }
      if ((a2 + tiny) / (b2 + tiny) < FINE_RATIO * peakR) continue;
      const here = Math.max(E(k), E(k + 1));
      if (comb && comb.restJump(k) && here >= top * FINE_REL * 0.5) return startOf(k);
      if (here < top * FINE_REL) continue;
      let prior = 0;
      for (let q = 1; q <= quiet; q++) prior = Math.max(prior, E(k - q));
      if (here <= FINE_JUMP * (prior + top * 1e-4)) continue;
      if (comb && !comb.isNew(k)) continue;
      return startOf(k);
    }
    return startOf(peakK);
  }

  // Kammfilter für die Blöcke kFrom … kTo um Block 0 (erster y-Wert: first). null, wenn vorher kein
  // gleichmäßiger Ton klang. Für wenig Rechenzeit im Audio-Thread: Der nötige Ausschnitt des Signals
  // wird einmal in einen festen Puffer kopiert, die Schwingungsdauer erst grob (jeder vierte Wert),
  // dann genau gesucht, und Energie, Vorhersage und Rest werden je Block einmal berechnet.
  comb(first, kFrom, kTo) {
    const r = this.yRate;
    const per = this.yPer;
    const quiet = Math.round((QUIET * RATE) / BLOCK);
    const lMin = Math.round(PERIOD_RANGE[0] * r);
    const lMax = Math.round(PERIOD_RANGE[1] * r);
    const w0 = first - Math.round(PERIOD_WINDOW[0] * r); // Fenster für die Schwingungsdauer
    const w1 = first - Math.round(PERIOD_WINDOW[1] * r);
    const kLo = kFrom - quiet - 1;
    const kHi = kTo + quiet + 2;
    const start = Math.min(w0, first + kLo * per) - lMax; // ältester benötigter Wert
    const end = first + (kHi + 1) * per; // erster nicht mehr benötigter
    const Y = this.yRing;
    const YN = Y.length;
    if (start < this.yCount - YN || start < 0 || end > this.yCount || end - start > this.yBuf.length) return null;
    const buf = this.yBuf;
    for (let n = start; n < end; n++) buf[n - start] = Y[n % YN];
    const o = -start; // Index im Puffer = n + o
    const corr = (L, step) => {
      let xy = 0;
      let xx = 0;
      let yy = 0;
      for (let n = w0 + o; n < w1 + o; n += step) {
        const a = buf[n];
        const b = buf[n - L];
        xy += a * b;
        xx += a * a;
        yy += b * b;
      }
      this.gain = xy / (yy + 1e-30);
      return xy / Math.sqrt(xx * yy + 1e-30);
    };
    let L = lMin;
    let best = -1;
    for (let l = lMin; l <= lMax; l += 3) { const c = corr(l, 4); if (c > best) { best = c; L = l; } }
    const coarseL = L;
    best = -1;
    let g = 0;
    for (let l = coarseL - 3; l <= coarseL + 3; l++) { const c = corr(l, 1); if (c > best) { best = c; L = l; g = this.gain; } }
    if (best < PERIODIC) return null;
    g = Math.max(0, Math.min(1.2, g));
    // je Block: Energie, vorhergesagte Energie des alten Tons, Rest nach Abzug
    const EY = this.combEY;
    const PR = this.combPR;
    const RS = this.combRS;
    const count = kHi - kLo + 1;
    if (count > EY.length) return null;
    for (let i = 0; i < count; i++) {
      let ey = 0;
      let pr = 0;
      let rs = 0;
      const n0 = first + (kLo + i) * per + o;
      for (let n = n0; n < n0 + per; n++) {
        const v = buf[n];
        const p = g * buf[n - L];
        ey += v * v;
        pr += p * p;
        rs += (v - p) * (v - p);
      }
      EY[i] = ey;
      PR[i] = pr;
      RS[i] = rs;
    }
    const at = (A, k) => A[k - kLo];
    return {
      // Ist der Sprung bei k neu, oder ein Stoß des alten Tons?
      isNew: (k) => {
        let act = 0;
        let pred = 0;
        for (let q = 1; q <= quiet; q++) { act += at(EY, k - q); pred += at(PR, k - q); }
        if (act < GONE * pred) return true; // der alte Ton war schon abgedämpft
        return at(RS, k) + at(RS, k + 1) + at(RS, k + 2) >= NEW_SHARE * (at(EY, k) + at(EY, k + 1) + at(EY, k + 2) + 1e-20);
      },
      // Springt bei k der Rest nach Abzug des alten Tons?
      restJump: (k) => {
        const here = at(RS, k) + at(RS, k + 1);
        const e = at(EY, k) + at(EY, k + 1) + 1e-20;
        let prior = 0;
        for (let q = 1; q <= quiet; q++) prior = Math.max(prior, at(RS, k - q) + at(RS, k - q + 1));
        if (here <= REST_JUMP * (prior + 1e-4 * e + 1e-14)) return false;
        if (here < REST_SHARE * e) return false;
        let act = 0;
        let pred = 0;
        for (let q = 0; q < quiet; q++) { act += at(EY, k + q); pred += at(PR, k + q); }
        return act >= REST_KEPT * pred; // beim Abdämpfen springt der Rest auch, aber es wird leiser
      },
    };
  }

  // Zugriff auf die Energie-Blöcke relativ zu dem Block, in dem t liegt (k = 0). Blöcke, die noch
  // nicht oder nicht mehr vorliegen, zählen als 0.
  blocksAround(t) {
    const size = this.energy.length;
    const blockDur = BLOCK / RATE;
    let c = -1;
    let ahead = 0;
    for (let back = 1; back < size; back++) {
      const i = (this.ePos - back + size) % size;
      if (this.energyEnd[i] - blockDur <= t) { c = i; ahead = back - 1; break; }
    }
    if (c < 0) return null;
    const behind = size - 1 - ahead;
    return {
      E: (k) => (k > ahead || k < -behind ? 0 : this.energy[(c + k + size) % size]),
      startOf: (k) => this.energyEnd[c] - blockDur + k * blockDur,
      ahead,
      blockDur,
      first: (this.blockCount - ahead - 1) * this.yPer, // Index des ersten y-Werts von Block 0
    };
  }

  // Vorläufige Zeit für die Anzeige, bevor refine() die genaue liefert. Kommt der Ton aus der
  // Stille, steht der erste Sprung schon jetzt fest, und er ist auch die spätere genaue Zeit. Sonst
  // gilt die grobe Zeit, um den mittleren Versatz verschoben.
  provisional(coarse) {
    const blocks = this.blocksAround(coarse);
    if (!blocks) return coarse - COARSE_LATE;
    const { E, blockDur, ahead } = blocks;
    const P = Math.max(2, Math.round(PERIOD / blockDur));
    const lo = -Math.round(FINE_SPAN / blockDur);
    let pre = 0;
    for (let k = lo - P; k < lo; k++) pre = Math.max(pre, E(k));
    let near = 0;
    for (let k = lo; k <= ahead; k++) near = Math.max(near, E(k));
    if (near > 0 && pre < SILENT * near) return this.firstJump(coarse);
    return coarse - COARSE_LATE;
  }

  // Kommt kaum neue Energie dazu (Abdämpfen, Griffgeräusch), gibt es keinen neuen Ton, an dem sich
  // das Verfahren oben festmachen kann. Dann gilt die erste Stelle um die grobe Zeit, an der die
  // Energie deutlich über alles steigt, was in den 8 ms davor war.
  firstJump(coarse) {
    const blocks = this.blocksAround(coarse);
    if (!blocks) return coarse;
    const { E, startOf, blockDur } = blocks;
    const lo = Math.round(JUMP_SEARCH[0] / blockDur);
    const hi = Math.round(JUMP_SEARCH[1] / blockDur);
    const quiet = Math.round(QUIET / blockDur);
    const tiny = (this.threshold * 0.05) ** 2 * BLOCK;
    let top = 0;
    for (let k = -lo; k <= hi + quiet; k++) top = Math.max(top, E(k));
    for (let k = -lo; k <= hi; k++) {
      const here = Math.max(E(k), E(k + 1));
      if (here < top * 0.05) continue;
      let prior = 0;
      for (let q = 1; q <= quiet; q++) prior = Math.max(prior, E(k - q));
      if (here > 4 * (prior + tiny)) return startOf(k);
    }
    // Kein klarer Sprung: die Stelle des stärksten Anstiegs (12 ms danach gegen 12 ms davor)
    const side = Math.round(0.012 / blockDur);
    let best = 0;
    let bestRatio = 0;
    for (let k = -lo; k <= hi; k++) {
      let after = 0;
      let before = 0;
      for (let q = 0; q < side; q++) { after += E(k + q); before += E(k - 1 - q); }
      const ratio = (after + tiny * side) / (before + tiny * side);
      if (ratio > bestRatio) { bestRatio = ratio; best = k; }
    }
    return startOf(best);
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

  // Energie kurz nach t im Verhältnis zu kurz davor
  keptAt(t) {
    const before = this.meanEnergy(t - BEFORE[0], t - BEFORE[1]);
    const after = this.meanEnergy(t + AFTER[0], t + AFTER[1]);
    return after / (before + 1e-12);
  }

  // Wie laut ein Anschlag ist: der größte Zuwachs eines Frequenzanteils gegenüber dem Stand davor.
  // Der bloße Pegel taugt dafür nicht, denn klingt noch ein Ton, wäre jedes leise Geräusch „laut".
  riseOver(amps, base) {
    let rise = 0;
    for (let b = 0; b < amps.length; b++) if (amps[b] - base[b] > rise) rise = amps[b] - base[b];
    return rise;
  }

  // Erwartete Töne (Zeiten der Audio-Uhr), aufsteigend; jeder wird höchstens einmal verbraucht.
  expectAt(t) {
    if (!this.expected) this.expected = [];
    this.expected.push(t);
    if (this.expected.length > 64) this.expected.shift();
  }

  expectedNear(t) {
    const e = this.expected;
    if (!e) return -1;
    while (e.length && e[0] < t - 1) e.shift(); // längst vorbei
    for (let i = 0; i < e.length; i++) if (t - e[i] >= -EXPECT_BEFORE && t - e[i] <= EXPECT_AFTER) return i;
    return -1;
  }

  // So laut muss ein Anschlag mindestens sein: fester Mindestpegel, ein Teil der üblichen Töne des
  // Spielers, der Rest der App-Töne mit Abstand und, solange die Lautstärke des Spielers unbekannt
  // ist, ein Hundertstel dessen, was die App gerade spielt. near: nahe einem erwarteten Ton.
  needed(hi, near = false) {
    return Math.max(this.threshold, this.ref * (near ? REF_GATE_NEAR : REF_GATE), hi * this.appGate,
      hi * this.leak * (near ? LEAK_MARGIN_NEAR : LEAK_MARGIN));
  }

  // Ein gewerteter Ton führt die Bezugslautstärke nach (nicht beim Einzählen: da spielt nur die App).
  // Ältere Töne zählen abgeklungen mit, so wie die Bezugslautstärke selbst abklingt: Wird leiser
  // gespielt (oder regelt das Handy nach), holt der nächste Ton den alten, lauten Wert nicht zurück.
  learnRef(t, rise) {
    if (this.learnUntil !== -1 && this.learnUntil !== Infinity && t <= this.learnUntil) return;
    this.refs.push({ r: rise, f: this.frames });
    if (this.refs.length > REF_KEEP) this.refs.shift();
    const a = this.refs.map((e) => e.r * Math.pow(this.refDecay, this.frames - e.f)).sort((x, y) => x - y);
    const typical = a[Math.floor((a.length - 1) / 2)];
    // Bei den ersten Tönen zählt der mitgegebene (abgeklungene) Wert noch zur Hälfte mit
    this.ref = a.length >= 3 ? typical : (this.ref + typical) / 2;
  }

  // Beim Einzählen: Verhältnis Tiefen zu Höhen jedes Ansatzes, den ein App-Ton auslöst
  learnLeak(at, rise, hi) {
    if (!(at <= this.learnUntil) || !(hi > 0) || this.leaks.length >= 200) return;
    this.leaks.push({ at, r: rise / hi });
  }

  finishLeak(now) {
    if (this.learnUntil < 0 || this.learnUntil === Infinity || now < this.learnUntil + LATE + 0.05) return;
    const until = this.learnUntil;
    this.learnUntil = -1;
    const a = this.leaks.filter((e) => e.at <= until).map((e) => e.r).sort((x, y) => x - y);
    // unteres Viertel: Hat jemand im Einzählen doch gespielt, ziehen diese Töne den Wert nicht hoch
    if (a.length >= LEAK_MIN_N) this.leak = Math.min(LEAK_MAX, a[Math.floor((a.length - 1) / 4)]);
    this.port.postMessage({ leak: this.leak, n: a.length });
    this.leaks = [];
  }

  // Meldet wartende Anschläge, sobald genug Klang danach vorliegt: genaue Zeit, Lautstärke,
  // und ob es nur das Abdämpfen war.
  release(now) {
    while (this.waiting.length && now >= this.waiting[0].coarse + LATE) {
      const c = this.waiting.shift();
      const t = this.refine(c.coarse);
      // Ob danach Klang bleibt, wird am ersten Sprung gemessen: Daran ist die Grenze DAMP
      // ausgemessen, und beim Abdämpfen gibt es keinen neuen Ton, an dem sich refine() festmacht.
      const kept = this.keptAt(this.firstJump(c.coarse));
      this.learnLeak(c.coarse, c.rise, c.hi);
      const gate = this.needed(c.hi, c.near);
      // Kurzer Schlag: danach bleibt kaum etwas, oder es klingt nur weiter, was schon vorher klang
      // (ein Ton klingt in die Pause, der Fuß klopft hinein)
      const under = this.meanEnergy(t - 0.03, t - 0.005);
      const head = this.meanEnergy(t, t + 0.04);
      const tail = this.meanEnergy(t + THUMP_AT[0], t + THUMP_AT[1]);
      const short = tail < THUMP_RATIO * head || (head > THUMP_SPIKE * under && tail < THUMP_BACK * under);
      const accepted = c.rise > gate && kept >= DAMP && !short;
      if (c.rise <= gate) {
        this.port.postMessage({ weak: t, flux: c.flux, level: c.rise, why: 'leise', gate, near: c.near });
      } else if (kept < DAMP) {
        this.port.postMessage({ damped: t, kept });
      } else if (short) {
        this.port.postMessage({ weak: t, flux: c.flux, level: c.rise, why: 'kurz', gate: tail / (head + 1e-20) });
      } else {
        this.learnRef(c.coarse, c.rise);
        this.port.postMessage({ t, flux: c.flux, level: c.rise, kept, hi: c.hi });
      }
      // Verworfen: Sperrzeit und Nachklang-Regel wieder vom Ton davor (wenn seither keiner kam)
      if (!accepted && this.last === c.coarse) {
        this.last = c.prevLast;
        this.lastFlux = c.prevFlux;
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
    const t0 = currentTime;
    const rate = sampleRate;
    if (this.kind === 'capture') {
      this.captureBlock(x, t0, rate);
      return true;
    }
    if (this.capturing) this.captureBlock(x, t0, rate);
    if (this.level) this.levelBlock(x, t0 + x.length / rate);
    if (this.kind === 'hell') {
      for (let i = 0; i < x.length; i++) {
        const v = x[i];
        this.hellSample(v > -LIMIT && v < LIMIT ? v : 0, t0 + i / rate);
      }
      return true;
    }
    for (let i = 0; i < x.length; i++) {
      let v = x[i] > -LIMIT && x[i] < LIMIT ? x[i] : 0;
      if (DECIM > 1) {
        this.dSum += v;
        if (++this.dCount < DECIM) continue;
        v = this.dSum / DECIM;
        this.dSum = 0;
        this.dCount = 0;
      }
      let y = v;
      for (let f = 0; f < 4; f++) y = run(this.lp[f], y);
      this.acc += y * y;
      if ((this.accCount + 1) % Y_DECIM === 0) {
        this.yRing[this.yCount % this.yRing.length] = y;
        this.yCount++;
      }
      if (++this.accCount === BLOCK) {
        const end = t0 + (i + 1) / rate;
        this.energy[this.ePos] = this.acc;
        this.energyEnd[this.ePos] = end;
        this.ePos = (this.ePos + 1) % this.energy.length;
        this.blockCount++;
        this.acc = 0;
        this.accCount = 0;
        if (this.waiting.length) this.release(end);
      }
      this.ring[this.pos] = v;
      this.pos = (this.pos + 1) % N;
      if (this.filled < N) this.filled++;
      if (++this.sinceHop >= HOP && this.filled === N) {
        this.sinceHop = 0;
        this.bassFrame(t0 + (i + 1) / rate);
      }
    }
    return true;
  }
}

registerProcessor('onset-detector', OnsetDetector);

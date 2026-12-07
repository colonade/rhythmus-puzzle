// Mikrofon-Eingang mit Anschlag-Erkennung. Die Aufnahme verlässt das Gerät nicht.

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

import { audioSession } from './audio.js?v=0.20';

let moduleLoaded = false;

// onOnset(t, einzelheiten) für jeden Anschlag; onInfo(meldung) für alles, was erkannt, aber
// nicht gewertet wurde (Abdämpfen, zu schwache Ansätze). Das dient nur der Diagnose.
// reference: wie laut die Töne des Spielers sind, aus der Kalibrierung (nur Hörweise Bass).
export async function startMic(ctx, onOnset, sens, kind, onInfo, reference) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Dieser Browser gibt das Mikrofon nicht frei (HTTPS nötig).');
  }
  if (!ctx.audioWorklet) throw new Error('Dieser Browser unterstützt keine AudioWorklets.');
  audioSession('play-and-record'); // iPhone: sonst verstummt der Ton, sobald das Mikrofon läuft
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (err) {
    audioSession('playback');
    throw err;
  }
  const release = () => {
    stream.getTracks().forEach((t) => t.stop());
    audioSession('playback');
  };
  let src;
  let node;
  let inputLatency = 0;
  let settings = {};
  try {
    if (!moduleLoaded) {
      await ctx.audioWorklet.addModule(new URL('./onset-worklet.js?v=0.20', import.meta.url));
      moduleLoaded = true;
    }
    const track = stream.getAudioTracks()[0];
    settings = track && track.getSettings ? track.getSettings() : {};
    inputLatency = settings.latency || 0; // Angabe des Browsers, nur für die Diagnose
    const table = SENSITIVITY[kind] || SENSITIVITY.hell;
    src = ctx.createMediaStreamSource(stream);
    node = new AudioWorkletNode(ctx, 'onset-detector', {
      numberOfInputs: 1,
      numberOfOutputs: 0,
      processorOptions: { kind, ...(table[sens] || table.mittel), reference: reference || 0 },
    });
    // Zeit des Anschlags auf der Audio-Uhr. Den Versatz misst die Kalibrierung.
    node.port.onmessage = (e) => {
      if (e.data.t !== undefined) onOnset(e.data.t, e.data);
      else if (onInfo) onInfo(e.data);
    };
    src.connect(node);
  } catch (err) {
    // Ohne diese Freigabe bliebe das Mikrofon nach einem Fehler eingeschaltet.
    release();
    throw err;
  }
  return {
    stream, // für die Testaufnahme
    inputLatency,
    settings, // was der Browser am Mikrofon wirklich eingestellt hat, für die Diagnose
    stop() {
      node.port.postMessage({ stop: true }); // sonst läuft die Erkennung für immer weiter
      node.port.onmessage = null;
      try { src.disconnect(); } catch (err) { /* schon getrennt */ }
      release();
    },
  };
}

// Mikrofon-Eingang mit Anschlag-Erkennung. Die Aufnahme verlässt das Gerät nicht.

// Leisester Pegel, der noch als Anschlag zählen darf. Darüber richtet sich die Erkennung
// nach der Lautstärke des Instruments selbst.
export const SENSITIVITY = {
  bass: { niedrig: 0.012, mittel: 0.004, hoch: 0.0015 },
  hell: { niedrig: 0.03, mittel: 0.012, hoch: 0.005 },
};

import { audioSession } from './audio.js?v=0.14';

let moduleLoaded = false;

// onOnset(t, einzelheiten) für jeden Anschlag; onInfo(meldung) für alles, was erkannt, aber
// nicht gewertet wurde (Abdämpfen, zu schwache Ansätze). Das dient nur der Diagnose.
export async function startMic(ctx, onOnset, sens, kind, onInfo) {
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
  try {
    if (!moduleLoaded) {
      await ctx.audioWorklet.addModule(new URL('./onset-worklet.js?v=0.14', import.meta.url));
      moduleLoaded = true;
    }
    const track = stream.getAudioTracks()[0];
    const settings = track && track.getSettings ? track.getSettings() : {};
    inputLatency = settings.latency || 0; // Angabe des Browsers, nur für die Diagnose
    src = ctx.createMediaStreamSource(stream);
    node = new AudioWorkletNode(ctx, 'onset-detector', {
      numberOfInputs: 1,
      numberOfOutputs: 0,
      processorOptions: { kind, threshold: (SENSITIVITY[kind] || SENSITIVITY.hell)[sens] || (SENSITIVITY[kind] || SENSITIVITY.hell).mittel },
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
    stop() {
      node.port.postMessage({ stop: true }); // sonst läuft die Erkennung für immer weiter
      node.port.onmessage = null;
      try { src.disconnect(); } catch (err) { /* schon getrennt */ }
      release();
    },
  };
}

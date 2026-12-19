// SPDX-License-Identifier: GPL-3.0-or-later
// Mikrofon-Eingang mit Anschlag-Erkennung. Die Aufnahme verlässt das Gerät nicht.

import { SENSITIVITY } from './sensitivity.js?v=0.50.2';
import { audioSession } from './audio.js?v=0.50.2';

export { SENSITIVITY };

let moduleLoaded = false;

// Muss zur Fassung des Worklets passen (beide trägt tools/set-version.py ein). Bleibt eine Seite
// über ein Update hinweg offen, lädt sie das Worklet erst beim ersten Mikrofon-Start nach und
// bekäme sonst eine neue Erkennung zu altem Programm.
const VERSION = '0.50.2';

// Startet Mikrofon und Anschlag-Erkennung. Rückrufe (alle außer onOnset freiwillig):
//   onOnset(t, einzelheiten)  gewerteter Anschlag, t auf der Audio-Uhr
//   onPending(t)              vorläufig: um t herum kam etwas, noch nicht geprüft (nur Hörweise Bass)
//   onInfo(meldung)           erkannt, aber nicht gewertet (Abdämpfen, zu leise); nur für die Diagnose
//   onLeak(rest, n)           Hörweise Bass: gelernter Rest der App-Töne in den Tiefen (n Töne im Einzählen)
//   onLevel(pegel, t)         höchster Ausschlag (0…1) der letzten ~11 ms bis t, für die Eingangsanzeige
//   onStale(fassung)          das Worklet gehört zu einer anderen Fassung der App
//   onCapture(werte, ab)      ein Stück der Aufnahme, ab = Zeit des ersten Werts: bei kind 'capture'
//                             immer, sonst mit capture: true, bis stopCapture() aufgerufen wird
// sens: Empfindlichkeit, kind: 'bass', 'hell' oder 'capture' (keine Erkennung, nur Aufnahme)
// reference: wie laut die Töne des Spielers sind, aus der Kalibrierung (nur Hörweise Bass).
export async function startMic(ctx, { onOnset, onPending, onInfo, onStale, onCapture, onLevel, onLeak, onDead, capture, sens, kind, reference, leak }) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Dieser Browser gibt das Mikrofon nicht frei (HTTPS nötig).');
  }
  if (!ctx.audioWorklet) throw new Error('Dieser Browser unterstützt keine AudioWorklets.');
  audioSession('play-and-record'); // iPhone: sonst verstummt der Ton, sobald das Mikrofon läuft
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      // Alle Klangverbesserer aus: Sie verändern Lautstärke und Einsatz der Töne. Ein Kanal reicht.
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, voiceIsolation: false, channelCount: { ideal: 1 } },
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
      await ctx.audioWorklet.addModule(new URL('./onset-worklet.js?v=0.50.2', import.meta.url));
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
      processorOptions: { kind, ...(table[sens] || table.mittel), reference: reference || 0, capture: !!capture, level: !!onLevel, leak: leak || 0 },
    });
    // Zeit des Anschlags auf der Audio-Uhr. Den Versatz misst die Kalibrierung.
    // Fällt das Mikrofon aus (Android, Anruf, andere App) oder stürzt die Erkennung ab, sagt es die App.
    if (onDead) {
      if (track) track.addEventListener('ended', () => onDead('Das Mikrofon wurde vom System beendet.'));
      node.onprocessorerror = () => onDead('Die Erkennung ist abgestürzt.');
    }
    node.port.onmessage = (e) => {
      const m = e.data || {};
      if (m.lv !== undefined) { if (onLevel) onLevel(m.lv, m.at); }
      else if (m.leak !== undefined) { if (onLeak) onLeak(m.leak, m.n); }
      else if (m.cap !== undefined) { if (onCapture) onCapture(m.cap, m.from); }
      else if (m.t !== undefined) onOnset(m.t, m);
      else if (m.pending !== undefined) { if (onPending) onPending(m.pending); }
      else if (m.ready) { if (m.version !== VERSION && onStale) onStale(m.version || 'alt'); }
      else if (onInfo) onInfo(m);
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
    // Bis zu dieser Zeit (Audio-Uhr, wie das Mikrofon sie sieht) spielt nur die App: Rest ihrer Töne lernen
    learnUntil(t) {
      node.port.postMessage({ learnUntil: t });
    },
    // Hier soll laut Takt ein Ton kommen (Audio-Uhr, wie das Mikrofon sie sieht)
    expect(t) {
      node.port.postMessage({ expect: t });
    },
    // Tempo der Runde: davon hängt ab, wie lange nach einem Ton ein schwacher Ansatz als Nachklang gilt
    tempo(bpm) {
      node.port.postMessage({ bpm });
    },
    // Aufnahme neben der Erkennung beenden (capture: true beim Start)
    stopCapture() {
      node.port.postMessage({ capture: false });
    },
    stop() {
      node.port.postMessage({ stop: true }); // sonst läuft die Erkennung für immer weiter
      node.port.onmessage = null;
      try { src.disconnect(); } catch (err) { /* schon getrennt */ }
      release();
    },
  };
}

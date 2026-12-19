// SPDX-License-Identifier: GPL-3.0-or-later
// Läuft vor der App und unabhängig von ihr (kein Modul, keine Importe).
// Aufgaben: Fehler sichtbar machen, einen Ausweg anbieten, den Service Worker anmelden.
(function () {
  'use strict';

  // Alte oder neue Bedienung: Die alte liegt daneben unter alt/. Wer sie gewählt hat, wird beim
  // Öffnen dorthin geschickt (nur wenn es sie hier gibt). Der Schalter steht in den Einstellungen.
  var UI_KEY = 'rhythmus-puzzle.ui';
  function hasAlt() {
    return fetch('alt/', { method: 'HEAD', cache: 'no-store' }).then(function (r) { return r.ok; }, function () { return false; });
  }
  try {
    if (localStorage.getItem(UI_KEY) === 'alt') {
      hasAlt().then(function (ok) { if (ok) location.replace('alt/'); });
    }
  } catch (err) { /* Speicher gesperrt: bei der neuen bleiben */ }
  document.addEventListener('DOMContentLoaded', function () {
    var card = document.getElementById('ui-card');
    var button = document.getElementById('ui-switch');
    if (!card || !button) return;
    hasAlt().then(function (ok) { card.hidden = !ok; });
    button.addEventListener('click', function () {
      try { localStorage.setItem(UI_KEY, 'alt'); } catch (err) { /* dann eben ohne Merken */ }
      location.href = 'alt/';
    });
  });

  var banner = null;

  // Löscht alles, was der Browser für die App zwischengespeichert hat, und lädt neu.
  // Takt, Einstellungen und Fortschritt bleiben erhalten.
  function recover() {
    var jobs = [];
    try {
      // Nur die eigenen Caches und der eigene Service Worker: Andere Apps auf derselben Domain
      // (etwa die App unter /rhythmus/ neben einer anderen) bleiben unberührt.
      if (window.caches) {
        jobs.push(caches.keys().then(function (keys) {
          return Promise.all(keys.filter(function (k) { return k.indexOf('rhythmus-puzzle-') === 0; }).map(function (k) { return caches.delete(k); }));
        }));
      }
      if (navigator.serviceWorker) {
        jobs.push(navigator.serviceWorker.getRegistration().then(function (reg) {
          return reg ? reg.unregister() : false;
        }));
      }
    } catch (err) { /* dann eben nur neu laden */ }
    var reload = function () { window.location.replace(window.location.pathname + '?neu=' + Date.now()); };
    Promise.all(jobs).then(reload, reload);
  }

  function show(text) {
    if (!document.body) return;
    if (!banner) {
      banner = document.createElement('div');
      banner.className = 'fatal';
      banner.setAttribute('role', 'alert');
      var msg = document.createElement('span');
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Neu laden';
      button.addEventListener('click', recover);
      banner.appendChild(msg);
      banner.appendChild(button);
      document.body.insertBefore(banner, document.body.firstChild);
    }
    banner.firstChild.textContent = text;
  }

  function describe(what) {
    if (!what) return 'unbekannt';
    if (what.message) return what.message;
    return String(what);
  }

  window.addEventListener('error', function (e) {
    var where = e.filename ? ' (' + e.filename.split('/').pop() + ':' + e.lineno + ')' : '';
    show('Fehler in der App: ' + describe(e.error || e) + where);
  });
  window.addEventListener('unhandledrejection', function (e) {
    show('Fehler in der App: ' + describe(e.reason));
  });

  // Lässt sich das Programm gar nicht laden (Datei fehlt, alte und neue Dateien gemischt), meldet sich das Skript-Element.
  var app = document.querySelector('script[type="module"]');
  if (app) {
    app.addEventListener('error', function () {
      show('Die App konnte nicht geladen werden.');
    });
  }

  // Für die App: eigene Meldungen anzeigen.
  window.rpShow = show;

  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('sw.js').catch(function () { /* dann ohne Offline-Betrieb */ });
  }
})();

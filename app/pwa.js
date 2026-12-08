/* PWA: Service Worker registrieren, Installieren-Knopf, Update-Hinweis */
(function () {
  'use strict';

  const installBtn = document.getElementById('installBtn');
  const updateBar = document.getElementById('updateBar');
  let deferredPrompt = null;

  /* ---------- Service Worker ---------- */
  // Nur über https:// oder localhost möglich (nicht über file://)
  if ('serviceWorker' in navigator && window.isSecureContext) {
    window.addEventListener('load', async () => {
      try {
        // Beim allerersten Besuch gibt es noch keinen Controller → dann kein Update-Hinweis
        const hadController = !!navigator.serviceWorker.controller;
        const reg = await navigator.serviceWorker.register('sw.js');
        // Neue Version installiert, während die alte noch läuft → Hinweis anzeigen
        reg.addEventListener('updatefound', () => {
          const sw = reg.installing;
          if (!sw) return;
          sw.addEventListener('statechange', () => {
            if (sw.state === 'activated' && hadController) updateBar.hidden = false;
          });
        });
      } catch (_) { /* App funktioniert auch ohne Offline-Modus */ }
    });
  }

  updateBar.querySelector('button').addEventListener('click', () => location.reload());

  /* ---------- Installieren ---------- */
  const isStandalone = () =>
    window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // eigenen Knopf statt Browser-Banner
    deferredPrompt = e;
    if (!isStandalone()) installBtn.hidden = false;
  });

  installBtn.addEventListener('click', async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice.catch(() => {});
      deferredPrompt = null;
      installBtn.hidden = true;
      return;
    }
    // iOS/Safari: kein Installationsdialog – Anleitung zeigen
    alert('So installierst du die App:\n\nTippe in Safari unten auf „Teilen“ (□↑) und dann auf „Zum Home-Bildschirm“.');
  });

  window.addEventListener('appinstalled', () => {
    installBtn.hidden = true;
    deferredPrompt = null;
  });

  // iPhone/iPad im Browser: Safari kennt kein beforeinstallprompt → Knopf trotzdem zeigen
  const ua = navigator.userAgent;
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
  if (isIOS && !isStandalone()) installBtn.hidden = false;
})();

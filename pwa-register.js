(() => {
  if (!('serviceWorker' in navigator)) return;

  const isProdHost =
    window.location.hostname === 'toolyfi.com' ||
    window.location.hostname === 'www.toolyfi.com';

  window.addEventListener('load', () => {
    if (!isProdHost) {
      navigator.serviceWorker.getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
      if ('caches' in window) {
        caches.keys()
          .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
          .catch(() => {});
      }
      return;
    }

    navigator.serviceWorker.register('/service-worker.js', { scope: '/' })
      .catch((error) => console.warn('Toolyfi PWA registration failed:', error));
  });

  let deferredPrompt;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    window.dispatchEvent(new CustomEvent('toolyfi:install-available'));
  });

  window.addEventListener('toolyfi:install', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
  });
})();

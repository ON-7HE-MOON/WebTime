(() => {
  let lastSignalAt = 0;
  let lastHeartbeatAt = 0;
  const HEARTBEAT_MS = 15000;

  function sendVisibleSignal(reason, type = 'pageVisible') {
    if (document.visibilityState !== 'visible') {
      return;
    }

    const now = Date.now();
    if (now - lastSignalAt < 1000) {
      return;
    }

    lastSignalAt = now;
    sendMessage(type, reason);
  }

  function sendHeartbeat(reason) {
    if (document.visibilityState !== 'visible') {
      return;
    }

    const now = Date.now();
    if (now - lastHeartbeatAt < HEARTBEAT_MS - 1000) {
      return;
    }

    lastHeartbeatAt = now;
    sendMessage('pageHeartbeat', reason);
  }

  function sendMessage(type, reason) {
    try {
      chrome.runtime.sendMessage({ type, reason }, () => {
        // Access lastError to keep Chrome quiet during extension reloads.
        void chrome.runtime.lastError;
      });
    } catch (_error) {
      // The background service worker can be unavailable during extension reloads.
    }
  }

  sendVisibleSignal('document-idle');
  sendHeartbeat('document-idle');
  window.setInterval(() => sendHeartbeat('visible-heartbeat'), HEARTBEAT_MS);
  window.addEventListener('focus', () => sendVisibleSignal('window-focus'), { passive: true });
  document.addEventListener('visibilitychange', () => {
    sendVisibleSignal('visibilitychange');
    sendHeartbeat('visibilitychange');
  }, { passive: true });
})();

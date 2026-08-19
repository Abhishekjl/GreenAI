// content.js — main entry point for content scripts
// All other modules are loaded before this one via manifest.json

(function () {
  'use strict';

  // Wait for the page to be interactive before starting
  function init() {
    const platform = detectPlatform();
    if (!platform) return; // not an AI platform we support

    console.log('[GreenAI] Detected platform:', platform.name);

    // Start submit detection (from submit.js)
    initSubmitDetection();

    // Start the live CO₂ preview badge (from badge.js)
    initLiveBadge();

    console.log('[GreenAI] Ready on', platform.name);
  }

  // Some platforms are SPAs — they may load the input after
  // DOMContentLoaded. Retry a few times if needed.
  let attempts = 0;
  function tryInit() {
    const platform = detectPlatform();
    if (!platform) return;

    // Check if the input area exists yet
    const hasInput = platform.selectors.textarea.some(sel => {
      try { return !!document.querySelector(sel); } catch(e) { return false; }
    });

    if (hasInput || attempts >= 5) {
      init();
    } else {
      attempts++;
      setTimeout(tryInit, 1000);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', tryInit);
  } else {
    tryInit();
  }

  // Re-init on SPA navigation (e.g. starting a new chat)
  let lastUrl = location.href;
  new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      attempts = 0;
      setTimeout(tryInit, 800);
    }
  }).observe(document.body, { subtree: true, childList: true });

})();

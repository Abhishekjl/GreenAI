// submit.js — detect when a query is actually submitted
// Uses TWO signals to avoid false positives:
// Signal 1: send button clicked / Enter pressed
// Signal 2: textarea content clears afterward

let lastCapturedText = '';
let submitSignalFired = false;
let submitSignalTimer = null;
let observerStarted    = false;

function initSubmitDetection() {
  const platform = detectPlatform();
  if (!platform) return;

  // Signal 1a: watch for click on send button
  // Use event delegation on document to survive DOM re-renders
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;

    const isSendBtn = platform.selectors.submit.some(sel => {
      try { return btn.matches(sel); } catch(e) { return false; }
    });

    // Also catch by aria-label heuristic
    const label = (btn.getAttribute('aria-label') || '').toLowerCase();
    const isHeuristic = label.includes('send') || label.includes('submit');

    if (isSendBtn || isHeuristic) {
      onSubmitSignal();
    }
  }, true); // capture phase — fires before page handlers

  // Signal 1b: watch for Enter key in the input
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      // Confirm focus is inside the prompt input
      const active = document.activeElement;
      const inInput = platform.selectors.textarea.some(sel => {
        try { return active.matches(sel) || active.closest(sel); } catch(e) { return false; }
      });
      if (inInput || active.isContentEditable) {
        onSubmitSignal();
      }
    }
  }, true);

  // Signal 2: MutationObserver watching the main chat area
  // Fires when content is added (new response streaming in)
  startMutationObserver();
}

function onSubmitSignal() {
  // Capture the text right now (before it clears)
  const text = readPromptText();
  if (text && text.length > 0) {
    lastCapturedText = text;
  }
  submitSignalFired = true;

  // Set a timeout — if Signal 2 doesn't come within 3s, reset
  clearTimeout(submitSignalTimer);
  submitSignalTimer = setTimeout(() => {
    submitSignalFired = false;
  }, 3000);
}

function startMutationObserver() {
  if (observerStarted) return;
  observerStarted = true;

  const target = document.querySelector('main') ||
                 document.querySelector('[role="main"]') ||
                 document.body;

  const observer = new MutationObserver((mutations) => {
    if (!submitSignalFired) return;

    // Check if textarea is now empty (Signal 2)
    const currentText = readPromptText();
    const inputCleared = (!currentText || currentText.length === 0);

    // Check if a new response div appeared (assistant message)
    const newAssistantMsg = mutations.some(m =>
      [...m.addedNodes].some(n =>
        n.nodeType === 1 && (
          n.matches?.('[data-message-author-role="assistant"]') ||
          n.querySelector?.('[data-message-author-role="assistant"]') ||
          n.matches?.('.assistant') ||
          (n.className && typeof n.className === 'string' && n.className.includes('assistant'))
        )
      )
    );

    if (inputCleared || newAssistantMsg) {
      clearTimeout(submitSignalTimer);
      submitSignalFired = false;

      if (lastCapturedText && lastCapturedText.length > 0) {
        // Fire the main event with the captured text
        onQueryConfirmed(lastCapturedText);
        lastCapturedText = '';
      }
    }
  });

  observer.observe(target, {
    childList:     true,
    subtree:       true,
    characterData: true
  });
}

// Called when we're confident a query was submitted
function onQueryConfirmed(text) {
  const platform  = detectPlatform();
  if (!platform) return;

  const model     = readModelName(platform);
  const words     = countWords(text);

  // Reuse Gemini Nano's read of this prompt if the badge already classified it
  // (no extra model call); otherwise fall back to the keyword/length heuristic.
  const sem         = (typeof peekSemantic === 'function') ? peekSemantic(text) : null;
  const queryType   = (sem && sem.task) ? sem.task : classifyQuery(text);
  const energyMult  = sem ? sem.energyMult  : null;
  const mediaOutput = sem ? sem.mediaOutput : null;
  const co2 = estimateCO2(platform, queryType, model, {
    withVariance: true,
    chars:        text.length,
    semanticMult: sem ? sem.mult : null,
    typeMult:     energyMult,
    mediaOutput:  mediaOutput || false
  });

  const entry = {
    ts:           Date.now(),
    platform:     platform.id,
    platformName: platform.name,
    queryType,
    model,
    co2,
    words,
    energyMult,   // carried so the measured recompute uses the same energy factor
    mediaOutput
  };

  saveQuery(entry);
  saveLastQuery(entry);

  console.log('[GreenAI] Query logged (predicted):', entry);

  // Refine the logged value using the ACTUAL response once it finishes
  // streaming — the most accurate signal we have. Non-blocking; if the
  // response element can't be found or never settles, the prediction stands.
  measureResponse(entry);
}

// ── RESPONSE MEASUREMENT ────────────────────────────────────────────────
const RESP_POLL_MS   = 500;    // how often to sample the response length
const RESP_STABLE_MS = 1500;   // stop once length is unchanged this long
const RESP_MAX_WAIT  = 90000;  // give up after this (very long generations)

// Find the latest assistant message element across platforms.
function findLatestAssistantEl() {
  const selectors = [
    '[data-message-author-role="assistant"]', // ChatGPT
    '[data-testid="assistant-message"]',
    '.font-claude-message',                    // Claude
    '.model-response-text',                    // Gemini
    'message-content',                         // Gemini web component
    '.assistant'
  ];
  for (const sel of selectors) {
    try {
      const els = document.querySelectorAll(sel);
      if (els.length) {
        const el = els[els.length - 1]; // most recent
        if (el && (el.innerText || '').trim().length) return el;
      }
    } catch (e) {}
  }
  return null;
}

// Poll the assistant response until its length stops growing, then recompute
// CO₂ from the measured output length and patch the stored entry.
function measureResponse(entry) {
  const started    = Date.now();
  let   lastLen    = 0;
  let   stableSince = Date.now();

  const tick = () => {
    const el  = findLatestAssistantEl();
    const len = el ? (el.innerText || '').trim().length : 0;
    const now = Date.now();

    if (len !== lastLen) { lastLen = len; stableSince = now; }

    const settled  = len > 0 && (now - stableSince) >= RESP_STABLE_MS;
    const timedOut = (now - started) >= RESP_MAX_WAIT;

    if (settled || (timedOut && len > 0)) {
      finalizeMeasurement(entry, len);
      return;
    }
    if (timedOut) return; // never found a response — keep the prediction
    setTimeout(tick, RESP_POLL_MS);
  };

  // Give the response a moment to start rendering before first sample.
  setTimeout(tick, 800);
}

function finalizeMeasurement(entry, responseChars) {
  const platform = detectPlatform();
  if (!platform) return;

  const co2 = estimateCO2FromResponse(platform, entry.queryType, entry.model, responseChars, {
    typeMult:    entry.energyMult,
    mediaOutput: entry.mediaOutput
  });

  updateQueryByTs(entry.ts, {
    co2,
    responseChars,
    responseWords: Math.round(responseChars / 5.5),
    measured: true
  });

  console.log('[GreenAI] Response measured:', responseChars, 'chars →', co2.toFixed(3), 'g (was ' + entry.co2.toFixed(3) + ' g predicted)');
}

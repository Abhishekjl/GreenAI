// detector.js — 5-strategy cascade to read prompt text
// Never relies on a single selector. Falls through gracefully.

// Strategy 1: data-testid (most stable across updates)
function strategyTestId() {
  const el = document.querySelector(
    '[data-testid="chat-input"], [data-testid="send-button-input"]'
  );
  return el ? (el.value || el.innerText || '').trim() : null;
}

// Strategy 2: known stable IDs (ChatGPT specific)
function strategyKnownId() {
  const el = document.querySelector('#prompt-textarea');
  return el ? (el.value || el.innerText || '').trim() : null;
}

// Strategy 3: Quill rich-text editor (Gemini)
// Quill wraps content in <p> tags inside .ql-editor
function strategyQuill() {
  const el = document.querySelector('.ql-editor[contenteditable="true"]');
  if (!el) return null;
  const paragraphs = [...el.querySelectorAll('p')];
  if (paragraphs.length) {
    return paragraphs.map(p => p.innerText).join(' ').trim();
  }
  return el.innerText.trim() || null;
}

// Strategy 4: heuristic proximity — find a large contenteditable
// near the send button. Works even when CSS classes rotate.
function strategyHeuristic() {
  const sendBtn = findSendButton();
  if (!sendBtn) return null;

  const editables = [...document.querySelectorAll('[contenteditable="true"]')];
  const candidates = editables.filter(el => {
    // Must be visible and have meaningful size
    const rect = el.getBoundingClientRect();
    return rect.width > 100 && rect.height > 20 && isNearElement(el, sendBtn, 400);
  });

  if (!candidates.length) return null;

  // Pick the one with the most text (the actual input, not decorative)
  candidates.sort((a, b) => b.innerText.length - a.innerText.length);
  return candidates[0].innerText.trim() || null;
}

// Strategy 5: real <textarea> fallback (Copilot, Perplexity)
function strategyTextarea() {
  const areas = [...document.querySelectorAll('textarea')].filter(t => {
    const rect = t.getBoundingClientRect();
    return rect.width > 100 && !t.readOnly && rect.height > 30;
  });
  return areas.length ? areas[0].value.trim() : null;
}

// Main exported function — try all strategies in order
function readPromptText() {
  const strategies = [
    strategyTestId,
    strategyKnownId,
    strategyQuill,
    strategyHeuristic,
    strategyTextarea
  ];

  for (const strategy of strategies) {
    try {
      const text = strategy();
      if (text && text.length > 0) return text;
    } catch(e) {
      // Strategy failed silently, try the next
    }
  }
  return null;
}

// Find the send button using the current platform's selector list
function findSendButton() {
  const platform = detectPlatform();
  if (!platform) return null;

  for (const sel of platform.selectors.submit) {
    try {
      const btn = document.querySelector(sel);
      if (btn) return btn;
    } catch(e) {}
  }

  // Heuristic fallback: find any button containing an arrow/send icon
  // near the bottom of the page
  const buttons = [...document.querySelectorAll('button')];
  const heuristic = buttons.find(btn => {
    const label = (btn.getAttribute('aria-label') || '').toLowerCase();
    const rect = btn.getBoundingClientRect();
    return (label.includes('send') || label.includes('submit')) &&
           rect.bottom > window.innerHeight * 0.5;
  });
  return heuristic || null;
}

// Check whether two elements are within maxPx pixels of each other
function isNearElement(a, b, maxPx) {
  try {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    const dx = Math.abs((ra.left + ra.width / 2) - (rb.left + rb.width / 2));
    const dy = Math.abs((ra.top  + ra.height / 2) - (rb.top  + rb.height / 2));
    return Math.sqrt(dx * dx + dy * dy) < maxPx;
  } catch(e) {
    return false;
  }
}

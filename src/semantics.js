// semantics.js — content-script client for the Gemini Nano classifier that
// lives in the background service worker (background.js).
//
// It turns Nano's semantic read of a prompt into (a) a better query TYPE than
// the keyword regex and (b) a size/effort multiplier that stands in for the
// crude character-length multiplier — because inference energy is driven by
// the size of the RESPONSE, which depends on what the prompt actually asks
// for. When Nano is unavailable, callers fall back to the local heuristic.

const SEM_CACHE = new Map();   // trimmed text -> { task, size, complexity, mult }
const SEM_MAX_CACHE = 40;
let nanoAvailable = null;      // null = unknown, true / false once probed

// Expected-output size → multiplier. medium ≈ 1.0 matches the heuristic's
// average-prompt baseline so the two paths are on the same scale.
const SIZE_FACTOR = { short: 0.5, medium: 1.0, long: 2.2, huge: 4.0 };

// Size/effort factor (the "how big" axis). Nano's energyVsText handles the
// "what kind of work" axis separately.
function sizeMultiplier(result) {
  if (!result) return null;
  const size = SIZE_FACTOR[result.size] || 1.0;
  // Complexity 1..5 → 0.7× .. 1.8×, so a hard reasoning task actually registers.
  const cx     = Math.min(Math.max(result.complexity || 2, 1), 5);
  const effort = 0.7 + (cx - 1) * 0.275;
  return Math.min(Math.max(size * effort, 0.4), 6.0);
}

function probeNano() {
  try {
    chrome.runtime.sendMessage({ type: 'greenai_availability' }, (resp) => {
      if (chrome.runtime.lastError) { nanoAvailable = false; return; }
      nanoAvailable = !!(resp && resp.availability && resp.availability !== 'unavailable');
      console.log('[GreenAI] Gemini Nano availability:', resp && resp.availability);
    });
  } catch (e) {
    nanoAvailable = false;
  }
}

// Ask Nano to classify `text`. Resolves to an enriched result, or null if Nano
// is unavailable / errors / times out. Results are cached by exact text.
function classifyWithNano(text) {
  return new Promise((resolve) => {
    if (!text || nanoAvailable === false) return resolve(null);
    const key = text.trim();
    if (!key) return resolve(null);
    if (SEM_CACHE.has(key)) return resolve(SEM_CACHE.get(key));

    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; resolve(null); } }, 8000);

    try {
      chrome.runtime.sendMessage({ type: 'greenai_classify', text: key }, (resp) => {
        if (done) return;
        done = true;
        clearTimeout(timer);

        if (chrome.runtime.lastError || !resp || !resp.ok) {
          if (resp && resp.reason === 'unavailable') nanoAvailable = false;
          return resolve(null);
        }

        const r = resp.result;
        const enriched = {
          task:        r.modality,        // free-form modality label (for display + type)
          energyMult:  r.energyVsText,    // grounded "what kind of work" factor
          mediaOutput: r.mediaOutput,     // non-text output → don't scale by length
          size:        r.size,
          complexity:  r.complexity,
          mult:        sizeMultiplier(r)  // "how big" factor
        };
        if (SEM_CACHE.size >= SEM_MAX_CACHE) {
          SEM_CACHE.delete(SEM_CACHE.keys().next().value); // evict oldest
        }
        SEM_CACHE.set(key, enriched);
        resolve(enriched);
      });
    } catch (e) {
      done = true;
      clearTimeout(timer);
      resolve(null);
    }
  });
}

// Synchronous cache peek — lets submit.js reuse the badge's last Nano result
// for the same text without firing another classification.
function peekSemantic(text) {
  if (!text) return null;
  return SEM_CACHE.get(text.trim()) || null;
}

// Nano availability for UI: true (active) / false (unavailable) / null (probing).
function isNanoAvailable() {
  return nanoAvailable;
}

probeNano();

// background.js — service worker running Chrome's built-in Gemini Nano
// (Prompt API) to read the SEMANTICS of a prompt: what kind of task it is and
// how large a response it will likely produce (the real driver of inference
// energy). Runs fully on-device. Prompt text is used transiently to classify
// and is never stored or sent anywhere.
//
// Requires a Chrome build/device where the Prompt API + Gemini Nano are
// available. When unavailable, this simply reports 'unavailable' and the
// content script falls back to its local length/keyword heuristic.

const SYSTEM_PROMPT =
  'You estimate the energy cost of answering AI chat prompts. ' +
  'You reply only with compact JSON, never prose.';

// Resolve the Prompt API global across Chrome versions / naming.
function getLM() {
  if (typeof self !== 'undefined') {
    if (self.LanguageModel) return self.LanguageModel;
    if (self.ai && self.ai.languageModel) return self.ai.languageModel;
  }
  return null;
}

async function getAvailability() {
  const LM = getLM();
  if (!LM) return 'unavailable';
  try {
    if (typeof LM.availability === 'function') {
      return await LM.availability(); // 'available'|'downloadable'|'downloading'|'unavailable'
    }
    if (typeof LM.capabilities === 'function') { // older API shape
      const c = await LM.capabilities();
      if (c.available === 'readily')        return 'available';
      if (c.available === 'after-download') return 'downloadable';
      return 'unavailable';
    }
  } catch (e) {}
  return 'unavailable';
}

let basePromise = null;
async function getBaseSession() {
  if (basePromise) return basePromise;
  const LM = getLM();
  if (!LM) throw new Error('no-nano');
  basePromise = (async () => {
    try {
      return await LM.create({ initialPrompts: [{ role: 'system', content: SYSTEM_PROMPT }] });
    } catch (e) {
      return await LM.create({ systemPrompt: SYSTEM_PROMPT }); // older shape
    }
  })().catch((err) => { basePromise = null; throw err; });
  return basePromise;
}

// Nano is the classifier. It returns a FREE-FORM modality label (so we don't
// maintain a fixed list) plus energyVsText — how much energy answering costs
// relative to a plain text chat — anchored with examples so the number is
// grounded rather than invented. We keep no hardcoded modality taxonomy here.
const INSTRUCTION =
`You estimate the energy cost of answering an AI chat prompt.
Reply with ONLY compact JSON, no markdown:
{"modality":"text","energyVsText":1,"size":"short|medium|long|huge","complexity":1,"mediaOutput":false}
Fields:
- modality: short label for what is produced (e.g. text, code, image, video, audio, 3d model, spreadsheet, web search). Use the most specific fitting word.
- energyVsText: how much MORE energy answering needs vs a normal text reply (text = 1). Anchors: casual text 1, code 2.5, web search 3.5, deep reasoning 4, image generation 18, audio/music 30, video generation 120. Reason by analogy for anything unlisted.
- size: expected length of the AI's RESPONSE (ignore for media generation).
- complexity: reasoning effort, integer 1 (trivial) to 5 (very hard).
- mediaOutput: true if the output is an image, audio, video or other non-text media.
Prompt:
"""%%PROMPT%%"""
JSON:`;

function parseResult(raw) {
  if (!raw) return null;
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]);

    const size = ['short', 'medium', 'long', 'huge'].includes(o.size) ? o.size : 'medium';

    let cx = parseInt(o.complexity, 10);
    if (!(cx >= 1 && cx <= 5)) cx = 2;

    // Free-form modality → short, safe label for display.
    let modality = (typeof o.modality === 'string' ? o.modality : 'text')
      .toLowerCase().replace(/[^a-z0-9 \-]/g, '').trim().slice(0, 18) || 'text';

    // Grounded energy factor, clamped against hallucinated extremes.
    let energy = parseFloat(o.energyVsText);
    if (!(energy > 0)) energy = 1;
    energy = Math.min(Math.max(energy, 0.5), 300);

    const mediaOutput = (typeof o.mediaOutput === 'boolean')
      ? o.mediaOutput
      : energy >= 15; // media-scale cost implies non-text output

    return { modality, energyVsText: energy, size, complexity: cx, mediaOutput };
  } catch (e) {
    return null;
  }
}

async function classify(text) {
  const availability = await getAvailability();
  if (availability === 'unavailable') return { ok: false, reason: 'unavailable' };

  let base;
  try {
    base = await getBaseSession();
  } catch (e) {
    return { ok: false, reason: availability === 'downloadable' ? 'downloading' : 'error' };
  }

  // Bound the prompt we feed Nano; sanitize the JSON-delimiter sequence.
  const snippet = (text.length > 1500 ? text.slice(0, 1500) : text).replace(/"""/g, '"');
  const prompt = INSTRUCTION.replace('%%PROMPT%%', snippet);

  let session = base;
  let cloned = false;
  try {
    // Clone per request so classifications don't accumulate context.
    if (typeof base.clone === 'function') { session = await base.clone(); cloned = true; }
    const raw = await session.prompt(prompt);
    if (cloned && session.destroy) { try { session.destroy(); } catch (_) {} }
    const result = parseResult(raw);
    if (!result) return { ok: false, reason: 'parse' };
    return { ok: true, result, availability };
  } catch (e) {
    if (cloned && session.destroy) { try { session.destroy(); } catch (_) {} }
    basePromise = null; // session may be broken — force recreate next time
    return { ok: false, reason: 'error' };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === 'greenai_availability') {
    getAvailability().then((a) => sendResponse({ availability: a }));
    return true; // async
  }
  if (msg.type === 'greenai_classify' && typeof msg.text === 'string') {
    classify(msg.text).then(sendResponse);
    return true; // async
  }
});

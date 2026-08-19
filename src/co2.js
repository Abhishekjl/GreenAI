// co2.js — estimate CO₂ in grams for a single query
//
// Model:  CO₂ = co2Base(platform) × type × model × length × variance
// Bases are energy-derived: Wh-per-median-query × 0.48 gCO₂e/Wh (world-avg grid).
//
// Sources: Google "Measuring the environmental impact of AI inference" (2025,
// measured 0.24 Wh / 0.03–0.11 g per Gemini text prompt); OpenAI per-query
// figure (0.34 Wh, 2025); Luccioni et al. "Power Hungry Processing" (2023,
// image gen ≈ 10–60× text). DIRECTIONAL ONLY: published per-query estimates
// span 0.03 g → several grams; no provider publishes verified data. The value
// here is in RELATIVE comparisons (image vs text, Opus vs Haiku), not absolutes.

// Fallback coefficients — energy of each task vs a plain text chat (text = 1).
// ONLY used on the keyword-classifier path (when Gemini Nano is unavailable).
// On the Nano path, the model returns its own grounded energyVsText instead,
// so novel modalities we never listed here still get a sensible estimate.
const TYPE_MULTIPLIERS = {
  text:      1.0,
  code:      2.5,    // code gen uses more tokens + longer context
  search:    3.5,    // multi-step retrieval + synthesis
  reasoning: 4.0,    // extended thinking / o1-style chains
  image:    18.0,    // image gen is 10-20x text per published research
  audio:    30.0,    // speech / music generation
  video:   120.0     // video gen ≈ many frames of image gen — far the priciest
};

// Media generations don't produce a text response, so their cost lives in the
// type coefficient, not in response length.
const MEDIA_TYPES = new Set(['image', 'audio', 'video']);

function typeMultiplierFor(platform, queryType) {
  // Perplexity's base already includes retrieval, so don't stack 'search'.
  const effectiveType = (platform.id === 'perplexity' && queryType === 'search')
    ? 'text'
    : queryType;
  return TYPE_MULTIPLIERS[effectiveType] || 1.0;
}

// CO₂ equivalent per km driven (average car) — for equivalence display
const CO2_PER_KM = 0.21; // grams per meter

// Length scaling: the base rates assume an average ~100-character prompt.
// Longer prompts mean more input tokens and typically longer responses,
// so cost grows with length (capped — a huge prompt isn't 25x).
// Scaling on CHARACTERS (not words) so the live estimate moves on every
// keystroke, not only when a word is completed.
function lengthMultiplier(chars) {
  if (!chars || chars <= 0) return 0.5;
  const mult = 0.5 + chars / 200;
  return Math.min(Math.max(mult, 0.5), 4.0);
}

// Pre-send estimate.
// opts: {
//   withVariance  — add ±15% real-world jitter (off for the live badge)
//   chars         — prompt length, used only by the keyword fallback
//   semanticMult  — Nano's size/effort factor (replaces the length proxy)
//   typeMult      — Nano's grounded energyVsText (replaces the type table)
//   mediaOutput   — true for image/audio/video: cost is in typeMult, not size
// }
function estimateCO2(platform, queryType, modelKey, opts = {}) {
  if (!platform) return 0;
  const { withVariance = true, chars = 0, semanticMult = null,
          typeMult = null, mediaOutput = false } = opts;

  const base = platform.co2Base;

  // Type/energy factor: prefer Nano's grounded number, else the fallback table.
  const tMult = (typeMult != null && typeMult > 0)
    ? Math.min(Math.max(typeMult, 0.3), 300)
    : typeMultiplierFor(platform, queryType);

  const mMult = (platform.multipliers && platform.multipliers[modelKey])
    ? platform.multipliers[modelKey]
    : 1.0;

  // Size factor. Media generations don't scale with text length, so skip it.
  // Otherwise use Nano's size read, else the crude character-length proxy.
  let sMult;
  if (mediaOutput) {
    sMult = 1.0;
  } else if (semanticMult != null && semanticMult > 0) {
    sMult = Math.min(Math.max(semanticMult, 0.4), 6.0);
  } else {
    sMult = lengthMultiplier(chars);
  }

  const variance = withVariance ? (0.85 + Math.random() * 0.30) : 1.0;

  return base * tMult * mMult * sMult * variance;
}

// Cost from the ACTUAL response after it finishes streaming. Output length is
// the dominant driver of inference energy, so this is the most accurate signal
// available — it replaces the pre-send size guess for the logged record.
// Calibrated so a ~1000-character response (roughly the median) ≈ 1.0×.
function responseSizeMultiplier(responseChars) {
  if (!responseChars || responseChars <= 0) return 1.0;
  const mult = 0.3 + responseChars / 1400;
  return Math.min(Math.max(mult, 0.3), 8.0);
}

// Cost from the ACTUAL response. opts.typeMult / opts.mediaOutput carry over
// Nano's read (stored on the entry) so the measured value uses the same
// energy factor and media handling as the pre-send estimate.
function estimateCO2FromResponse(platform, queryType, modelKey, responseChars, opts = {}) {
  if (!platform) return 0;
  const { typeMult = null, mediaOutput = null } = opts;

  const base = platform.co2Base;

  const tMult = (typeMult != null && typeMult > 0)
    ? Math.min(Math.max(typeMult, 0.3), 300)
    : typeMultiplierFor(platform, queryType);

  const mMult = (platform.multipliers && platform.multipliers[modelKey])
    ? platform.multipliers[modelKey]
    : 1.0;

  // Media generations (image/audio/video) don't produce a text response, so a
  // one-line reply shouldn't shrink them — their cost is in the type factor.
  const isMedia = (mediaOutput != null) ? mediaOutput : MEDIA_TYPES.has(queryType);
  const sizeMult = isMedia ? 1.0 : responseSizeMultiplier(responseChars);

  // No random variance here: this is a measurement, not a guess.
  return base * tMult * mMult * sizeMult;
}

// Convert grams CO₂ → a human-readable driving-distance equivalent.
// CO2_PER_KM is 0.21 g per METRE (= 210 g/km, an average petrol car).
function co2ToEquivalent(grams) {
  const meters = grams / CO2_PER_KM;
  if (meters < 1)    return { value: (meters * 100).toFixed(1), unit: 'cm driven equiv.' };
  if (meters < 1000) return { value: meters.toFixed(1),         unit: 'm driven equiv.' };
  return               { value: (meters / 1000).toFixed(2),     unit: 'km driven equiv.' };
}

// Severity thresholds (grams), rescaled to the energy-derived bases:
// a normal text query ≈ 0.11–0.18 g, code ≈ 0.4 g, reasoning ≈ 0.6 g,
// image generation ≈ 2–3 g.
function co2Severity(grams) {
  if (grams < 0.15) return { label: 'Very low', color: '#1baf7a' };
  if (grams < 0.4)  return { label: 'Low',      color: '#1baf7a' };
  if (grams < 1.0)  return { label: 'Medium',   color: '#eda100' };
  if (grams < 3.0)  return { label: 'High',      color: '#eb6834' };
  return              { label: 'Very high', color: '#e34948' };
}

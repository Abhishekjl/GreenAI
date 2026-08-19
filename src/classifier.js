// classifier.js — classify a prompt into a query type
// Each type maps to a different CO₂ multiplier in co2.js

// Video generation — checked BEFORE image, since "video" is the more specific
// (and far more expensive) request. Includes the major text-to-video models.
const VIDEO_KEYWORDS = [
  /\b(generate|create|make|produce|render|animate|synthesize)\b.*\b(video|animation|clip|gif|movie|footage|reel|short)\b/i,
  /\b(video|animation|clip)\b.*\b(of|showing|depicting|with)\b/i,
  /\btext[- ]?to[- ]?video\b/i,
  /\b(sora|veo|runway|kling|pika|luma|dream ?machine)\b/i
];

const IMAGE_KEYWORDS = [
  /\b(generate|create|draw|make|design|paint|render|produce)\b.*\b(image|photo|picture|illustration|artwork|logo|icon|banner|thumbnail|portrait|landscape|meme)\b/i,
  /\b(image|photo|picture|illustration)\b.*\b(of|showing|depicting|with)\b/i,
  /\bdall-?e\b/i,
  /\bmidjourney\b/i,
  /\bstable diffusion\b/i
];

const CODE_KEYWORDS = [
  /\b(write|create|build|implement|code|develop|make)\b.{0,30}\b(function|class|script|program|api|component|module|app|tool|bot)\b/i,
  /\b(debug|fix|refactor|optimise|optimize|review)\b.{0,20}\b(code|function|script|bug|error|this)\b/i,
  /\b(python|javascript|typescript|react|node|sql|css|html|bash|rust|golang|java|c\+\+)\b/i,
  /```/
];

const SEARCH_KEYWORDS = [
  /\b(latest|recent|current|today|2026|news|now)\b/i,
  /\b(search|find|look up|google|what is happening)\b/i,
  /\b(price of|stock|weather|who won|when did)\b/i
];

const LONG_THINKING_KEYWORDS = [
  /\b(reason through|think step by step|analyze carefully|deep analysis)\b/i,
  /\bo1\b/i,
  /\bthink hard\b/i
];

function classifyQuery(text) {
  if (!text) return 'text';

  // Video generation check (highest multiplier — check first, before image)
  for (const pattern of VIDEO_KEYWORDS) {
    if (pattern.test(text)) return 'video';
  }

  // Image generation check
  for (const pattern of IMAGE_KEYWORDS) {
    if (pattern.test(text)) return 'image';
  }

  // Long-form reasoning / o1-style
  for (const pattern of LONG_THINKING_KEYWORDS) {
    if (pattern.test(text)) return 'reasoning';
  }

  // Code tasks
  for (const pattern of CODE_KEYWORDS) {
    if (pattern.test(text)) return 'code';
  }

  // Web search queries
  for (const pattern of SEARCH_KEYWORDS) {
    if (pattern.test(text)) return 'search';
  }

  return 'text';
}

// Word count helper used by multiple modules
function countWords(text) {
  if (!text) return 0;
  return text.trim().split(/\s+/).filter(Boolean).length;
}

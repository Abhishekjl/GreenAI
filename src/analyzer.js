// analyzer.js — analyze a prompt for inefficiency patterns
// Pure rule-based, no AI, runs entirely locally

const FILLER_PATTERNS = [
  /^(can you (please |kindly )?)/i,
  /^(could you (please |kindly )?)/i,
  /^(would you (please |kindly )?)/i,
  /^(i (want|need|would like) you to )/i,
  /^(i was wondering if you (could|can) )/i,
  /^(hey (claude|chatgpt|gemini|ai|there)[,.]?\s*)/i,
  /^(hi[,.]?\s*)/i,
  /^(hello[,.]?\s*)/i,
  /^(please )/i
];

const URGENCY_PATTERNS = [
  /\b(asap|urgent|urgently|immediately|right now|right away)\b/i,
  /\bpretty please\b/i,
  /\bi really need\b/i,
  /\bimportant:\s/i
];

const VAGUE_STARTERS = [
  /^(help( me)?|explain|describe|tell me|what (is|are)|how|why|can you)[^.?!]{0,25}[?.]?\s*$/i
];

// Main analyzer — returns array of issue objects
function analyzePrompt(text) {
  if (!text || text.trim().length === 0) return [];

  const issues = [];
  const words = countWords(text);
  const lower = text.toLowerCase();

  // Rule 1: too short / vague
  if (words > 0 && words < 8) {
    issues.push({
      type: 'vague',
      severity: 'warn',
      title: `Short prompt (${words} words) — likely vague`,
      desc: 'Vague prompts cause follow-up messages, multiplying your footprint 2–3×.',
      tip: 'Add: what format you want, what context matters, what the output should look like.',
      savingGrams: 0.008,
      icon: 'ti-alert-triangle'
    });
  }

  // Rule 2: filler openers
  const fillerMatch = FILLER_PATTERNS.find(p => p.test(text));
  if (fillerMatch) {
    const stripped = text.replace(fillerMatch, '').trim();
    const optimized = stripped.charAt(0).toUpperCase() + stripped.slice(1);
    issues.push({
      type: 'filler',
      severity: 'info',
      title: 'Filler opener detected',
      desc: 'Phrases like "Can you please..." add tokens with zero information value.',
      tip: 'Remove the opener — the AI responds identically without it.',
      optimizedText: optimized,
      savingGrams: 0.0003,
      icon: 'ti-scissors'
    });
  }

  // Rule 3: urgency padding
  const urgencyCount = URGENCY_PATTERNS.filter(p => p.test(text)).length;
  if (urgencyCount >= 1) {
    issues.push({
      type: 'urgency',
      severity: 'info',
      title: 'Urgency words don\'t speed up AI',
      desc: '"ASAP", "urgent", "important" add tokens but have zero effect on response speed.',
      tip: 'Remove emotional padding — save tokens, same response speed.',
      savingGrams: 0.0002,
      icon: 'ti-clock-off'
    });
  }

  // Rule 4: image generation detected
  if (classifyQuery(text) === 'image') {
    issues.push({
      type: 'image',
      severity: 'warn',
      title: 'Image generation uses ~18× more energy',
      desc: 'One image gen query costs as much as ~18 text queries on the same platform.',
      tip: 'Consider: could a detailed text description work instead?',
      savingGrams: 0.072,
      icon: 'ti-photo-off'
    });
  }

  // Rule 5: very long prompt — possible redundancy
  if (words > 80) {
    issues.push({
      type: 'long',
      severity: 'info',
      title: `Long prompt (${words} words) — check for redundancy`,
      desc: 'Prompts over 80 words often contain repeated context the AI doesn\'t need.',
      tip: 'Remove background info that doesn\'t change the output.',
      savingGrams: 0.001 * Math.floor(words / 20),
      icon: 'ti-cut'
    });
  }

  // Rule 6: vague single-sentence check
  if (words >= 3 && words <= 12 && VAGUE_STARTERS.some(p => p.test(text.trim()))) {
    if (!issues.find(i => i.type === 'vague')) {
      issues.push({
        type: 'vague',
        severity: 'info',
        title: 'Prompt looks like it needs more context',
        desc: 'Single-sentence vague prompts often result in 2–3 follow-ups.',
        tip: 'Specify: the format, the audience, the length, or examples of what you want.',
        savingGrams: 0.006,
        icon: 'ti-help'
      });
    }
  }

  return issues;
}

// Return the single most impactful tip from issues list
function topTip(issues) {
  if (!issues.length) return null;
  return issues.sort((a, b) => b.savingGrams - a.savingGrams)[0];
}

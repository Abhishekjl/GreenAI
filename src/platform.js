// platform.js — detect which AI platform we're on
// Returns a platform config object used by all other modules

const PLATFORMS = {
  chatgpt: {
    name: 'ChatGPT',
    color: '#2a78d6',
    // grams CO₂e per median text query = 0.34 Wh × 0.48 gCO₂e/Wh (world-avg grid).
    // 0.34 Wh is OpenAI's own per-query figure (Altman, 2025).
    co2Base: 0.16,
    selectors: {
      textarea: [
        '#prompt-textarea',
        '[data-testid="send-button-input"]',
        '[contenteditable][data-virtualkeyboard]',
        'div[contenteditable="true"][tabindex="0"]'
      ],
      submit: [
        'button[data-testid="send-button"]',
        'button[aria-label="Send message"]',
        'button[aria-label="Send prompt"]'
      ],
      model: [
        'button[aria-label*="model"]',
        '[data-testid="model-switcher-dropdown-button"]',
        'span[data-state]'
      ]
    },
    multipliers: {
      'gpt-4o':      1.0,
      'gpt-4o-mini': 0.2,
      'o1':          3.5,
      'o1-mini':     1.8,
      'gpt-4':       1.2
      // NOTE: no 'image' key here — image cost is applied via the query-TYPE
      // multiplier in co2.js. Keeping it here too would double-count (324×).
    }
  },

  claude: {
    name: 'Claude',
    color: '#c96b3a',
    // ~0.30 Wh × 0.48 gCO₂e/Wh. Anthropic doesn't publish per-query energy;
    // estimated as slightly below ChatGPT (comparable model class).
    co2Base: 0.14,
    selectors: {
      textarea: [
        '[data-testid="chat-input"]',
        '.ProseMirror[contenteditable="true"]',
        '[contenteditable="true"][aria-label]'
      ],
      submit: [
        'button[aria-label="Send message"]',
        'button[data-testid="send-button"]'
      ],
      model: [
        '[data-testid="model-selector-dropdown"]',
        'button[aria-label*="Claude"]'
      ]
    },
    multipliers: {
      'haiku':  0.12,
      'sonnet': 1.0,
      'opus':   3.2
    }
  },

  gemini: {
    name: 'Gemini',
    color: '#eb6834',
    // 0.24 Wh × 0.48 gCO₂e/Wh. 0.24 Wh is Google's own MEASURED median
    // Gemini text-prompt energy (technical report, Aug 2025).
    co2Base: 0.11,
    selectors: {
      textarea: [
        '.ql-editor[contenteditable="true"]',
        'rich-textarea [contenteditable]',
        'textarea[aria-label*="message"]',
        '[contenteditable="true"][role="textbox"]'
      ],
      submit: [
        'button.send-button',
        'button[aria-label="Send message"]',
        'button[aria-label*="Send"]'
      ],
      model: [
        '.model-selector',
        'button[aria-label*="Gemini"]'
      ]
    },
    multipliers: {
      'flash':   0.3,
      'pro':     1.0,
      'ultra':   2.8,
      'default': 1.0
    }
  },

  copilot: {
    name: 'Copilot',
    color: '#7c9dff',
    // GPT-4-class backend, ~0.34 Wh × 0.48 gCO₂e/Wh.
    co2Base: 0.16,
    selectors: {
      textarea: [
        'textarea#userInput',
        'textarea[placeholder*="Ask"]',
        'textarea[aria-label*="message"]',
        'div[contenteditable="true"]'
      ],
      submit: [
        'button[aria-label="Submit"]',
        'button[aria-label="Send"]',
        'button[type="submit"]'
      ],
      model: []
    },
    multipliers: {
      'default': 1.0
    }
  },

  perplexity: {
    name: 'Perplexity',
    color: '#888888',
    // Retrieval + synthesis, ~0.37 Wh × 0.48 gCO₂e/Wh. Base already reflects
    // the search step, so the 'search' query-type multiplier is skipped for
    // Perplexity in co2.js to avoid double-counting.
    co2Base: 0.18,
    selectors: {
      textarea: [
        'textarea[placeholder="Ask anything..."]',
        'textarea[placeholder*="Ask"]',
        'div[contenteditable="true"]'
      ],
      submit: [
        'button[aria-label="Submit"]',
        'button[type="submit"]'
      ],
      model: [
        '.focus-mode-selector',
        '[data-testid="focus-selector"]'
      ]
    },
    multipliers: {
      'default':    1.0,
      'pro-search': 4.5,
      'academic':   2.0
    }
  }
};

// Detect platform from current URL
function detectPlatform() {
  const host = window.location.hostname;
  if (host.includes('chatgpt.com') || host.includes('chat.openai.com')) return { id: 'chatgpt', ...PLATFORMS.chatgpt };
  if (host.includes('claude.ai'))        return { id: 'claude',      ...PLATFORMS.claude };
  if (host.includes('gemini.google.com'))return { id: 'gemini',      ...PLATFORMS.gemini };
  if (host.includes('copilot.microsoft'))return { id: 'copilot',     ...PLATFORMS.copilot };
  if (host.includes('perplexity.ai'))    return { id: 'perplexity',  ...PLATFORMS.perplexity };
  return null;
}

// Read the currently selected model name from DOM
function readModelName(platform) {
  if (!platform || !platform.selectors.model.length) return 'default';
  for (const sel of platform.selectors.model) {
    try {
      const el = document.querySelector(sel);
      if (el) {
        const text = (el.innerText || el.getAttribute('aria-label') || '').toLowerCase();
        for (const modelKey of Object.keys(platform.multipliers)) {
          if (text.includes(modelKey)) return modelKey;
        }
      }
    } catch(e) {}
  }
  return 'default';
}

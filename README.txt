GreenAI — AI Carbon Tracker
Chrome Extension v1.0.0
===========================

HOW TO INSTALL LOCALLY
-----------------------
1. Open Chrome and go to:  chrome://extensions
2. Toggle ON "Developer mode" (top-right corner)
3. Click "Load unpacked"
4. Select this folder:  greenai-extension/
5. The GreenAI leaf icon will appear in your toolbar

HOW TO USE
----------
- Open any supported AI platform: ChatGPT, Claude, Gemini, Copilot, Perplexity
- As you type a prompt, a small 🌱 badge appears above the input box
  showing the live CO₂ estimate for that query — click it for details
- When you pause typing, the estimate is refined by Gemini Nano (see below);
  a ✨ next to the query type means the semantic (AI) estimate is in use
- Send a prompt as normal
- After the answer finishes, the logged value is REMEASURED from the actual
  response length (the real energy driver). In the popup's Live view the note
  changes from "~ estimate" to "✓ measured" once this happens.

SEMANTIC ESTIMATE (Gemini Nano)
-------------------------------
- The estimate's biggest driver is how large a RESPONSE your prompt will
  produce. A keyword/length heuristic guesses this instantly; when available,
  Chrome's built-in on-device model (Gemini Nano, via the Prompt API) reads
  the prompt's actual meaning to estimate expected response size + task type.
- 100% on-device: the prompt text is classified locally and never stored or
  sent anywhere. It runs in the extension's background service worker.
- Requires a Chrome build/device where the Prompt API + Gemini Nano are
  available (desktop Chrome, capable hardware, one-time model download managed
  by Chrome). If unavailable, the extension silently uses the local heuristic.
- Check availability: open the service worker console from chrome://extensions
  → GreenAI → "service worker", and look for the "[GreenAI] Gemini Nano
  availability:" log.
- Click the GreenAI leaf icon in the toolbar to see your carbon footprint
- The popup has 3 views (dot navigation):
    • Live  — most recent query, CO₂ estimate, one tip
    • Today — breakdown by platform for today
    • Week  — 7-day trend chart

SUPPORTED PLATFORMS
-------------------
  ChatGPT     chatgpt.com
  Claude      claude.ai
  Gemini      gemini.google.com
  Copilot     copilot.microsoft.com
  Perplexity  perplexity.ai

PRIVACY
-------
- No data ever leaves your device
- Raw prompt text is NEVER stored — only metadata:
    {platform, queryType, model, CO₂ estimate, word count}
- All data stored in chrome.storage.local (your browser only)
- Use "Clear data" in popup footer to wipe everything

FILE STRUCTURE
--------------
greenai-extension/
├── manifest.json          Extension declaration
├── src/
│   ├── content.js         Entry point injected into AI pages
│   ├── platform.js        Platform detection + selectors
│   ├── detector.js        5-strategy prompt text reader
│   ├── classifier.js      Query type classifier (keyword heuristic)
│   ├── co2.js             CO₂ estimator
│   ├── semantics.js       Gemini Nano client (semantic estimate)
│   ├── background.js      Service worker running Gemini Nano
│   ├── analyzer.js        Prompt rule engine
│   ├── storage.js         Storage wrapper
│   ├── submit.js          Submit detection
│   └── badge.js           Live CO₂ badge shown while typing
├── popup/
│   ├── popup.html         Popup shell
│   ├── popup.css          Dark theme styles
│   └── popup.js           Popup data + rendering
└── icons/                 16, 32, 48, 128px PNGs

IF SOMETHING BREAKS
-------------------
AI platforms update frequently. If query detection stops working:
1. Open DevTools (F12) on the AI platform page
2. Check the Console for [GreenAI] log messages
3. If none appear, the selectors need updating
4. Edit src/platform.js → update the selectors arrays
5. Go to chrome://extensions → click the refresh icon on GreenAI

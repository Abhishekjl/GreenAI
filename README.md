# 🌱 GreenAI — AI Carbon Tracker

A Chrome extension that estimates and tracks the carbon footprint of your AI
usage across **ChatGPT, Claude, Gemini, Copilot, and Perplexity** — live, as you
type, and entirely on your device.

It shows you the estimated CO₂e of a prompt *before you send it*, refines that
estimate by reading the prompt's meaning with Chrome's built-in on-device model
(Gemini Nano), and then corrects it against the *actual* response after the
answer arrives. No account, no servers, no data leaves your machine.

> **Directional, not exact.** Published per-query CO₂ estimates span 0.03 g to
> several grams, and no provider publishes verified numbers. GreenAI is built
> for **relative** awareness — image vs text, Opus vs Haiku, a short question
> vs a 3,000-word essay — not for precise accounting.

---

## Features

- **Live in-page badge** — a small 🌱 pill above the prompt box that updates on
  every keystroke with the estimated CO₂ of what you're about to send.
- **Semantic understanding (Gemini Nano)** — when available, Chrome's on-device
  model reads the prompt's *meaning* to judge the task type and expected work,
  instead of relying on keyword guesses.
- **Measured, not just predicted** — after the response finishes streaming, the
  logged value is recomputed from the real response length (the dominant driver
  of inference energy).
- **Dashboard popup** — three tabs: **Live** (last query), **Today** (breakdown
  by platform), and **Week** (7-day trend).
- **100% local & private** — raw prompt text is never stored; only metadata.

---

## Installation (load unpacked)

1. Download / clone this repository.
2. Open **`chrome://extensions`**.
3. Enable **Developer mode** (top-right).
4. Click **Load unpacked** and select the `greenai-extension/` folder.
5. Pin the extension (puzzle-piece icon → pin GreenAI).

Open any supported platform, start typing, and the badge appears. Click the
toolbar icon for the dashboard.

---

## How it works

### The estimate evolves in three stages

Each prompt is estimated with increasing accuracy:

| Stage | When | What drives it |
|-------|------|----------------|
| **1. Instant heuristic** | every keystroke | keyword classifier + prompt length — fast, always available |
| **2. Semantic refine** | ~0.7 s after you pause | Gemini Nano reads the prompt's meaning (task + size + complexity) |
| **3. Measured** | after the answer streams in | recomputed from the actual response length |

The badge shows where the current number came from (`asking Nano…`,
`read by Gemini Nano ✨`, or `Nano unavailable`), and the popup's Live view
flips from **"~ estimate"** to **"✓ measured"** once stage 3 lands.

### The calculation

```
CO₂ (grams) = base(platform) × energyFactor × modelFactor × sizeFactor × variance
```

- **base(platform)** — energy-derived per-platform base rate, computed as
  *Wh per median query × 0.48 gCO₂e/Wh* (world-average grid intensity):

  | Platform | Base | Basis |
  |----------|------|-------|
  | ChatGPT / Copilot | 0.16 g | ~0.34 Wh (OpenAI per-query figure) |
  | Claude | 0.14 g | ~0.30 Wh (estimated, comparable class) |
  | Gemini | 0.11 g | 0.24 Wh (Google's *measured* figure, 2025) |
  | Perplexity | 0.18 g | retrieval + synthesis |

- **energyFactor** — how much more energy the task needs vs a plain text chat.
  - *With Nano:* the model returns a **free-form modality** (text, code, image,
    video, audio, 3D, …) and a grounded `energyVsText` value — so modalities we
    never hardcoded still get a sensible estimate by analogy.
  - *Fallback:* a small keyword→coefficient table (text 1×, code 2.5×,
    search 3.5×, reasoning 4×, image 18×, audio 30×, video 120×).

- **modelFactor** — the selected chat model, read from the page's model switcher
  (e.g. GPT-4o 1×, GPT-4o-mini 0.2×, o1 3.5×; Claude Haiku 0.12×, Opus 3.2×;
  Gemini Flash 0.3×, Ultra 2.8×). Falls back to 1× when the model isn't shown.

- **sizeFactor** — expected/actual response size. Media generations (image /
  audio / video) don't scale with text length — their cost is in the energy
  factor.

- **variance** — a small ±15% jitter on logged predictions (disabled for the
  live badge and for measured values, which are not guesses).

### Why Gemini Nano?

Keyword matching can never enumerate every kind of request (video, then audio,
then a song, then 3D…), and it can't tell *"write me a song"* (lyrics = cheap
text) from *"generate a song"* (music = expensive). Gemini Nano understands the
prompt's intent, generalizes to modalities we didn't list, and runs **fully
on-device** — so the prompt text is classified locally and never sent anywhere.
When Nano isn't available, the extension degrades gracefully to the keyword
heuristic.

---

## Architecture

```
greenai-extension/
├── manifest.json          Manifest V3 declaration
├── src/
│   ├── content.js         Entry point injected into AI pages
│   ├── platform.js        Platform detection + CSS selectors + base rates
│   ├── detector.js        5-strategy prompt-text reader (resilient to redesigns)
│   ├── classifier.js      Keyword query-type classifier (fallback / first-paint)
│   ├── co2.js             CO₂ estimator (predicted + measured)
│   ├── semantics.js       Gemini Nano client (content side)
│   ├── background.js      Service worker running Gemini Nano (Prompt API)
│   ├── analyzer.js        Prompt tip/rule engine
│   ├── storage.js         chrome.storage wrapper (metadata only)
│   ├── submit.js          Submit detection + response measurement
│   └── badge.js           Live in-page CO₂ badge
├── popup/
│   ├── popup.html         Dashboard shell (Live / Today / Week)
│   ├── popup.css          Dark theme
│   └── popup.js           Dashboard rendering
└── icons/                 16 / 32 / 48 / 128px
```

**Data flow:** `detector.js` reads the prompt → `classifier.js` gives an instant
type → `badge.js` renders via `co2.js` → on pause, `semantics.js` asks
`background.js` (Nano) and the badge refines → on send, `submit.js` logs the
entry via `storage.js`, then measures the response and patches the entry with
the measured value.

---

## Privacy

- **No data ever leaves your device.** No servers, no analytics, no network
  requests to third parties.
- **Raw prompt text is never stored.** Only metadata is saved:
  `{ platform, queryType, model, co2, words, ts }`.
- Gemini Nano classification runs **locally** in the extension's service worker;
  the prompt text is used transiently and discarded.
- All history lives in `chrome.storage.local`. Use **Clear data** in the popup
  footer to wipe everything.

---

## Requirements & compatibility

- **Chrome / Chromium** desktop (Manifest V3).
- **Gemini Nano (optional but recommended)** — requires a recent desktop Chrome,
  a capable GPU, and ~22 GB free disk. Enable via `chrome://flags`
  ("Prompt API for Gemini Nano" + "Optimization Guide On Device Model"), then
  let the model download. Without it, the extension still works using the
  keyword heuristic.
- **Check status:** `chrome://extensions` → GreenAI → **service worker** console
  → look for `[GreenAI] Gemini Nano availability:`.

---

## Maintenance

AI platforms change their markup often. If detection stops working:

1. Open DevTools on the AI page and check the console for `[GreenAI]` logs.
2. If none appear, the selectors need updating — edit the relevant array in
   [`src/platform.js`](src/platform.js).
3. Go to `chrome://extensions` and click the refresh icon on GreenAI.

`platform.js` is the single file to touch for selector fixes; `co2.js` holds the
rates and coefficients; `analyzer.js` holds the tip rules.

---

## Roadmap / ideas

- "g saved" tracking when you switch to a lighter model or skip a media gen.
- Reconciling how often the pre-send prediction matched the measured value.
- Per-platform response-selector coverage for reliable measurement everywhere.

---

## License

MIT — add a `LICENSE` file if you intend to publish.

// badge.js — live CO₂ preview badge shown while typing a prompt
// Floats above the input box, updates (debounced) as you type.
// Collapsed: pill with estimate. Click to expand details.
// Rendered inside a shadow root so page CSS can't break it.

let badgeHost      = null;
let badgeShadow    = null;
let badgeRaf       = null;
let badgeSyncTimer = null;
let badgeExpanded  = false;
let badgeStarted   = false;

// Gemini Nano semantic result for the current prompt (from semantics.js).
let semanticState  = null; // { key, task, mult, energyMult, mediaOutput }
let semanticTimer  = null;

function initLiveBadge() {
  // init() re-runs on SPA navigation — only wire up once
  if (badgeStarted) return;
  badgeStarted = true;

  const platform = detectPlatform();
  if (!platform) return;

  createBadge();

  // Update as the user types — capture phase so we hear events
  // inside the page's own handlers. The estimate is deterministic (no
  // variance in the badge), so we update on EVERY keystroke for an instant
  // response, coalescing to one repaint per frame via requestAnimationFrame.
  document.addEventListener('input',       scheduleBadgeUpdate, true);
  document.addEventListener('keyup',       scheduleBadgeUpdate, true);
  document.addEventListener('compositionend', scheduleBadgeUpdate, true); // IME input
  window.addEventListener('resize', positionBadge);
  window.addEventListener('scroll', positionBadge, true);

  // Slow sync loop: catches programmatic clears (after send) and
  // SPA re-renders that move the input without firing events.
  badgeSyncTimer = setInterval(updateBadge, 1500);
}

function scheduleBadgeUpdate() {
  if (badgeRaf) return; // already a repaint queued for this frame
  badgeRaf = requestAnimationFrame(() => {
    badgeRaf = null;
    updateBadge();
  });
}

function createBadge() {
  if (badgeHost && document.contains(badgeHost)) return;

  badgeHost = document.createElement('div');
  badgeHost.id = 'greenai-badge-host';
  badgeHost.style.cssText =
    'position:fixed;z-index:2147483646;display:none;top:0;right:0;';

  badgeShadow = badgeHost.attachShadow({ mode: 'open' });
  badgeShadow.innerHTML = `
    <style>
      .pill {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 4px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        cursor: pointer;
        user-select: none;
      }
      .row {
        display: flex;
        align-items: center;
        gap: 6px;
        background: rgba(22, 28, 24, 0.92);
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 999px;
        padding: 4px 10px;
        font-size: 12px;
        line-height: 1;
        color: #e8f0ea;
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
        white-space: nowrap;
      }
      .dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        flex: none;
      }
      .co2 { font-weight: 600; }
      .type { color: #9fb3a6; }
      .detail {
        display: none;
        background: rgba(22, 28, 24, 0.92);
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 10px;
        padding: 6px 10px;
        font-size: 11px;
        line-height: 1.5;
        color: #c9d6cd;
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
        white-space: nowrap;
        text-align: right;
      }
      .detail b { color: #e8f0ea; }
      .expanded .detail { display: block; }
    </style>
    <div class="pill">
      <div class="row">
        <span>🌱</span>
        <span class="dot"></span>
        <span class="co2"></span>
        <span class="type"></span>
      </div>
      <div class="detail"></div>
    </div>
  `;

  badgeShadow.querySelector('.pill').addEventListener('click', () => {
    badgeExpanded = !badgeExpanded;
    badgeShadow.querySelector('.pill').classList.toggle('expanded', badgeExpanded);
  });

  document.documentElement.appendChild(badgeHost);
}

function updateBadge() {
  const platform = detectPlatform();
  if (!platform || !badgeHost) return;

  // Re-attach if an SPA re-render removed us
  if (!document.contains(badgeHost)) {
    document.documentElement.appendChild(badgeHost);
  }

  const text = readPromptText();
  if (!text || countWords(text) === 0) {
    badgeHost.style.display = 'none';
    return;
  }

  const model         = readModelName(platform);
  const heuristicType = classifyQuery(text);

  // If Gemini Nano has read THIS exact prompt, use its modality label, energy
  // factor and size factor; otherwise fall back to the keyword/length heuristic.
  let queryType = heuristicType;
  let opts      = { withVariance: false, chars: text.length };
  let aiBacked  = false;
  if (semanticState && semanticState.key === text.trim()) {
    queryType = semanticState.task || heuristicType;
    opts = {
      withVariance: false,
      chars:        text.length,
      semanticMult: semanticState.mult,
      typeMult:     semanticState.energyMult,
      mediaOutput:  semanticState.mediaOutput
    };
    aiBacked = true;
  }

  const grams    = estimateCO2(platform, queryType, model, opts);
  const severity = co2Severity(grams);
  const equiv    = co2ToEquivalent(grams);

  // Where did this estimate come from? Make Nano's status explicit so a
  // fallback number is never mistaken for the semantic one.
  const nano = (typeof isNanoAvailable === 'function') ? isNanoAvailable() : false;
  let source;
  if (aiBacked)            source = 'read by Gemini Nano ✨';
  else if (nano === false) source = 'quick estimate · Nano unavailable';
  else                     source = 'quick estimate · asking Nano…';

  badgeShadow.querySelector('.dot').style.background = severity.color;
  badgeShadow.querySelector('.co2').textContent = formatGrams(grams);
  badgeShadow.querySelector('.type').textContent = '· ' + queryType + (aiBacked ? ' ✨' : '');
  badgeShadow.querySelector('.detail').innerHTML =
    `<b>${severity.label}</b> impact · ≈ ${equiv.value} ${equiv.unit}<br>` +
    `${platform.name} · ${model} · ${source}`;

  badgeHost.style.display = 'block';
  positionBadge();

  // Ask Nano to refine this estimate once typing pauses.
  scheduleSemanticRefine(text);
}

// Debounced: when the user pauses, ask Gemini Nano to read the prompt's
// meaning, then re-render with the semantic estimate. No-op (falls back) when
// Nano is unavailable. Runs at most once per distinct prompt.
function scheduleSemanticRefine(text) {
  const key = (text || '').trim();
  if (!key) return;
  if (semanticState && semanticState.key === key) return; // already have it

  clearTimeout(semanticTimer);
  semanticTimer = setTimeout(() => {
    classifyWithNano(key).then((res) => {
      if (!res) return;                 // unavailable / error → keep heuristic
      semanticState = {
        key,
        task:        res.task,
        mult:        res.mult,
        energyMult:  res.energyMult,
        mediaOutput: res.mediaOutput
      };
      updateBadge();                    // applies only if still the current text
    });
  }, 700);
}

function formatGrams(grams) {
  if (grams < 0.001) return (grams * 1000000).toFixed(0) + ' µg CO₂';
  if (grams < 1)     return (grams * 1000).toFixed(1) + ' mg CO₂';
  return grams.toFixed(2) + ' g CO₂';
}

// Anchor the badge to the top-right corner of the prompt input.
// Falls back to bottom-right of the viewport if no input is found.
function positionBadge() {
  if (!badgeHost || badgeHost.style.display === 'none') return;

  const input = findInputElement();
  if (input) {
    const rect = input.getBoundingClientRect();
    badgeHost.style.top   = Math.max(8, rect.top - 34) + 'px';
    badgeHost.style.right = Math.max(8, window.innerWidth - rect.right) + 'px';
  } else {
    badgeHost.style.top   = '';
    badgeHost.style.right = '24px';
    badgeHost.style.bottom = '90px';
  }
}

function findInputElement() {
  const platform = detectPlatform();
  if (!platform) return null;

  for (const sel of platform.selectors.textarea) {
    try {
      const el = document.querySelector(sel);
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 100) return el;
      }
    } catch (e) {}
  }
  return null;
}

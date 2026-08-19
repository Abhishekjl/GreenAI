// popup.js — reads chrome.storage.local and renders all 3 pages

const PLATFORM_COLORS = {
  chatgpt:    '#2a78d6',
  claude:     '#c96b3a',
  gemini:     '#eb6834',
  copilot:    '#7c9dff',
  perplexity: '#888888'
};

const TYPE_MULTIPLIERS = { text: 1, code: 2.5, search: 3.5, reasoning: 4, image: 18, audio: 30, video: 120 };
const MEDIA_TYPES = ['image', 'audio', 'video'];

// ── INIT ──────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  setupNav();
  renderPage0();
  renderPage1();
  renderPage2();
  setupClearButton();
  detectCurrentPlatform();
});

// ── NAVIGATION ────────────────────────────────────────────────────────
function setupNav() {
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const page = parseInt(tab.dataset.page);
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById('page-' + page).classList.add('active');
    });
  });
}

// ── PLATFORM PILL (header) ────────────────────────────────────────────
function detectCurrentPlatform() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (!tabs[0]) return;
    const url = tabs[0].url || '';
    const pill = document.getElementById('platform-pill');
    if (url.includes('chatgpt.com') || url.includes('chat.openai.com')) {
      pill.textContent = 'ChatGPT'; pill.style.background = 'rgba(42,120,214,0.2)'; pill.style.color = '#7cb9ff';
    } else if (url.includes('claude.ai')) {
      pill.textContent = 'Claude';  pill.style.background = 'rgba(201,107,58,0.2)'; pill.style.color = '#e8a87c';
    } else if (url.includes('gemini.google.com')) {
      pill.textContent = 'Gemini';  pill.style.background = 'rgba(235,104,52,0.2)'; pill.style.color = '#f09b70';
    } else if (url.includes('copilot.microsoft.com')) {
      pill.textContent = 'Copilot'; pill.style.background = 'rgba(124,157,255,0.2)'; pill.style.color = '#9bb3ff';
    } else if (url.includes('perplexity.ai')) {
      pill.textContent = 'Perplexity'; pill.style.background = 'rgba(136,136,136,0.2)'; pill.style.color = '#aaa';
    } else {
      pill.textContent = 'No AI site'; pill.style.color = '#555';
    }
  });
}

// ── PAGE 0: LIVE ──────────────────────────────────────────────────────
function renderPage0() {
  chrome.storage.local.get(['greenai_last', 'greenai_log'], (result) => {
    const last = result.greenai_last || null;
    const log  = result.greenai_log  || [];

    // Today's aggregate
    const todayStart = new Date(); todayStart.setHours(0,0,0,0);
    const todayLog = log.filter(e => e.ts >= todayStart.getTime());
    const todayCO2 = todayLog.reduce((s, e) => s + e.co2, 0);
    const todayCount = todayLog.length;

    document.getElementById('session-co2').textContent     = todayCO2.toFixed(2);
    document.getElementById('session-queries').textContent = todayCount;
    document.getElementById('session-saved').textContent   = '0.00'; // future feature

    if (!last) {
      document.getElementById('no-data-msg').style.display  = 'block';
      document.getElementById('co2-display').style.display  = 'none';
      document.getElementById('tip-card').style.display     = 'none';
      return;
    }

    document.getElementById('no-data-msg').style.display = 'none';

    // Query metadata
    document.getElementById('query-type-badge').textContent = last.queryType || 'text';
    document.getElementById('query-model').textContent      = last.model     || '—';
    document.getElementById('query-words').textContent      = (last.words || 0) + ' words';

    // CO₂ display — format as mg below 1 g, else g
    const co2 = last.co2 || 0;
    const fmt = formatCO2(co2);
    document.getElementById('co2-value').textContent = fmt.value;
    document.getElementById('co2-unit').textContent  = fmt.unit;
    document.getElementById('co2-display').style.display = 'block';

    // Severity
    const severity = getSeverity(co2);
    const badge = document.getElementById('severity-badge');
    badge.textContent = severity.label;
    badge.style.background = severity.bg;
    badge.style.color = severity.color;

    // Meter knob — sqrt scale (0 → 3 g) so small everyday queries still
    // move visibly across the spectrum instead of clumping at the left.
    const pos = Math.min(100, Math.max(4, Math.sqrt(co2 / 3) * 100));
    document.getElementById('meter-knob').style.left = pos + '%';

    // Equivalent
    const equiv = co2ToEquivText(co2);
    document.getElementById('co2-equiv').textContent = equiv;

    // Measured (actual response) vs pre-send estimate
    const note = document.getElementById('co2-estimate-note');
    if (last.measured) {
      note.textContent = '✓ measured';
      note.title = `Based on the actual response (~${last.responseWords || '?'} words). Still a directional figure.`;
    } else {
      note.textContent = '~ estimate';
      note.title = 'Predicted before the response — published per-query estimates vary widely; best for relative comparisons.';
    }

    // Tip based on query type
    const tip = getTipForEntry(last);
    if (tip) {
      document.getElementById('tip-text').textContent   = tip.text;
      document.getElementById('tip-saving').textContent = tip.saving;
      document.getElementById('tip-card').style.display = 'flex';
    } else {
      document.getElementById('tip-card').style.display = 'none';
    }
  });
}

// ── PAGE 1: TODAY ──────────────────────────────────────────────────────
function renderPage1() {
  chrome.storage.local.get('greenai_log', (result) => {
    const log = result.greenai_log || [];
    const todayStart = new Date(); todayStart.setHours(0,0,0,0);
    const todayLog = log.filter(e => e.ts >= todayStart.getTime());

    const container = document.getElementById('platform-breakdown');

    if (!todayLog.length) {
      container.innerHTML = '<div class="no-data">No queries tracked today yet.</div>';
      document.getElementById('today-stats').style.display = 'none';
      document.getElementById('today-tip').style.display = 'none';
      return;
    }

    // Aggregate by platform
    const byPlatform = {};
    const byType = {};
    todayLog.forEach(e => {
      if (!byPlatform[e.platform]) byPlatform[e.platform] = { name: e.platformName, co2: 0, queries: 0 };
      byPlatform[e.platform].co2     += e.co2;
      byPlatform[e.platform].queries += 1;
      byType[e.queryType] = (byType[e.queryType] || 0) + 1;
    });

    const sorted = Object.entries(byPlatform).sort((a,b) => b[1].co2 - a[1].co2);
    const maxCO2 = sorted[0][1].co2;
    const totalCO2 = todayLog.reduce((s,e) => s + e.co2, 0);

    container.innerHTML = sorted.map(([pid, data]) => `
      <div class="platform-row">
        <div class="platform-dot" style="background:${PLATFORM_COLORS[pid] || '#888'}"></div>
        <div class="platform-name">${data.name}</div>
        <div class="platform-bar-track">
          <div class="platform-bar-fill" style="width:${Math.round((data.co2/maxCO2)*100)}%;background:${PLATFORM_COLORS[pid] || '#888'}"></div>
        </div>
        <div class="platform-co2">${formatCO2Short(data.co2)}</div>
        <div class="platform-queries">${data.queries}q</div>
      </div>
    `).join('');

    // Top type
    const topType = Object.entries(byType).sort((a,b) => b[1]-a[1])[0]?.[0] || '—';

    document.getElementById('today-total').textContent   = totalCO2.toFixed(2);
    document.getElementById('today-queries').textContent = todayLog.length;
    document.getElementById('today-top-type').textContent = topType;
    document.getElementById('today-stats').style.display = 'block';

    // Show a relevant tip — media generations (image/audio/video) dominate
    const mediaLog = todayLog.filter(e => e.mediaOutput || MEDIA_TYPES.includes(e.queryType));
    if (mediaLog.length) {
      const mediaCO2 = mediaLog.reduce((s,e) => s+e.co2, 0);
      document.getElementById('today-tip-text').textContent =
        `Media generations (image/audio/video) account for ${((mediaCO2/totalCO2)*100).toFixed(0)}% of your footprint today — each costs many times more than a text query.`;
      document.getElementById('today-tip').style.display = 'block';
    } else if (sorted.length > 1) {
      document.getElementById('today-tip-text').textContent =
        `${sorted[0][1].name} is your highest-emitting platform today. Try switching simple queries to ${sorted[sorted.length-1][1].name}.`;
      document.getElementById('today-tip').style.display = 'block';
    } else {
      document.getElementById('today-tip').style.display = 'none';
    }
  });
}

// ── PAGE 2: WEEKLY ─────────────────────────────────────────────────────
function renderPage2() {
  chrome.storage.local.get('greenai_log', (result) => {
    const log = result.greenai_log || [];
    const now = Date.now();
    const days = [];

    // Build 7-day buckets
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now - i * 86400000);
      d.setHours(0,0,0,0);
      const nextD = new Date(d.getTime() + 86400000);
      const entries = log.filter(e => e.ts >= d.getTime() && e.ts < nextD.getTime());
      days.push({
        label: ['Su','Mo','Tu','We','Th','Fr','Sa'][d.getDay()],
        co2: entries.reduce((s,e) => s + e.co2, 0),
        queries: entries.length,
        isToday: i === 0
      });
    }

    const maxCO2 = Math.max(...days.map(d => d.co2), 0.001);
    const thisWeek = days.slice(0).reduce((s,d) => s + d.co2, 0);
    const lastWeekLog = log.filter(e => e.ts >= (now - 14*86400000) && e.ts < (now - 7*86400000));
    const lastWeek = lastWeekLog.reduce((s,e) => s + e.co2, 0);

    const container = document.getElementById('weekly-bars');
    if (!log.length) {
      container.innerHTML = '<div class="no-data">No data yet. Start using AI platforms to see your weekly trend.</div>';
    } else {
      container.innerHTML = `
        <div class="weekly-chart">
          ${days.map(d => `
            <div class="weekly-bar-wrap">
              <div class="weekly-total-label">${d.co2 > 0 ? d.co2.toFixed(2) : ''}</div>
              <div class="weekly-bar${d.isToday ? ' today' : ''}" style="height:${Math.max(3, Math.round((d.co2/maxCO2)*56))}px;opacity:${d.co2 > 0 ? 1 : 0.25}"></div>
              <div class="weekly-day-label"${d.isToday ? ' style="color:var(--accent)"' : ''}>${d.label}</div>
            </div>
          `).join('')}
        </div>
      `;
    }

    document.getElementById('week-total').textContent   = thisWeek.toFixed(2);
    document.getElementById('week-queries').textContent = days.reduce((s,d) => s + d.queries, 0);

    const deltaEl = document.getElementById('week-delta');
    if (lastWeek > 0) {
      const pct = ((thisWeek - lastWeek) / lastWeek * 100).toFixed(0);
      deltaEl.textContent = (pct > 0 ? '+' : '') + pct + '%';
      deltaEl.style.color = pct > 0 ? '#e34948' : '#1baf7a';
    } else {
      deltaEl.textContent = '—';
      deltaEl.style.color = '#555';
    }

    // Platform breakdown for the week
    const byPlatform = {};
    log.filter(e => e.ts >= (now - 7*86400000)).forEach(e => {
      if (!byPlatform[e.platform]) byPlatform[e.platform] = { name: e.platformName, co2: 0, queries: 0 };
      byPlatform[e.platform].co2     += e.co2;
      byPlatform[e.platform].queries += 1;
    });

    const sorted = Object.entries(byPlatform).sort((a,b) => b[1].co2 - a[1].co2);
    const maxWCO2 = sorted[0]?.[1]?.co2 || 0.001;
    const weekBreakdown = document.getElementById('weekly-platform-breakdown');
    weekBreakdown.innerHTML = sorted.map(([pid, data]) => `
      <div class="platform-row">
        <div class="platform-dot" style="background:${PLATFORM_COLORS[pid] || '#888'}"></div>
        <div class="platform-name">${data.name}</div>
        <div class="platform-bar-track">
          <div class="platform-bar-fill" style="width:${Math.round((data.co2/maxWCO2)*100)}%;background:${PLATFORM_COLORS[pid] || '#888'}"></div>
        </div>
        <div class="platform-co2">${formatCO2Short(data.co2)}</div>
        <div class="platform-queries">${data.queries}q</div>
      </div>
    `).join('');
  });
}

// ── HELPERS ────────────────────────────────────────────────────────────
// Severity thresholds must match src/co2.js co2Severity().
function getSeverity(grams) {
  if (grams < 0.15) return { label: 'Very low', color: '#22c07a', bg: 'rgba(34,192,122,0.15)' };
  if (grams < 0.4)  return { label: 'Low',      color: '#22c07a', bg: 'rgba(34,192,122,0.15)' };
  if (grams < 1.0)  return { label: 'Medium',   color: '#f2b134', bg: 'rgba(242,177,52,0.15)' };
  if (grams < 3.0)  return { label: 'High',     color: '#f2762e', bg: 'rgba(242,118,46,0.15)' };
  return              { label: 'Very high', color: '#ef4747', bg: 'rgba(239,71,71,0.15)'  };
}

// Full hero figure: { value, unit }. mg below 1 g, g above.
function formatCO2(grams) {
  if (grams < 1) return { value: (grams * 1000).toFixed(1), unit: 'mg CO₂e' };
  return { value: grams.toFixed(2), unit: 'g CO₂e' };
}

// Compact inline figure for breakdown rows, e.g. "160 mg" / "2.9 g".
function formatCO2Short(grams) {
  if (grams < 1) return `${(grams * 1000).toFixed(0)} mg`;
  return `${grams.toFixed(2)} g`;
}

function co2ToEquivText(grams) {
  const meters = grams / 0.21; // 0.21 g CO₂ per metre (≈ 210 g/km petrol car)
  if (meters < 1)    return `≈ ${(meters * 100).toFixed(1)} cm driven`;
  if (meters < 1000) return `≈ ${meters.toFixed(1)} m driven`;
  return `≈ ${(meters / 1000).toFixed(2)} km driven`;
}

function getTipForEntry(entry) {
  if (!entry) return null;
  if (entry.queryType === 'video') {
    return { text: 'Video generation is by far the most energy-intensive AI task — often 100×+ a text query. Use it sparingly, and keep clips short.', saving: 'Saves a lot per skipped clip' };
  }
  if (entry.queryType === 'audio') {
    return { text: 'Audio/music generation uses roughly 30× the energy of a text query. Reuse clips where you can.', saving: 'Saves ~4–5 g per switch' };
  }
  if (entry.queryType === 'image') {
    return { text: 'Image generation uses ~18× more energy than text. Could a text description work instead?', saving: 'Saves ~2.7 g per switch' };
  }
  if (entry.queryType === 'code' && entry.platform === 'chatgpt') {
    return { text: 'Code tasks on GPT-4o are efficient, but Claude Haiku handles many simple code tasks at ~8× lower cost.', saving: 'Saves ~0.3 g per query' };
  }
  if (entry.words < 8) {
    return { text: 'Short prompts often need follow-up messages. One clear, complete prompt saves 2–3 extra queries.', saving: 'Saves ~0.3–0.5 g per session' };
  }
  if (entry.platform === 'chatgpt' && entry.model !== 'gpt-4o-mini') {
    return { text: 'GPT-4o mini handles simple questions at ~5× lower cost. Try it for quick lookups.', saving: 'Saves ~0.13 g per query' };
  }
  return { text: 'Well optimised query. Keep it up.', saving: '' };
}

// ── CLEAR DATA ─────────────────────────────────────────────────────────
function setupClearButton() {
  document.getElementById('clear-btn').addEventListener('click', () => {
    if (confirm('Clear all GreenAI tracking data?')) {
      chrome.storage.local.remove(['greenai_log', 'greenai_last'], () => {
        renderPage0();
        renderPage1();
        renderPage2();
      });
    }
  });
}

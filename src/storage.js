// storage.js — all reads/writes to chrome.storage.local
// Privacy rule: NEVER store raw prompt text, only metadata

const STORAGE_KEY = 'greenai_log';
const MAX_ENTRIES = 500;        // prune oldest when exceeded
const MAX_AGE_DAYS = 30;        // auto-delete entries older than 30 days

// Save a query entry — metadata only, no text
function saveQuery(entry) {
  // entry shape: { ts, platform, platformName, queryType, model, co2, words }
  chrome.storage.local.get(STORAGE_KEY, (result) => {
    let log = result[STORAGE_KEY] || [];

    // Add new entry
    log.push({
      ts:           entry.ts || Date.now(),
      platform:     entry.platform,
      platformName: entry.platformName,
      queryType:    entry.queryType,
      model:        entry.model,
      co2:          entry.co2,
      words:        entry.words,
      energyMult:   entry.energyMult,   // Nano energy factor (for measured recompute)
      mediaOutput:  entry.mediaOutput
    });

    // Prune old entries
    const cutoff = Date.now() - (MAX_AGE_DAYS * 24 * 60 * 60 * 1000);
    log = log.filter(e => e.ts > cutoff);

    // Cap total size
    if (log.length > MAX_ENTRIES) {
      log = log.slice(log.length - MAX_ENTRIES);
    }

    chrome.storage.local.set({ [STORAGE_KEY]: log });
  });
}

// Read all log entries (async — calls callback with array)
function getLog(callback) {
  chrome.storage.local.get(STORAGE_KEY, (result) => {
    callback(result[STORAGE_KEY] || []);
  });
}

// Get entries for today only
function getTodayLog(callback) {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  getLog(log => {
    callback(log.filter(e => e.ts >= startOfDay.getTime()));
  });
}

// Get entries for the past N days
function getLogForDays(days, callback) {
  const cutoff = Date.now() - (days * 24 * 60 * 60 * 1000);
  getLog(log => {
    callback(log.filter(e => e.ts >= cutoff));
  });
}

// Save the most recent query separately for instant popup display
function saveLastQuery(entry) {
  chrome.storage.local.set({ greenai_last: entry });
}

// Get the most recent query
function getLastQuery(callback) {
  chrome.storage.local.get('greenai_last', (result) => {
    callback(result.greenai_last || null);
  });
}

// Patch a stored entry (identified by its ts) in both the log and the saved
// "last query". Used to overwrite the pre-send estimate with the measured
// value once the response has finished streaming.
function updateQueryByTs(ts, patch, callback) {
  chrome.storage.local.get([STORAGE_KEY, 'greenai_last'], (result) => {
    const set = {};

    let log = result[STORAGE_KEY] || [];
    let changed = false;
    log = log.map((e) => {
      if (e.ts === ts) { changed = true; return Object.assign({}, e, patch); }
      return e;
    });
    if (changed) set[STORAGE_KEY] = log;

    const last = result.greenai_last;
    if (last && last.ts === ts) set.greenai_last = Object.assign({}, last, patch);

    if (Object.keys(set).length) {
      chrome.storage.local.set(set, callback);
    } else if (callback) {
      callback();
    }
  });
}

// Clear all data (for settings reset)
function clearAll(callback) {
  chrome.storage.local.remove([STORAGE_KEY, 'greenai_last'], () => {
    if (callback) callback();
  });
}

// Aggregate log entries by platform
function aggregateByPlatform(log) {
  const result = {};
  for (const entry of log) {
    if (!result[entry.platform]) {
      result[entry.platform] = { name: entry.platformName, co2: 0, queries: 0 };
    }
    result[entry.platform].co2     += entry.co2;
    result[entry.platform].queries += 1;
  }
  return result;
}

// Aggregate log entries by day (returns array of {date, co2, queries})
function aggregateByDay(log, days = 7) {
  const buckets = {};
  const now = new Date();

  for (let i = 0; i < days; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    d.setHours(0, 0, 0, 0);
    const key = d.toISOString().split('T')[0];
    buckets[key] = { date: key, co2: 0, queries: 0 };
  }

  for (const entry of log) {
    const key = new Date(entry.ts).toISOString().split('T')[0];
    if (buckets[key]) {
      buckets[key].co2     += entry.co2;
      buckets[key].queries += 1;
    }
  }

  return Object.values(buckets).reverse(); // oldest → newest
}

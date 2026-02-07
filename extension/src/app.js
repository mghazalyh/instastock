import { fetchSparkQuotes } from "./api/yahooSparkClient.js";

const WATCHLIST_URL = new URL("../data/watchlist.json", import.meta.url);
const WATCHLIST_STORAGE_KEY = "overnightWatchlist";
const DEFAULT_AUTO_REFRESH_MS = 10_000;
const MIN_AUTO_REFRESH_SECONDS = 5;
const MAX_AUTO_REFRESH_SECONDS = 300;
const SAMPLE_TIMESTAMP = new Date("2026-02-06T21:00:00Z");
const SAMPLE_ROWS = [
  {
    symbol: "GME",
    name: "GameStop Corp",
    currency: "USD",
    lastPrice: 24.98,
    change: 0.29,
    changePercent: 1.17,
    afterHoursLabel: "Post",
    afterHoursPrice: 24.99,
    afterHoursChange: 0.01,
    afterHoursChangePercent: 0.03,
    is24h: false,
  },
  {
    symbol: "SIVR",
    name: "abrdn Physical Silver Shares ETF",
    currency: "USD",
    lastPrice: 73.67,
    change: 3.67,
    changePercent: 5.24,
    afterHoursLabel: "Post",
    afterHoursPrice: 73.53,
    afterHoursChange: -0.14,
    afterHoursChangePercent: -0.19,
    is24h: false,
  },
  {
    symbol: "BITO",
    name: "ProShares Bitcoin Strategy ETF",
    currency: "USD",
    lastPrice: 9.69,
    change: 0.67,
    changePercent: 7.44,
    afterHoursLabel: null,
    is24h: false,
  },
  {
    symbol: "BTC",
    name: "Bitcoin (BTC)",
    currency: "USD",
    lastPrice: 70580,
    change: 6785,
    changePercent: 10.64,
    afterHoursLabel: null,
    is24h: true,
  },
  {
    symbol: "PAXG",
    name: "PAX Gold",
    currency: "USD",
    lastPrice: 4931.90,
    change: -7.58,
    changePercent: -0.15,
    afterHoursLabel: null,
    is24h: true,
  },
  {
    symbol: "XAUUSD",
    name: "Gold / USD Spot",
    currency: "USD",
    lastPrice: 4959.94,
    change: 0,
    changePercent: 0,
    afterHoursLabel: null,
    is24h: false,
  },
];

export async function initWatchlistApp({ root, environment = "extension" } = {}) {
  if (!root) {
    throw new Error("A root element is required");
  }

  const storage = createStorageAdapter(environment);

  const state = {
    root,
    environment,
    storage,
    watchlist: [],
    rows: SAMPLE_ROWS,
    lastUpdated: SAMPLE_TIMESTAMP,
    loading: false,
    error: null,
    usingSample: true,
    autoRefreshMs: DEFAULT_AUTO_REFRESH_MS,
    autoRefreshHandle: null,
    intervalError: null,
    editor: createBlankEditor(),
    editorError: null,
    showSettings: false,
    weekendMode: isWeekendClosed(),
  };

  state.rows = orderRowsByPriority([...state.rows], state.weekendMode);

  render(state);

  try {
    state.watchlist = await loadWatchlist(storage);
  } catch (error) {
    state.error = error;
    render(state);
    return;
  }

  await refreshData(state);
  attachEventHandlers(state);
  startAutoRefresh(state);
}

async function refreshData(state, { background = false } = {}) {
  if (!state.watchlist.length) {
    state.error = new Error("Watchlist is empty. Update extension/data/watchlist.json to add symbols.");
    render(state);
    return;
  }

  if (state.loading && !background) {
    return;
  }

  if (!background) {
    state.loading = true;
    render(state);
  }

  try {
    const quotes = await fetchSparkQuotes(state.watchlist, { environment: state.environment });
    const builtRows = state.watchlist.map((entry) => buildRow(entry, quotes.get(entry.symbol)));
    const weekendMode = isWeekendClosed();
    state.weekendMode = weekendMode;
    state.rows = orderRowsByPriority(builtRows, weekendMode);
    state.lastUpdated = new Date();
    state.error = null;
    state.usingSample = false;
  } catch (error) {
    state.error = error;
    if (!state.rows?.length) {
      const weekendMode = isWeekendClosed();
      state.weekendMode = weekendMode;
      state.rows = orderRowsByPriority(SAMPLE_ROWS, weekendMode);
      state.lastUpdated = SAMPLE_TIMESTAMP;
      state.usingSample = true;
    }
  } finally {
    if (!background) {
      state.loading = false;
    }
    render(state);
  }
}

function attachEventHandlers(state) {
  state.root.addEventListener("click", (event) => {
    const target = event.target;
    if (target.matches("[data-action=refresh]")) {
      refreshData(state);
      return;
    }
    if (target.matches("[data-action=toggle-settings]")) {
      state.showSettings = !state.showSettings;
      render(state);
      return;
    }
    if (target.matches("[data-action=edit-symbol]")) {
      const index = Number(target.dataset.index);
      const entry = state.watchlist[index];
      if (entry) {
        state.editor = {
          mode: "edit",
          index,
          symbol: entry.symbol,
          displayName: entry.displayName || "",
          apiSymbol: entry.apiSymbol || "",
          is24h: Boolean(entry.is24h),
        };
        render(state);
      }
      return;
    }
    if (target.matches("[data-action=delete-symbol]")) {
      const index = Number(target.dataset.index);
      if (!Number.isNaN(index)) {
        const next = state.watchlist.filter((_, i) => i !== index);
        persistWatchlist(state, next);
      }
      return;
    }
    if (target.matches("[data-action=cancel-edit]")) {
      resetEditor(state);
      render(state);
    }
  });

  state.root.addEventListener("change", (event) => {
    const target = event.target;
    if (target.matches("[data-setting=interval]")) {
      updateAutoRefreshInterval(state, target.value);
    }
  });

  state.root.addEventListener("submit", (event) => {
    if (event.target.matches("[data-form=watchlist-editor]")) {
      event.preventDefault();
      handleEditorSubmit(state, new FormData(event.target));
    }
  });
}

function startAutoRefresh(state) {
  stopAutoRefresh(state);
  const intervalMs = Math.max(
    MIN_AUTO_REFRESH_SECONDS * 1000,
    state.autoRefreshMs || DEFAULT_AUTO_REFRESH_MS
  );
  state.autoRefreshHandle = setInterval(() => {
    if (!state.watchlist.length) {
      return;
    }
    refreshData(state, { background: true });
  }, intervalMs);
}

function stopAutoRefresh(state) {
  if (state.autoRefreshHandle) {
    clearInterval(state.autoRefreshHandle);
    state.autoRefreshHandle = null;
  }
}

function updateAutoRefreshInterval(state, secondsInput) {
  const seconds = Number(secondsInput);
  if (!Number.isFinite(seconds)) {
    state.intervalError = "Enter a valid number of seconds.";
    render(state);
    return;
  }
  const clampedSeconds = Math.min(
    MAX_AUTO_REFRESH_SECONDS,
    Math.max(MIN_AUTO_REFRESH_SECONDS, seconds)
  );
  state.autoRefreshMs = clampedSeconds * 1000;
  state.intervalError = null;
  startAutoRefresh(state);
  render(state);
}

async function persistWatchlist(state, nextList) {
  const normalized = normalizeWatchlistEntries(nextList);
  state.watchlist = normalized;
  if (!normalized.length) {
    state.rows = [];
  }
  try {
    await state.storage?.set(normalized);
    state.error = null;
  } catch (error) {
    console.error("Failed to persist watchlist", error);
    state.error = new Error("Unable to save watchlist changes.");
  }
  resetEditor(state);
  render(state);
  refreshData(state);
}

function handleEditorSubmit(state, formData) {
  const symbol = (formData.get("symbol") || "").trim().toUpperCase();
  const displayName = (formData.get("displayName") || "").trim();
  const apiSymbol = (formData.get("apiSymbol") || "").trim().toUpperCase();
  const is24h = formData.get("is24h") === "on";

  if (!symbol) {
    state.editorError = "Symbol is required.";
    render(state);
    return;
  }

  const duplicateIndex = state.watchlist.findIndex(
    (item, idx) => item.symbol.toUpperCase() === symbol && idx !== state.editor.index
  );
  if (duplicateIndex !== -1) {
    state.editorError = "Symbol already exists.";
    render(state);
    return;
  }

  const entry = {
    symbol,
    displayName,
    ...(apiSymbol ? { apiSymbol } : {}),
    is24h,
  };

  let nextList;
  if (state.editor.mode === "edit" && state.editor.index != null) {
    nextList = state.watchlist.map((item, idx) => (idx === state.editor.index ? entry : item));
  } else {
    nextList = [...state.watchlist, entry];
  }

  state.editorError = null;
  persistWatchlist(state, nextList);
}

function buildRow(entry, normalized) {
  if (!normalized) {
    return {
      symbol: entry.symbol,
      name: entry.displayName || entry.symbol,
      currency: "USD",
    };
  }

  const afterHoursLabel = normalized.afterHoursPrice != null ? "Post" : normalized.preMarketPrice != null ? "Pre" : null;

  return {
    symbol: entry.symbol,
    name: entry.displayName || normalized.displayName || normalized.longName || entry.symbol,
    currency: normalized.currency || "USD",
    lastPrice: normalized.regularMarketPrice,
    change: normalized.change,
    changePercent: normalized.changePercent,
    afterHoursLabel,
    afterHoursPrice: normalized.afterHoursPrice ?? normalized.preMarketPrice ?? null,
    afterHoursChange:
      normalized.afterHoursPrice != null
        ? normalized.afterHoursChange
        : normalized.preMarketChange,
    afterHoursChangePercent:
      normalized.afterHoursPrice != null
        ? normalized.afterHoursChangePercent
        : normalized.preMarketChangePercent,
    is24h: Boolean(entry.is24h),
  };
}

function render(state) {
  const { root } = state;
  root.innerHTML = `
    <header>
      <div>
        <h1>Overnight Watchlist</h1>
        <p class="badge">Yahoo Finance spark API</p>
      </div>
      <div class="actions">
        <button data-action="refresh" ${state.loading ? "disabled" : ""}>
          ${state.loading ? "Refreshing…" : "Refresh"}
        </button>
        <button type="button" data-action="toggle-settings">
          ${state.showSettings ? "Hide manager" : "Manage watchlist"}
        </button>
      </div>
    </header>
    ${renderStatus(state)}
    ${renderSettings(state)}
    ${renderTable(state)}
  `;
}

function renderStatus(state) {
  const timestamp = state.lastUpdated
    ? formatTimestamp(state.lastUpdated)
    : "--";
  const statusText = state.error
    ? `<span class="error">${state.error.message}</span>`
    : state.usingSample
      ? "Showing sample snapshot. Fetch live data with Refresh."
      : "Live data pulled on demand.";
  const seconds = getIntervalSeconds(state);
  const autoRefreshText = `Auto refresh: every ${seconds}s`;
  const weekendText = state.weekendMode ? "<div>Weekend mode: prioritizing 24/7 markets.</div>" : "";

  return `
    <section class="status-bar">
      <div><strong>Last update:</strong> ${timestamp}</div>
      <div>${statusText}</div>
      <div>${autoRefreshText}</div>
      ${weekendText}
    </section>
  `;
}

function renderSettings(state) {
  if (!state.showSettings) {
    return "";
  }
  const seconds = getIntervalSeconds(state);
  const editor = state.editor || createBlankEditor();
  const watchlistItems = state.watchlist.length
    ? state.watchlist
        .map(
          (item, index) => `
            <li>
              <div>
                <strong>${item.symbol}</strong>
                <span>${item.displayName || ""}</span>
                ${item.apiSymbol ? `<span class="muted">(${item.apiSymbol})</span>` : ""}
                ${item.is24h ? `<span class="tag">24/7</span>` : ""}
              </div>
              <div class="row-actions">
                <button type="button" data-action="edit-symbol" data-index="${index}">Edit</button>
                <button type="button" data-action="delete-symbol" data-index="${index}">Delete</button>
              </div>
            </li>
          `
        )
        .join("")
    : `<li class="muted">No symbols configured yet.</li>`;

  return `
    <section class="settings-panel" data-open="true">
      <h2>Live Refresh & Watchlist</h2>
      <label class="stack">
        Auto refresh (seconds)
        <input type="number"
               min="${MIN_AUTO_REFRESH_SECONDS}"
               max="${MAX_AUTO_REFRESH_SECONDS}"
               step="1"
               value="${seconds}"
               data-setting="interval" />
      </label>
      <small>Allowed range: ${MIN_AUTO_REFRESH_SECONDS}-${MAX_AUTO_REFRESH_SECONDS} seconds. Changes apply immediately.</small>
      ${state.intervalError ? `<div class="error">${state.intervalError}</div>` : ""}
      <div class="watchlist-editor">
        <h3>Current symbols</h3>
        <ul>${watchlistItems}</ul>
        <form data-form="watchlist-editor">
          <h3>${editor.mode === "edit" ? "Edit symbol" : "Add symbol"}</h3>
          <label class="stack">
            Symbol
            <input name="symbol" value="${editor.symbol || ""}" required />
          </label>
          <label class="stack">
            Display name
            <input name="displayName" value="${editor.displayName || ""}" />
          </label>
      <label class="stack">
        API symbol (optional)
        <input name="apiSymbol" value="${editor.apiSymbol || ""}" />
      </label>
      <label class="checkbox">
        <input type="checkbox" name="is24h" ${editor.is24h ? "checked" : ""} />
        <span>Trades 24/7 (crypto, forex, metals tokens)</span>
      </label>
          ${state.editorError ? `<div class="error">${state.editorError}</div>` : ""}
          <div class="row-actions">
            <button type="submit">${editor.mode === "edit" ? "Save" : "Add"}</button>
            ${editor.mode === "edit" ? '<button type="button" data-action="cancel-edit">Cancel</button>' : ""}
          </div>
        </form>
      </div>
    </section>
  `;
}

function renderTable(state) {
  if (!state.rows?.length) {
    return `<div class="empty-state">No rows to display.</div>`;
  }

  const rowsMarkup = state.rows
    .map((row, index) => renderRow(row, index, state.weekendMode))
    .join("");

  return `
    <div class="table-wrapper">
      <table>
        <thead>
          <tr>
            <th>No.</th>
            <th>Symbol</th>
            <th>Name</th>
            <th>Last Price</th>
            <th>After Hours</th>
            <th>Change</th>
            <th>% Change</th>
          </tr>
        </thead>
        <tbody>
          ${rowsMarkup}
        </tbody>
      </table>
    </div>
  `;
}

function renderRow(row, index, weekendMode) {
  return `
    <tr>
      <td>${index + 1}</td>
      <td class="symbol">
        <span>${row.symbol}</span>
        ${row.is24h ? `<span class="tag">24/7</span>` : ""}
        ${weekendMode && !row.is24h ? `<span class="tag muted">Closed</span>` : ""}
      </td>
      <td>${row.name || "--"}</td>
      <td>${formatPrice(row.lastPrice, row.currency)}</td>
      <td>${renderExtendedCell(row)}</td>
      <td class="${valueClass(row.change)}">${formatSigned(row.change)}</td>
      <td class="${valueClass(row.changePercent)}">${formatPercent(row.changePercent)}</td>
    </tr>
  `;
}

function renderExtendedCell(row) {
  if (row.afterHoursPrice == null) {
    return "--";
  }
  return `
    <div class="extended-cell">
      <span class="${valueClass(row.afterHoursChangePercent)}">${formatPercent(row.afterHoursChangePercent)}</span>
      <span class="muted">(${formatPrice(row.afterHoursPrice, row.currency)})</span>
      ${row.afterHoursLabel ? `<span class="tag">${row.afterHoursLabel}</span>` : ""}
    </div>
  `;
}

function formatPrice(value, currency = "USD") {
  if (value == null) {
    return "--";
  }
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: Math.abs(value) >= 1000 ? 0 : 2,
    }).format(value);
  } catch (error) {
    return formatSigned(value);
  }
}

function formatSigned(value, fractionDigits = 2) {
  if (value == null) {
    return "--";
  }
  const formatter = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${formatter.format(value)}`;
}

function formatPercent(value) {
  if (value == null) {
    return "--";
  }
  return `${formatSigned(value, 2)}%`;
}

function formatTimestamp(date) {
  return date.toLocaleString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
    day: "numeric",
  });
}

function valueClass(value) {
  if (value == null) {
    return "";
  }
  if (value > 0) {
    return "value-positive";
  }
  if (value < 0) {
    return "value-negative";
  }
  return "";
}

function getIntervalSeconds(state) {
  const ms = state?.autoRefreshMs ?? DEFAULT_AUTO_REFRESH_MS;
  return Math.round(ms / 1000);
}

function createBlankEditor() {
  return {
    mode: "add",
    index: null,
    symbol: "",
    displayName: "",
    apiSymbol: "",
    is24h: false,
  };
}

function resetEditor(state) {
  state.editor = createBlankEditor();
  state.editorError = null;
}

function determineIs24h(entry) {
  if (typeof entry?.is24h === "boolean") {
    return entry.is24h;
  }
  const symbol = (entry?.symbol || "").toUpperCase();
  const apiSymbol = (entry?.apiSymbol || "").toUpperCase();
  if (symbol.startsWith("BTC") || apiSymbol.startsWith("BTC")) {
    return true;
  }
  if (apiSymbol.includes("-USD")) {
    return true;
  }
  if (apiSymbol.endsWith("=X")) {
    return true;
  }
  return false;
}

function normalizeWatchlistEntry(entry) {
  if (!entry) {
    return null;
  }
  const symbol = (entry.symbol || "").trim().toUpperCase();
  if (!symbol) {
    return null;
  }
  const displayName = (entry.displayName || "").trim();
  const apiSymbol = (entry.apiSymbol || "").trim();
  return {
    symbol,
    displayName,
    apiSymbol,
    is24h: determineIs24h(entry),
  };
}

function normalizeWatchlistEntries(list) {
  return (list || [])
    .map(normalizeWatchlistEntry)
    .filter(Boolean);
}

async function loadWatchlist(storage) {
  const response = await fetch(WATCHLIST_URL);
  if (!response.ok) {
    throw new Error("Unable to load watchlist.json");
  }
  const defaults = normalizeWatchlistEntries(await response.json());
  if (!storage) {
    return defaults;
  }
  try {
    const stored = await storage.get();
    const normalizedStored = normalizeWatchlistEntries(stored);
    if (normalizedStored.length) {
      return normalizedStored;
    }
  } catch (error) {
    console.warn("Failed to load stored watchlist", error);
  }
  return defaults;
}

function orderRowsByPriority(rows, weekendMode) {
  const clone = [...rows];
  if (!weekendMode) {
    return clone;
  }
  return clone.sort((a, b) => Number(b.is24h) - Number(a.is24h));
}

const EASTERN_WEEKDAYS = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function getEasternTimeInfo(now = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const weekday = parts.find((p) => p.type === "weekday")?.value;
  const hour = Number(parts.find((p) => p.type === "hour")?.value || "0");
  const dayIndex = EASTERN_WEEKDAYS[weekday] ?? now.getUTCDay();
  return { dayIndex, hour };
}

function isWeekendClosed(now = new Date()) {
  const { dayIndex, hour } = getEasternTimeInfo(now);

  if (dayIndex === 6) {
    return true; // Saturday
  }
  if (dayIndex === 0 && hour < 18) {
    return true; // Sunday before 6 PM ET
  }
  if (dayIndex === 5 && hour >= 20) {
    return true; // Friday after 8 PM ET
  }
  return false;
}

function createStorageAdapter(environment) {
  if (environment === "extension" && typeof chrome !== "undefined" && chrome?.storage?.local) {
    return {
      async get() {
        return new Promise((resolve, reject) => {
          chrome.storage.local.get([WATCHLIST_STORAGE_KEY], (result) => {
            if (chrome.runtime.lastError) {
              reject(chrome.runtime.lastError);
            } else {
              resolve(result[WATCHLIST_STORAGE_KEY]);
            }
          });
        });
      },
      async set(value) {
        return new Promise((resolve, reject) => {
          chrome.storage.local.set({ [WATCHLIST_STORAGE_KEY]: value }, () => {
            if (chrome.runtime.lastError) {
              reject(chrome.runtime.lastError);
            } else {
              resolve();
            }
          });
        });
      },
    };
  }

  const LOCAL_KEY = `codex:${WATCHLIST_STORAGE_KEY}`;
  return {
    async get() {
      try {
        const raw = localStorage.getItem(LOCAL_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (error) {
        console.warn("localStorage get failed", error);
        return null;
      }
    },
    async set(value) {
      try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(value));
      } catch (error) {
        console.warn("localStorage set failed", error);
      }
    },
  };
}

import { fetchSparkQuotes } from "./api/yahooSparkClient.js";

const WATCHLIST_URL = new URL("../data/watchlist.json", import.meta.url);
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
  },
  {
    symbol: "BITO",
    name: "ProShares Bitcoin Strategy ETF",
    currency: "USD",
    lastPrice: 9.69,
    change: 0.67,
    changePercent: 7.44,
    afterHoursLabel: null,
  },
  {
    symbol: "BTC",
    name: "Bitcoin (BTC)",
    currency: "USD",
    lastPrice: 70580,
    change: 6785,
    changePercent: 10.64,
    afterHoursLabel: null,
  },
  {
    symbol: "PAXG",
    name: "PAX Gold",
    currency: "USD",
    lastPrice: 4931.90,
    change: -7.58,
    changePercent: -0.15,
    afterHoursLabel: null,
  },
  {
    symbol: "XAUUSD",
    name: "Gold / USD Spot",
    currency: "USD",
    lastPrice: 1959.94,
    change: 0,
    changePercent: 0,
    afterHoursLabel: null,
  },
];

export async function initWatchlistApp({ root, environment = "extension" } = {}) {
  if (!root) {
    throw new Error("A root element is required");
  }

  const state = {
    root,
    environment,
    watchlist: [],
    rows: SAMPLE_ROWS,
    lastUpdated: SAMPLE_TIMESTAMP,
    loading: false,
    error: null,
    usingSample: true,
    autoRefreshMs: DEFAULT_AUTO_REFRESH_MS,
    autoRefreshHandle: null,
    intervalError: null,
  };

  render(state);

  try {
    state.watchlist = await loadWatchlist();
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
    state.rows = state.watchlist.map((entry) => buildRow(entry, quotes.get(entry.symbol)));
    state.lastUpdated = new Date();
    state.error = null;
    state.usingSample = false;
  } catch (error) {
    state.error = error;
    if (!state.rows?.length) {
      state.rows = SAMPLE_ROWS;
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
    }
  });

  state.root.addEventListener("change", (event) => {
    const target = event.target;
    if (target.matches("[data-setting=interval]")) {
      updateAutoRefreshInterval(state, target.value);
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

  return `
    <section class="status-bar">
      <div><strong>Last update:</strong> ${timestamp}</div>
      <div>${statusText}</div>
      <div>${autoRefreshText}</div>
    </section>
  `;
}

function renderSettings(state) {
  const seconds = getIntervalSeconds(state);
  return `
    <section class="settings-panel" data-open="true">
      <label>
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
    </section>
  `;
}

function renderTable(state) {
  if (!state.rows?.length) {
    return `<div class="empty-state">No rows to display.</div>`;
  }

  const rowsMarkup = state.rows
    .map((row, index) => renderRow(row, index))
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

function renderRow(row, index) {
  return `
    <tr>
      <td>${index + 1}</td>
      <td class="symbol">
        <span>${row.symbol}</span>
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

async function loadWatchlist() {
  const response = await fetch(WATCHLIST_URL);
  if (!response.ok) {
    throw new Error("Unable to load watchlist.json");
  }
  return response.json();
}

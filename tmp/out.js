(() => {
  // extension/src/api/yahooSparkClient.js
  var YAHOO_BASE_URL = "https://query1.finance.yahoo.com/v7/finance/spark";
  var RANGE = "1d";
  var INTERVAL = "1m";
  var MAX_SYMBOLS_PER_BATCH = 4;
  async function fetchSparkQuotes(watchlist, { environment = "extension" } = {}) {
    if (!Array.isArray(watchlist) || watchlist.length === 0) {
      return /* @__PURE__ */ new Map();
    }
    const uniqueSymbols = Array.from(
      new Set(
        watchlist.map((item) => (item.apiSymbol || item.symbol || "").trim()).filter(Boolean)
      )
    );
    const payloadBySymbol = /* @__PURE__ */ new Map();
    for (const batch of chunk(uniqueSymbols, MAX_SYMBOLS_PER_BATCH)) {
      const baseUrl = resolveBaseUrl(environment);
      const origin = getOrigin(environment);
      const url = origin ? new URL(baseUrl, origin) : new URL(baseUrl);
      url.searchParams.set("symbols", batch.join(","));
      url.searchParams.set("range", RANGE);
      url.searchParams.set("interval", INTERVAL);
      url.searchParams.set("includePrePost", "true");
      url.searchParams.set("corsDomain", "finance.yahoo.com");
      const response = await fetchWithTimeout(url.toString());
      if (!response.ok) {
        throw new Error(`Yahoo Finance request failed (${response.status})`);
      }
      const payload = await response.json();
      if (payload?.spark?.error) {
        throw new Error(payload.spark.error.description || "Yahoo Finance returned an error");
      }
      (payload?.spark?.result || []).forEach((item) => {
        const normalized = normalizeSparkItem(item);
        if (normalized) {
          payloadBySymbol.set(item.symbol, normalized);
        }
      });
    }
    const result = /* @__PURE__ */ new Map();
    watchlist.forEach((entry) => {
      const apiSymbol = (entry.apiSymbol || entry.symbol || "").trim();
      const normalized = payloadBySymbol.get(apiSymbol);
      if (normalized) {
        result.set(entry.symbol, {
          ...normalized,
          displaySymbol: entry.symbol,
          displayName: entry.displayName || normalized.shortName || apiSymbol
        });
      }
    });
    return result;
  }
  async function fetchWithTimeout(url, timeoutMs = 8e3) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { signal: controller.signal, headers: { "User-Agent": navigator.userAgent || "Mozilla/5.0" } });
    } finally {
      clearTimeout(timeout);
    }
  }
  function normalizeSparkItem(item) {
    const response = item?.response?.[0];
    const meta = response?.meta;
    if (!meta) {
      return null;
    }
    const regularPrice = sanitizeNumber(meta.regularMarketPrice);
    const previousClose = sanitizeNumber(meta.previousClose ?? meta.chartPreviousClose);
    const change = regularPrice != null && previousClose != null ? regularPrice - previousClose : null;
    const changePercent = change != null && previousClose ? change / previousClose * 100 : null;
    const pointSeries = buildPointSeries(response);
    const prePoint = extractPhasePoint(pointSeries, meta.currentTradingPeriod?.pre, "pre");
    const postPoint = extractPhasePoint(pointSeries, meta.currentTradingPeriod?.post, "post");
    const afterHoursPrice = postPoint?.close ?? null;
    const afterHoursChange = afterHoursPrice != null && regularPrice != null ? afterHoursPrice - regularPrice : null;
    const afterHoursChangePercent = afterHoursChange != null && regularPrice ? afterHoursChange / regularPrice * 100 : null;
    const preMarketPrice = prePoint?.close ?? null;
    const preMarketChange = preMarketPrice != null && previousClose != null ? preMarketPrice - previousClose : null;
    const preMarketChangePercent = preMarketChange != null && previousClose ? preMarketChange / previousClose * 100 : null;
    return {
      apiSymbol: item.symbol,
      currency: meta.currency,
      exchangeName: meta.fullExchangeName || meta.exchangeName,
      shortName: meta.shortName,
      longName: meta.longName,
      regularMarketPrice: regularPrice,
      previousClose,
      regularMarketTime: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1e3) : null,
      change,
      changePercent,
      afterHoursPrice,
      afterHoursChange,
      afterHoursChangePercent,
      afterHoursTime: postPoint?.ts ? new Date(postPoint.ts * 1e3) : null,
      preMarketPrice,
      preMarketChange,
      preMarketChangePercent,
      preMarketTime: prePoint?.ts ? new Date(prePoint.ts * 1e3) : null
    };
  }
  function buildPointSeries(response) {
    const timestamps = response?.timestamp || [];
    const closes = response?.indicators?.quote?.[0]?.close || [];
    const series = [];
    for (let i = 0; i < timestamps.length; i += 1) {
      const ts = timestamps[i];
      const close = sanitizeNumber(closes[i]);
      if (typeof ts === "number" && close != null) {
        series.push({ ts, close });
      }
    }
    return series;
  }
  function extractPhasePoint(points, phase, type) {
    if (!phase || typeof phase.start !== "number" || typeof phase.end !== "number") {
      return null;
    }
    if (phase.start === phase.end) {
      return null;
    }
    const inPhase = points.filter((point) => {
      if (type === "pre") {
        return point.ts >= phase.start && point.ts <= phase.end;
      }
      return point.ts >= phase.start && point.ts <= phase.end;
    });
    if (!inPhase.length) {
      return null;
    }
    return inPhase[inPhase.length - 1];
  }
  function chunk(list, size) {
    const chunks = [];
    for (let i = 0; i < list.length; i += size) {
      chunks.push(list.slice(i, i + size));
    }
    return chunks;
  }
  function sanitizeNumber(value) {
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
    if (typeof value === "string") {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  }
  function resolveBaseUrl(environment) {
    if (environment === "preview") {
      return "/v7/finance/spark";
    }
    return YAHOO_BASE_URL;
  }
  function getOrigin(environment) {
    if (environment === "preview" && typeof window !== "undefined") {
      return window.location.origin;
    }
    return void 0;
  }

  // extension/src/api/yahooSearchClient.js
  var SEARCH_URL = "https://query2.finance.yahoo.com/v1/finance/search";
  async function searchTickers(query, { environment = "extension" } = {}) {
    const trimmed = query.trim();
    if (!trimmed) {
      return [];
    }
    const url = buildUrl(environment);
    url.searchParams.set("q", trimmed);
    url.searchParams.set("quotesCount", "8");
    url.searchParams.set("newsCount", "0");
    const response = await fetchWithTimeout2(url.toString());
    if (!response.ok) {
      throw new Error(`Search request failed (${response.status})`);
    }
    const payload = await response.json();
    return (payload?.quotes || []).map(normalizeQuote).filter(Boolean);
  }
  function buildUrl(environment) {
    if (environment === "preview" && typeof window !== "undefined") {
      return new URL("/v1/finance/search", window.location.origin);
    }
    return new URL(SEARCH_URL);
  }
  function normalizeQuote(quote) {
    if (!quote?.symbol) {
      return null;
    }
    const displayName = quote.shortname || quote.longname || quote.symbol;
    const apiSymbol = quote.symbol;
    const typeLabel = quote.quoteType || quote.typeDisp || quote.exchDisp || "";
    return {
      symbol: quote.symbol.toUpperCase(),
      displayName,
      apiSymbol,
      exchange: quote.exchDisp || quote.exchange,
      typeLabel,
      is24h: inferIs24h(quote)
    };
  }
  function inferIs24h(quote) {
    const quoteType = quote?.quoteType?.toUpperCase() || "";
    const exchange = (quote?.exchDisp || quote?.exchange || "").toUpperCase();
    const symbol = (quote?.symbol || "").toUpperCase();
    if (quoteType.includes("CRYPTO")) {
      return true;
    }
    if (exchange.includes("CRYPTO") || exchange.includes("CCC")) {
      return true;
    }
    if (symbol.endsWith("=X") || symbol.includes("-USD")) {
      return true;
    }
    return false;
  }
  async function fetchWithTimeout2(url, timeoutMs = 8e3) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { signal: controller.signal, headers: { "User-Agent": navigator.userAgent || "Mozilla/5.0" } });
    } finally {
      clearTimeout(timeout);
    }
  }

  // extension/src/app.js
  var import_meta = {};
  var WATCHLIST_URL = new URL("../data/watchlist.json", import_meta.url);
  var WATCHLIST_STORAGE_KEY = "overnightWatchlist";
  var DEFAULT_AUTO_REFRESH_MS = 1e4;
  var MIN_AUTO_REFRESH_SECONDS = 5;
  var MAX_AUTO_REFRESH_SECONDS = 300;
  var AUTO_REFRESH_STORAGE_KEY = "overnightRefreshMs";
  var SAMPLE_TIMESTAMP = /* @__PURE__ */ new Date("2026-02-06T21:00:00Z");
  var SAMPLE_ROWS = [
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
      is24h: false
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
      is24h: false
    },
    {
      symbol: "BITO",
      name: "ProShares Bitcoin Strategy ETF",
      currency: "USD",
      lastPrice: 9.69,
      change: 0.67,
      changePercent: 7.44,
      afterHoursLabel: null,
      is24h: false
    },
    {
      symbol: "BTC",
      name: "Bitcoin (BTC)",
      currency: "USD",
      lastPrice: 70580,
      change: 6785,
      changePercent: 10.64,
      afterHoursLabel: null,
      is24h: true
    },
    {
      symbol: "PAXG",
      name: "PAX Gold",
      currency: "USD",
      lastPrice: 4931.9,
      change: -7.58,
      changePercent: -0.15,
      afterHoursLabel: null,
      is24h: true
    },
    {
      symbol: "XAUUSD",
      name: "Gold / USD Spot",
      currency: "USD",
      lastPrice: 4959.94,
      change: 0,
      changePercent: 0,
      afterHoursLabel: null,
      is24h: false
    }
  ];
  async function initWatchlistApp({ root, environment = "extension" } = {}) {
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
      suggestions: [],
      suggestionsLoading: false,
      suggestionsError: null,
      lookupQuery: ""
    };
    state.rows = orderRowsByPriority([...state.rows], state.weekendMode);
    render(state);
    try {
      state.watchlist = await loadWatchlist(storage);
      state.autoRefreshMs = await loadInterval(storage);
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
      state.lastUpdated = /* @__PURE__ */ new Date();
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
        if (!state.showSettings) {
          state.suggestions = [];
          state.suggestionsError = null;
          state.suggestionsLoading = false;
        }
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
            is24h: Boolean(entry.is24h)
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
        return;
      }
      if (target.matches("[data-action=apply-suggestion]")) {
        const index = Number(target.dataset.index);
        applySuggestion(state, index);
        return;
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
        return;
      }
      if (event.target.matches("[data-form=symbol-lookup]")) {
        event.preventDefault();
        const formData = new FormData(event.target);
        const query = (formData.get("query") || "").toString();
        handleSymbolLookup(state, query);
      }
    });
  }
  function startAutoRefresh(state) {
    stopAutoRefresh(state);
    const intervalMs = Math.max(
      MIN_AUTO_REFRESH_SECONDS * 1e3,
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
    const newMs = clampedSeconds * 1e3;
    state.autoRefreshMs = newMs;
    state.intervalError = null;
    startAutoRefresh(state);
    saveInterval(state.storage, newMs);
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
      ...apiSymbol ? { apiSymbol } : {},
      is24h
    };
    let nextList;
    if (state.editor.mode === "edit" && state.editor.index != null) {
      nextList = state.watchlist.map((item, idx) => idx === state.editor.index ? entry : item);
    } else {
      nextList = [...state.watchlist, entry];
    }
    state.editorError = null;
    persistWatchlist(state, nextList);
  }
  async function handleSymbolLookup(state, query) {
    const trimmed = query.trim();
    state.lookupQuery = trimmed;
    if (!trimmed) {
      state.suggestions = [];
      state.suggestionsError = "Enter a ticker or name.";
      render(state);
      return;
    }
    state.suggestionsLoading = true;
    state.suggestionsError = null;
    render(state);
    try {
      const results = await searchTickers(trimmed, { environment: state.environment });
      state.suggestions = results;
      state.suggestionsError = results.length ? null : "No matches found.";
    } catch (error) {
      state.suggestionsError = error.message || "Lookup failed.";
      state.suggestions = [];
    } finally {
      state.suggestionsLoading = false;
      render(state);
    }
  }
  async function saveInterval(storage, value) {
    if (!storage) return;
    const ms = Math.max(MIN_AUTO_REFRESH_SECONDS * 1e3, Math.min(MAX_AUTO_REFRESH_SECONDS * 1e3, value));
    try {
      await storage.setInterval(ms);
    } catch (error) {
      console.warn("Failed to persist interval", error);
    }
  }
  function applySuggestion(state, index) {
    const suggestion = state.suggestions?.[index];
    if (!suggestion) {
      return;
    }
    state.editor = {
      ...state.editor,
      symbol: suggestion.symbol || "",
      displayName: suggestion.displayName || suggestion.symbol || "",
      apiSymbol: suggestion.apiSymbol || suggestion.symbol || "",
      is24h: suggestion.is24h || false
    };
    state.editorError = null;
    render(state);
  }
  function buildRow(entry, normalized) {
    if (!normalized) {
      return {
        symbol: entry.symbol,
        name: entry.displayName || entry.symbol,
        currency: "USD"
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
      afterHoursChange: normalized.afterHoursPrice != null ? normalized.afterHoursChange : normalized.preMarketChange,
      afterHoursChangePercent: normalized.afterHoursPrice != null ? normalized.afterHoursChangePercent : normalized.preMarketChangePercent,
      is24h: Boolean(entry.is24h)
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
          ${state.loading ? "Refreshing\u2026" : "Refresh"}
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
    const timestamp = state.lastUpdated ? formatTimestamp(state.lastUpdated) : "--";
    const statusText = state.error ? `<span class="error">${state.error.message}</span>` : state.usingSample ? "Showing sample snapshot. Fetch live data with Refresh." : "Live data pulled on demand.";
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
    const watchlistItems = state.watchlist.length ? state.watchlist.map(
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
    ).join("") : `<li class="muted">No symbols configured yet.</li>`;
    return `
    <section class="settings-panel" data-open="true">
      <h2>Live Refresh & Watchlist</h2>
      <form class="lookup-form" data-form="symbol-lookup">
        <label class="stack">
          Find ticker (stocks, crypto, metals, futures)
          <div class="lookup-row">
            <input name="query" value="${state.lookupQuery || ""}" placeholder="e.g. BTC, GME, XAUUSD" />
            <button type="submit" ${state.suggestionsLoading ? "disabled" : ""}>
              ${state.suggestionsLoading ? "Searching\u2026" : "Search"}
            </button>
          </div>
        </label>
        ${state.suggestionsError ? `<div class="error">${state.suggestionsError}</div>` : ""}
      </form>
      ${renderSuggestions(state)}
      <label class="stack">
        Auto refresh (seconds)
        <input type="number"
               min="${MIN_AUTO_REFRESH_SECONDS}"
               max="${MAX_AUTO_REFRESH_SECONDS}"
               step="1"
               value="${seconds}"
               data-setting="interval" />
      </label>
      <small>Saved interval persists between sessions.</small>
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
  function renderSuggestions(state) {
    if (state.suggestionsLoading) {
      return `<div class="loader">Looking up symbols\u2026</div>`;
    }
    if (!state.suggestions?.length) {
      return "";
    }
    const items = state.suggestions.map(
      (item, index) => `
        <li>
          <div>
            <strong>${item.symbol}</strong>
            <span>${item.displayName || ""}</span>
            ${item.typeLabel ? `<span class="muted">${item.typeLabel}</span>` : ""}
            ${item.is24h ? `<span class="tag">24/7</span>` : ""}
          </div>
          <div class="row-actions">
            <button type="button" data-action="apply-suggestion" data-index="${index}">Use</button>
          </div>
        </li>
      `
    ).join("");
    return `
    <div class="watchlist-editor">
      <h3>Suggestions</h3>
      <ul class="suggestions-list">${items}</ul>
    </div>
  `;
  }
  function renderTable(state) {
    if (!state.rows?.length) {
      return `<div class="empty-state">No rows to display.</div>`;
    }
    const rowsMarkup = state.rows.map((row, index) => renderRow(row, index, state.weekendMode)).join("");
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
        maximumFractionDigits: Math.abs(value) >= 1e3 ? 0 : 2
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
      maximumFractionDigits: fractionDigits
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
    return date.toLocaleString(void 0, {
      hour: "2-digit",
      minute: "2-digit",
      month: "short",
      day: "numeric"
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
    return Math.round(ms / 1e3);
  }
  function createBlankEditor() {
    return {
      mode: "add",
      index: null,
      symbol: "",
      displayName: "",
      apiSymbol: "",
      is24h: false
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
      is24h: determineIs24h(entry)
    };
  }
  function normalizeWatchlistEntries(list) {
    return (list || []).map(normalizeWatchlistEntry).filter(Boolean);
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
  async function loadInterval(storage) {
    if (!storage) {
      return DEFAULT_AUTO_REFRESH_MS;
    }
    try {
      const stored = await storage.getInterval();
      if (typeof stored === "number" && Number.isFinite(stored)) {
        return Math.max(MIN_AUTO_REFRESH_SECONDS * 1e3, Math.min(MAX_AUTO_REFRESH_SECONDS * 1e3, stored));
      }
    } catch (error) {
      console.warn("Failed to load refresh interval", error);
    }
    return DEFAULT_AUTO_REFRESH_MS;
  }
  function orderRowsByPriority(rows, weekendMode) {
    const clone = [...rows];
    if (!weekendMode) {
      return clone;
    }
    return clone.sort((a, b) => Number(b.is24h) - Number(a.is24h));
  }
  var EASTERN_WEEKDAYS = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6
  };
  function getEasternTimeInfo(now = /* @__PURE__ */ new Date()) {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      weekday: "short",
      hour: "2-digit",
      hour12: false
    });
    const parts = formatter.formatToParts(now);
    const weekday = parts.find((p) => p.type === "weekday")?.value;
    const hour = Number(parts.find((p) => p.type === "hour")?.value || "0");
    const dayIndex = EASTERN_WEEKDAYS[weekday] ?? now.getUTCDay();
    return { dayIndex, hour };
  }
  function isWeekendClosed(now = /* @__PURE__ */ new Date()) {
    const { dayIndex, hour } = getEasternTimeInfo(now);
    if (dayIndex === 6) {
      return true;
    }
    if (dayIndex === 0 && hour < 18) {
      return true;
    }
    if (dayIndex === 5 && hour >= 20) {
      return true;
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
        async getInterval() {
          return new Promise((resolve, reject) => {
            chrome.storage.local.get([AUTO_REFRESH_STORAGE_KEY], (result) => {
              if (chrome.runtime.lastError) {
                reject(chrome.runtime.lastError);
              } else {
                resolve(result[AUTO_REFRESH_STORAGE_KEY]);
              }
            });
          });
        },
        async setInterval(value) {
          return new Promise((resolve, reject) => {
            chrome.storage.local.set({ [AUTO_REFRESH_STORAGE_KEY]: value }, () => {
              if (chrome.runtime.lastError) {
                reject(chrome.runtime.lastError);
              } else {
                resolve();
              }
            });
          });
        }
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
      async getInterval() {
        const key = `codex:${AUTO_REFRESH_STORAGE_KEY}`;
        try {
          const raw = localStorage.getItem(key);
          return raw ? JSON.parse(raw) : null;
        } catch (error) {
          console.warn("localStorage interval get failed", error);
          return null;
        }
      },
      async setInterval(value) {
        const key = `codex:${AUTO_REFRESH_STORAGE_KEY}`;
        try {
          localStorage.setItem(key, JSON.stringify(value));
        } catch (error) {
          console.warn("localStorage interval set failed", error);
        }
      }
    };
  }
})();

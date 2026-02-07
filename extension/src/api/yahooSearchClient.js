const SEARCH_URL = "https://query2.finance.yahoo.com/v1/finance/search";

export async function searchTickers(query, { environment = "extension" } = {}) {
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }
  const url = buildUrl(environment);
  url.searchParams.set("q", trimmed);
  url.searchParams.set("quotesCount", "8");
  url.searchParams.set("newsCount", "0");

  const response = await fetchWithTimeout(url.toString());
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
    is24h: inferIs24h(quote),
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

async function fetchWithTimeout(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal, headers: { "User-Agent": navigator.userAgent || "Mozilla/5.0" } });
  } finally {
    clearTimeout(timeout);
  }
}

const YAHOO_BASE_URL = "https://query1.finance.yahoo.com/v7/finance/spark";
const RANGE = "1d";
const INTERVAL = "1m";
const MAX_SYMBOLS_PER_BATCH = 4;

export async function fetchSparkQuotes(watchlist, { environment = "extension" } = {}) {
  if (!Array.isArray(watchlist) || watchlist.length === 0) {
    return new Map();
  }

  const uniqueSymbols = Array.from(
    new Set(
      watchlist.map((item) => (item.apiSymbol || item.symbol || "").trim()).filter(Boolean)
    )
  );

  const payloadBySymbol = new Map();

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

  const result = new Map();
  watchlist.forEach((entry) => {
    const apiSymbol = (entry.apiSymbol || entry.symbol || "").trim();
    const normalized = payloadBySymbol.get(apiSymbol);
    if (normalized) {
      result.set(entry.symbol, {
          ...normalized,
          displaySymbol: entry.symbol,
          displayName: entry.displayName || normalized.shortName || apiSymbol,
      });
    }
  });

  return result;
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

function normalizeSparkItem(item) {
  const response = item?.response?.[0];
  const meta = response?.meta;
  if (!meta) {
    return null;
  }

  const regularPrice = sanitizeNumber(meta.regularMarketPrice);
  const previousClose = sanitizeNumber(meta.previousClose ?? meta.chartPreviousClose);
  const change = regularPrice != null && previousClose != null ? regularPrice - previousClose : null;
  const changePercent = change != null && previousClose ? (change / previousClose) * 100 : null;

  const pointSeries = buildPointSeries(response);
  const prePoint = extractPhasePoint(pointSeries, meta.currentTradingPeriod?.pre, "pre");
  const postPoint = extractPhasePoint(pointSeries, meta.currentTradingPeriod?.post, "post");

  const afterHoursPrice = postPoint?.close ?? null;
  const afterHoursChange =
    afterHoursPrice != null && regularPrice != null ? afterHoursPrice - regularPrice : null;
  const afterHoursChangePercent =
    afterHoursChange != null && regularPrice ? (afterHoursChange / regularPrice) * 100 : null;

  const preMarketPrice = prePoint?.close ?? null;
  const preMarketChange =
    preMarketPrice != null && previousClose != null ? preMarketPrice - previousClose : null;
  const preMarketChangePercent =
    preMarketChange != null && previousClose ? (preMarketChange / previousClose) * 100 : null;

  return {
    apiSymbol: item.symbol,
    currency: meta.currency,
    exchangeName: meta.fullExchangeName || meta.exchangeName,
    shortName: meta.shortName,
    longName: meta.longName,
    regularMarketPrice: regularPrice,
    previousClose,
    regularMarketTime: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000) : null,
    change,
    changePercent,
    afterHoursPrice,
    afterHoursChange,
    afterHoursChangePercent,
    afterHoursTime: postPoint?.ts ? new Date(postPoint.ts * 1000) : null,
    preMarketPrice,
    preMarketChange,
    preMarketChangePercent,
    preMarketTime: prePoint?.ts ? new Date(prePoint.ts * 1000) : null,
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
  return undefined;
}

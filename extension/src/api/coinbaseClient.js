const BASE_URL = "https://api.exchange.coinbase.com";

export async function fetchCoinbaseTickers(entries, { environment = "extension" } = {}) {
  const uniqueProducts = Array.from(
    new Set(
      (entries || [])
        .map((entry) => normalizeProductId(entry))
        .filter(Boolean)
    )
  );

  if (!uniqueProducts.length) {
    return new Map();
  }

  const results = await Promise.all(
    uniqueProducts.map(async (productId) => {
      try {
        const url = buildUrl(productId, environment);
        const response = await fetchWithTimeout(url);
        if (!response.ok) {
          throw new Error(`Coinbase request failed (${response.status})`);
        }
        const payload = await response.json();
        return [productId, normalizeTicker(payload)];
      } catch (error) {
        console.warn(`Coinbase ticker failed for ${productId}`, error);
        return [productId, null];
      }
    })
  );

  return new Map(results.filter(([, data]) => data));
}

function normalizeProductId(entry) {
  const symbol = (entry?.apiSymbol || entry?.symbol || "").toUpperCase();
  if (/^[A-Z0-9-]+$/.test(symbol) && symbol.includes("-")) {
    return symbol;
  }
  return null;
}

function buildUrl(productId, environment) {
  if (environment === "preview" && typeof window !== "undefined") {
    return new URL(`/coinbase/products/${productId}/ticker`, window.location.origin);
  }
  return new URL(`/products/${productId}/ticker`, BASE_URL);
}

function normalizeTicker(data) {
  if (!data || data.price == null) {
    return null;
  }
  const price = Number(data.price);
  const open = data.open_24h != null ? Number(data.open_24h) : null;
  return {
    price: Number.isFinite(price) ? price : null,
    open24h: Number.isFinite(open) ? open : null,
    timestamp: data.time ? new Date(data.time) : new Date(),
  };
}

async function fetchWithTimeout(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url.toString(), {
      signal: controller.signal,
      headers: { "User-Agent": navigator.userAgent || "Mozilla/5.0" },
    });
  } finally {
    clearTimeout(timeout);
  }
}

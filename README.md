# Overnight Watchlist Prototype

This repo contains a Chrome/Brave action popup plus a matching Vite preview app that recreates the overnight watchlist table you shared. All market data comes from free, keyless endpoints:

- Yahoo Finance spark API (`/v7/finance/spark`) for regular, pre-market, and post-market quotes.
- Yahoo Finance search API (`/v1/finance/search`) for ticker autocomplete.
- Coinbase Exchange ticker API for any rows flagged as 24/7 crypto (`BTC-USD`, `PAXG-USD`, etc.).

## Feature highlights
- **Single-click refresh or auto-refresh** — hit `Refresh` manually or let the background timer run every 5‑300 seconds (adjustable in Settings, persisted per environment).
- **Extended-hours tracking** — Yahoo’s chart feed includes `includePrePost=true`, so the “After Hours” column flips between `Pre`/`Post` labels automatically. Coinbase keeps crypto rows live even when equities are closed.
- **Weekend prioritization** — from Friday 8 PM ET through Sunday 6 PM ET, 24/7 symbols float to the top and closed tickers receive a muted “Closed” tag.
- **Inline watchlist manager** — toggle *Manage watchlist* to add/edit/delete rows, change the display name, supply a Yahoo/Coinbase API symbol, choose the data source (Yahoo vs Coinbase), and mark “Trades 24/7.” No code edits required once the extension is loaded.
- **Ticker autocomplete** — the *Find ticker* search box calls Yahoo’s search endpoint and fills the editor for you (symbol, name, API symbol, and 24/7 hint).
- **Per-user preferences** — auto-refresh interval and text size (Compact / Standard / Comfortable) persist via `chrome.storage.local` in extension mode and `localStorage` in preview mode.
- **Sample fallback** — if every provider fails (rate limits, offline, etc.) the UI shows a bundled snapshot plus an error banner so the popup never renders blank.
- **IDE preview** — run the identical UI at `http://localhost:4173/` with Vite + live reload before loading the extension. All network calls are proxied through the dev server to dodge CORS.

![Screenshot of the Overnight Watchlist popup showing crypto and equity rows](docs/overnight-watchlist.png)

## Project layout
```
extension/
  manifest.json          # Chrome/Brave MV3 manifest
  popup.html|css|js      # action UI shell
  src/                   # application logic + Yahoo client
  data/watchlist.json    # configurable symbols
  assets/icon*.png       # generated icons
preview/
  index.html             # IDE/web preview that reuses the popup module
```

## Run the preview (recommended during development)
```bash
npm install
npm run preview
```
What that command does:
- Launches Vite on `http://localhost:4173/` (and your LAN IP, useful for tablet testing).
- Serves the popup UI from the `preview/` folder while importing `extension/src/app.js`.
- Proxies API calls so the browser never talks to Yahoo/Coinbase directly:
  - `/v7/finance/spark` → `https://query1.finance.yahoo.com`
  - `/v1/finance/search` → `https://query2.finance.yahoo.com`
  - `/coinbase/products/...` → `https://api.exchange.coinbase.com`
Open the printed URL in any Chromium browser. Because the popup auto-detects it’s running on `http://`, it behaves like the extension (no extra config required).

## Load the extension in Chrome or Brave
1. Build/preview steps above (optional but useful).
2. Open `chrome://extensions` (or `brave://extensions`).
3. Enable **Developer mode**.
4. Choose **Load unpacked** and select the `extension` folder inside this repo.
5. Pin the “Overnight Watchlist” action icon and click it to launch the popup. Use `Refresh` to fetch the latest data.

## Customizing the watchlist
You can manage the list from the popup/preview **Settings → Live Refresh & Watchlist** panel (no redeploy needed). Updates are saved to `chrome.storage` in the extension and `localStorage` in preview mode.

If you prefer editing the seed file, `extension/data/watchlist.json` accepts objects with:
```json
{
  "symbol": "Row label",
  "displayName": "Long name",
  "apiSymbol": "Provider symbol (optional)",
  "is24h": true,
  "source": "yahoo"
}
```
- `symbol` populates the “Symbol” column and serves as the unique identifier inside the app.
- `apiSymbol` is optional; set it when Yahoo/Coinbase expects something different than the label (e.g., `XAUUSD=X`, `BTC-USD`).
- `is24h` should be `true` for markets that never close (crypto, tokenized metals). During weekends those rows appear first and avoid the “Closed” badge.
- `source` picks the data provider per row (`yahoo` or `coinbase`). If omitted, the manager defaults to Yahoo for equities and Coinbase when you check “Trades 24/7.”
- Keep the list modest (≈10 symbols) to stay under Yahoo’s free throttle window.

Tip: use the **Find ticker** search box inside the popup to autocomplete symbols via Yahoo Finance. Clicking a suggestion auto-fills the symbol, display name, API symbol, and 24/7 flag so you don’t have to memorize exchange suffixes.

After editing the file, reload the extension (Extensions page → refresh icon) or refresh the popup.

## Troubleshooting
- **Rate limits / Edge: Too Many Requests** – wait ~60 seconds and hit `Refresh` again. The UI will keep showing the last successful data (or the bundled sample) with an error banner.
- **No after-hours price** – Yahoo only sends extended data when that market actually trades outside regular hours. The column will display `--` for assets that are 24/7 (crypto) or exchanges that haven't reported.
- **Brave shields** – if Brave blocks the Yahoo request, allow “All trackers & ads” for the extension popup scope (click the lion icon in the popup window and lower the shield for `chrome-extension://<id>`).

## Testing ideas
- `npm run preview` + browser devtools network tab to verify the Yahoo request and derived columns.
- Modify `watchlist.json` to add symbols from different exchanges and confirm they show up without redeploying.

## Next steps
- Add persistence for manual column sorting / hiding.
- Offer optional alerting when a symbol moves beyond a threshold.
- Bundle lightweight smoke tests (e.g., Vitest + jsdom) for the number-formatting helpers.

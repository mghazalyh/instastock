# Overnight Watchlist Prototype

A Chrome/Brave action popup that mirrors the table in your reference screenshot by fetching real-time, pre-market, and after-hours quotes from Yahoo Finance's public *spark* chart API (no API key required).

## Features
- **Single click refresh** – open the action button and press `Refresh` to pull the latest snapshot of your configured symbols.
- **Extended-hours awareness** – derives the last trade in the pre-market and post-market windows from Yahoo's `includePrePost=true` chart feed; the “After Hours” column automatically labels values as `Pre` or `Post`. On weekends, 24/7 markets (crypto, metals tokens) float to the top while closed tickers are labeled, and their spot prices come straight from Coinbase so they keep moving when Wall Street sleeps.
- **Configurable watchlist** – tweak tickers directly in the popup (add/edit/delete, mark as 24/7) with built-in Yahoo lookup for stocks, futures, metals, and crypto, or edit `extension/data/watchlist.json`; set `apiSymbol` when Yahoo's symbol differs from what you want displayed.
- **Personal text sizing** – adjust the popup’s text scale (Compact/Standard/Comfortable) from the settings panel and it sticks between sessions.
- **IDE preview** – the same popup UI runs as a standalone web page so you can inspect styles/script changes with hot reload before loading the extension.
- **Sample fallback** – if the network rate-limits you, the popup keeps showing sample data so the UI never renders empty.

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
The preview script runs Vite with proxies so data requests hit Yahoo and Coinbase through the dev server:
- `/v7/finance/spark` → `https://query1.finance.yahoo.com`
- `/v1/finance/search` → `https://query2.finance.yahoo.com`
- `/coinbase/products/...` → `https://api.exchange.coinbase.com`
Your browser loads `http://localhost:4173/`, but every Yahoo call goes through the dev server, avoiding CORS issues.

Then open `http://localhost:4173/` in your browser (if you're on a LAN and need to share, use your machine's IP but keep the same port).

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
{ "symbol": "Row label", "displayName": "Long name", "apiSymbol": "Yahoo symbol", "is24h": true }
```
- `symbol` drives the “Symbol” column and state mapping.
- `apiSymbol` is optional; omit it when Yahoo uses the same ticker. Use it for assets like metals (`XAUUSD=X`) or crypto (`BTC-USD`).
- `is24h` should be `true` for assets that trade through the weekend (crypto, forex, tokenized metals). Those rows are prioritized when the traditional market is closed Friday night through Sunday evening (U.S. Eastern time).
- `source` chooses which provider powers the quote (`yahoo` or `coinbase`). If you leave it blank the popup picks a sensible default based on the symbol/type.
- Keep the list modest (≤10) to avoid Yahoo throttling.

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
- Add persistence for column sort/filtering.
- Introduce options UI so non-technical users can edit the watchlist directly inside the popup.
- Bundle lightweight smoke tests (e.g., Vitest + jsdom) for the formatting helpers.

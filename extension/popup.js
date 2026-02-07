import { initWatchlistApp } from "./src/app.js";

document.addEventListener("DOMContentLoaded", () => {
  const root = document.getElementById("app");
  if (!root) {
    console.error("Popup root not found");
    return;
  }

  initWatchlistApp({ root, environment: "extension" }).catch((error) => {
    console.error("Failed to initialize popup", error);
    root.innerHTML = `<div class="empty-state error">${error.message}</div>`;
  });
});

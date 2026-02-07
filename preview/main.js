import "../extension/popup.css";
import { initWatchlistApp } from "../extension/src/app.js";

document.addEventListener("DOMContentLoaded", () => {
  const root = document.getElementById("app");
  if (!root) {
    console.error("Preview root missing");
    return;
  }
  initWatchlistApp({ root, environment: "preview" }).catch((error) => {
    console.error(error);
    root.innerHTML = `<div class="empty-state error">${error.message}</div>`;
  });
});

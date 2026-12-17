import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import "./index.css";
import "./lib/i18n";
import App from "./App.tsx";
import { registerSW } from "virtual:pwa-register";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);

function isUserBusyWithInput(): boolean {
  if (document.querySelector("dialog[open]")) return true;
  if (document.querySelector(".curhat-mic-btn.is-recording")) return true;
  const active = document.activeElement;
  if (
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement
  ) {
    return true;
  }
  return false;
}

declare global {
  interface Window {
    __familyCradleUpdateAvailable?: boolean;
  }
}

let reloading = false;
function reloadOnce(): void {
  if (reloading) return;
  reloading = true;
  window.location.reload();
}

function notifyOrReload(): void {
  if (!isUserBusyWithInput()) {
    reloadOnce();
  } else {
    window.__familyCradleUpdateAvailable = true;
    window.dispatchEvent(new Event("pwa-update-available"));
  }
}

const hadController =
  "serviceWorker" in navigator && Boolean(navigator.serviceWorker.controller);

registerSW({
  immediate: true,
  onNeedReload: notifyOrReload,
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;
    let lastCheckedAt = 0;
    const checkForUpdate = (force = false) => {
      if (!navigator.onLine) return;
      if (!force && document.visibilityState !== "visible") return;
      const now = Date.now();
      if (!force && now - lastCheckedAt < 15_000) return;
      lastCheckedAt = now;
      void registration.update().catch(() => undefined);
    };

    // Check right away on launch so newly deployed Cloud Run builds activate immediately.
    checkForUpdate(true);

    document.addEventListener("visibilitychange", () => checkForUpdate());
    window.addEventListener("focus", () => checkForUpdate());
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) checkForUpdate(true);
    });
    window.addEventListener("online", () => checkForUpdate(true));
  },
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) return;
    notifyOrReload();
  });
}

window.addEventListener("vite:preloadError", () => {
  reloadOnce();
});

window.addEventListener("pwa-apply-update", () => {
  reloadOnce();
});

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

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    if (!isUserBusyWithInput()) {
      void updateSW(true);
    } else {
      window.dispatchEvent(new Event("pwa-update-available"));
    }
  },
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;
    let lastCheckedAt = Date.now();
    const checkForUpdate = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      const now = Date.now();
      if (now - lastCheckedAt < 60_000) return;
      lastCheckedAt = now;
      void registration.update().catch(() => undefined);
    };
    document.addEventListener("visibilitychange", checkForUpdate);
    window.addEventListener("focus", checkForUpdate);
    window.addEventListener("online", checkForUpdate);
  },
});

if ("serviceWorker" in navigator) {
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });
}

window.addEventListener("pwa-apply-update", () => {
  void updateSW(true);
});

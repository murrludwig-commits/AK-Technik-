import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import App from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Service Worker für Offline-Nutzung (nur im fertigen Build, damit die Entwicklung nicht gecacht wird)
if ("serviceWorker" in navigator && import.meta.env.PROD && !(window as unknown as { claude?: unknown }).claude && window.self === window.top) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((e) => console.warn("Service Worker nicht registriert", e));
  });
}

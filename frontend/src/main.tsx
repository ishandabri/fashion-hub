import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter } from "react-router-dom";
import "./styles.css";
import { App } from "./App";
import { registerAppUpdate } from "./lib/pwa-update";

registerAppUpdate();

window.addEventListener("error", (event) => {
  if (event.target instanceof HTMLScriptElement) showStartupFallback();
});
window.addEventListener("unhandledrejection", (event) => {
  if (event.reason instanceof TypeError || /chunk|loading|import/i.test(String(event.reason))) showStartupFallback();
});

function showStartupFallback() {
  const root = document.getElementById("root");
  if (!root || root.dataset.startupFailed === "true") return;
  root.dataset.startupFailed = "true";
  const key = "fashion-hub-load-recovery";
  const attempted = sessionStorage.getItem(key) === "1";
  if (!attempted) {
    sessionStorage.setItem(key, "1");
    window.location.reload();
    return;
  }
  root.innerHTML = '<main class="auth-page"><section class="card auth-card"><h1>Could not open the app</h1><p class="muted">The app files could not be loaded. Check your connection and try again.</p><button class="primary" onclick="sessionStorage.removeItem(\'fashion-hub-load-recovery\');location.reload()">Retry</button></section></main>';
}

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } });

createRoot(document.getElementById("root")!).render(<StrictMode><QueryClientProvider client={queryClient}><BrowserRouter><App /></BrowserRouter></QueryClientProvider></StrictMode>);


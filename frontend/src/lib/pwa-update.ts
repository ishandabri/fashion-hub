import { api } from "./api";

type Failure = "PWA_REGISTRATION_FAILED" | "PWA_UPDATE_CHECK_FAILED" | "PWA_ACTIVATION_FAILED";
const reported = new Set<Failure>();
function reportFailure(eventType: Failure, error: unknown) {
  if (reported.has(eventType)) return;
  reported.add(eventType);
  const message = (error instanceof Error ? error.message : String(error)).replace(/[\r\n]+/g, " ").slice(0, 240) || "Unknown PWA update error";
  void api<void>("/api/v1/system/client-events", { method: "POST", body: JSON.stringify({ event_type: eventType, frontend_version: __APP_BUILD_INFO__.version, frontend_revision: __APP_BUILD_INFO__.revision, message }), keepalive: true }).catch(() => undefined);
}

export function registerAppUpdate() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  let registration: ServiceWorkerRegistration | undefined;
  let visibleCheckDone = false;
  let reloadingForController = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloadingForController) return;
    reloadingForController = true;
    window.location.reload();
  });
  const check = () => {
    if (!registration || visibleCheckDone) return;
    visibleCheckDone = true;
    void registration.update().catch((error) => reportFailure("PWA_UPDATE_CHECK_FAILED", error));
  };
  navigator.serviceWorker.register("/sw.js").then((registered) => {
    registration = registered;
    check();
    registered.addEventListener("updatefound", () => {
      const worker = registered.installing;
      if (!worker) return;
      worker.addEventListener("statechange", () => {
        if (worker.state === "redundant") reportFailure("PWA_ACTIVATION_FAILED", new Error("The new app release could not be installed"));
        if (worker.state === "installed" && navigator.serviceWorker.controller) worker.postMessage({ type: "ACTIVATE_READY_RELEASE" });
      });
    });
  }).catch((error) => reportFailure("PWA_REGISTRATION_FAILED", error));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") visibleCheckDone = false;
    else check();
  });
  window.addEventListener("pageshow", () => { visibleCheckDone = false; check(); });
}

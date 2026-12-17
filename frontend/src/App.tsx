import * as React from "react";
import { FormEvent, Suspense, lazy, useEffect, useRef, useState } from "react";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  AlertCircle,
  Bell,
  BellOff,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Package,
} from "lucide-react";
import { Toaster, toast } from "sonner";
import { api } from "./lib/api";
import { BusyButton, ConfirmDialog, Page, SkeletonBlock } from "./components/app-ui";
const DiagnosticsPage = lazy(() => import("./features/diagnostics").then(({ DiagnosticsPage }) => ({ default: DiagnosticsPage })));
const DashboardPage = lazy(() => import("./features/dashboard").then(({ DashboardPage }) => ({ default: DashboardPage })));
const EntriesPage = lazy(() => import("./features/entries").then(({ Entries }) => ({ default: Entries })));
const InventoryPage = lazy(() => import("./features/inventory").then(({ InventoryPage }) => ({ default: InventoryPage })));

type User = { username: string; must_change_password: boolean };
type AuthConfig = { username: string };
function useConnection() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    const failed = () => setOnline(false);
    const recovered = () => setOnline(true);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    window.addEventListener("app:offline", failed);
    window.addEventListener("app:online", recovered);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      window.removeEventListener("app:offline", failed);
      window.removeEventListener("app:online", recovered);
    };
  }, []);
  return online;
}
function BellControl() {
  const [state, setState] = useState<"off" | "on" | "unsupported" | "denied">("off");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) return setState("unsupported");
    if (Notification.permission === "denied") return setState("denied");
    void navigator.serviceWorker.ready.then((registration) => registration.pushManager.getSubscription()).then((subscription) => setState(subscription ? "on" : "off"));
  }, []);
  const toggle = async () => {
    if (state === "unsupported" || state === "denied" || busy) return;
    setBusy(true);
    try {
      const registration = await navigator.serviceWorker.ready;
      const current = await registration.pushManager.getSubscription();
      if (current) {
        await api<void>(`/api/v1/push/subscriptions?endpoint=${encodeURIComponent(current.endpoint)}`, { method: "DELETE" });
        await current.unsubscribe();
        setState("off");
        toast.success("Notifications disabled on this device");
      } else {
        const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
        if (permission !== "granted") { setState(permission === "denied" ? "denied" : "off"); return; }
        const config = await api<{ public_key: string; enabled: boolean }>("/api/v1/push/config");
        if (!config.enabled || !config.public_key) throw new Error("Notifications are not configured on this server");
        const encodedKey = config.public_key.replace(/-/g, "+").replace(/_/g, "/");
        const key = Uint8Array.from(atob(encodedKey + "=".repeat((4 - encodedKey.length % 4) % 4)), (char) => char.charCodeAt(0));
        const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        const json = subscription.toJSON();
        await api("/api/v1/push/subscriptions", { method: "POST", body: JSON.stringify({ endpoint: subscription.endpoint, p256dh: json.keys?.p256dh, auth: json.keys?.auth }) });
        setState("on");
        toast.success("Notifications enabled on this device");
      }
    } catch (error) { toast.error((error as Error).message || "Could not update notifications"); }
    finally { setBusy(false); }
  };
  const label = state === "on" ? "Disable notifications" : state === "denied" ? "Notifications blocked by browser" : state === "unsupported" ? "Notifications unavailable" : "Enable notifications";
  return <button className="ghost icon-button" aria-label={label} title={label} onClick={toggle} disabled={busy || state === "unsupported" || state === "denied"}>{state === "on" ? <Bell size={16} /> : <BellOff size={16} />}</button>;
}
function Login() {
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { data: config } = useQuery({
    queryKey: ["auth-config"],
    queryFn: () => api<AuthConfig>("/api/v1/auth/config"),
  });
  useEffect(() => {
    if (config?.username && !username) setUsername(config.username);
  }, [config, username]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api<User>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      toast.success("Signed in");
      navigate("/dashboard");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="auth-page">
      <form className="card auth-card" onSubmit={submit}>
        <p className="eyebrow">Store Manager</p>
        <h1>Sign in</h1>
        <p className="muted">Manage sales, inventory, and store performance.</p>
        <label>
          Username
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            required
          />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        {error && (
          <p className="error" role="alert">
            <AlertCircle size={16} />
            {error}
          </p>
        )}
        <BusyButton className="primary" type="submit" busy={busy}>
          Sign in
        </BusyButton>
      </form>
    </main>
  );
}

function Home() {
  const { data, isLoading } = useQuery({
    queryKey: ["me"],
    queryFn: () => api<User>("/api/v1/auth/me"),
    retry: false,
  });
  if (isLoading) return <SkeletonBlock />;
  if (data) return <Navigate to="/dashboard" replace />;
  return <Login />;
}

function Layout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const queryClient = useQueryClient();
  const online = useConnection();
  const [confirm, setConfirm] = useState(false);
  const bottomNavRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    let frame = 0;
    const refreshBottomNav = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const nav = bottomNavRef.current;
        if (!nav) return;
        const bottom = nav.style.bottom;
        nav.style.bottom = "0px";
        void nav.offsetHeight;
        nav.style.bottom = bottom;
      });
    };
    const onFocusOut = () => window.setTimeout(refreshBottomNav, 250);
    viewport.addEventListener("resize", refreshBottomNav);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", refreshBottomNav);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);
  const logout = async () => {
    try {
      await api<void>("/api/v1/auth/logout", { method: "POST" });
      queryClient.clear();
      window.location.href = "/";
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const links = [
    ["Dashboard", "/dashboard", LayoutDashboard],
    ["Entries", "/entries", ClipboardList],
    ["Inventory", "/inventory", Package],
  ] as const;
  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Store Manager</p>
          <strong>Fashion Hub</strong>
        </div>
        <div className="topbar-actions">
          <BellControl />
          <button className="ghost signout-button" aria-label="Sign out" title="Sign out" onClick={() => setConfirm(true)}>
            <LogOut size={16} />
            <span className="signout-label">Sign out</span>
          </button>
        </div>
      </header>
      {!online && (
        <div className="offline-banner" role="alert">
          You are offline. Financial writes are disabled until the connection
          returns.
        </div>
      )}
      <main className="page">{children}</main>
      <nav ref={bottomNavRef} className="bottom-nav" aria-label="Primary navigation">
        {links.map(([label, href, Icon]) => (
          <Link
            className={location.pathname.startsWith(href) ? "active" : ""}
            to={href}
            key={href}
          >
            <Icon size={18} aria-hidden="true" />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
      {confirm && (
        <ConfirmDialog
          title="Sign out?"
          description="You can sign back in on this or another device."
          confirmLabel="Sign out"
          onConfirm={logout}
          onClose={() => setConfirm(false)}
        />
      )}
    </div>
  );
}

function Protected() {
  const { data, isLoading } = useQuery({
    queryKey: ["me"],
    queryFn: () => api<User>("/api/v1/auth/me"),
    retry: false,
  });
  const online = useConnection();
  const queryClient = useQueryClient();
  useEffect(() => {
    const reconnect = () => queryClient.refetchQueries({ type: "active" });
    window.addEventListener("online", reconnect);
    return () => window.removeEventListener("online", reconnect);
  }, [queryClient]);
  if (isLoading) return <SkeletonBlock />;
  if (!data) return <Navigate to="/" replace />;
  return (
    <Layout>
      <Routes>
        <Route
          path="/dashboard"
          element={<Suspense fallback={<SkeletonBlock />}><DashboardPage /></Suspense>}
        />
        <Route path="/entries" element={<Suspense fallback={<SkeletonBlock />}><EntriesPage online={online} /></Suspense>} />
        <Route path="/diagnostics" element={<Suspense fallback={<SkeletonBlock />}><DiagnosticsPage /></Suspense>} />
        <Route
          path="/inventory"
          element={
            <Suspense fallback={<SkeletonBlock />}><Page title="Inventory"><InventoryPage online={online} /></Page></Suspense>
          }
        />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </Layout>
  );
}
export function App() {
  return (
    <AppErrorBoundary>
    <>
      <Toaster position="top-center" richColors />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/*" element={<Protected />} />
      </Routes>
    </>
    </AppErrorBoundary>
  );
}

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) {
    window.dispatchEvent(new CustomEvent("app:render-error", { detail: error }));
    const key = "fashion-hub-load-recovery";
    if (sessionStorage.getItem(key) !== "1") { sessionStorage.setItem(key, "1"); window.location.reload(); }
  }
  render() { return this.state.failed ? <main className="auth-page"><section className="card auth-card"><h1>Could not open the app</h1><p className="muted">The app files could not be loaded. Check your connection and try again.</p><button className="primary" onClick={() => { sessionStorage.removeItem("fashion-hub-load-recovery"); window.location.reload(); }}>Retry</button></section></main> : this.props.children; }
}

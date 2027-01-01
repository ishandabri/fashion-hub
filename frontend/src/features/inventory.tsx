import { useEffect, useRef, useState } from "react";
import { AlertCircle, RotateCcw, Trash2 } from "lucide-react";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "../lib/api";
import { formatINR, toPaise } from "../lib/currency-display";
import { indiaBusinessDate } from "../lib/business-date";
import { toast } from "sonner";
import { Modal } from "../components/app-ui";

type Item = {
  id: string;
  item_code: string;
  purchase_date: string;
  purchase_price_paise: number;
  current_status: string;
  version: number;
  archived_at?: string | null;
  age_days?: number | null;
  sale_date?: string | null;
};
type Page = { items: Item[]; next_cursor: string | null; has_more: boolean };
type HistoryEntry = {
  event_type: string;
  event_date?: string | null;
  recorded_at?: string | null;
  purchase_date?: string | null;
  purchase_price_paise?: number | null;
  previous_purchase_date?: string | null;
  previous_purchase_price_paise?: number | null;
  previous_sale_date?: string | null;
  sale_date?: string | null;
  reason?: string | null;
};
type HistoryResponse = { item_id: string; entries: HistoryEntry[] };

function formatRecordedAt(value?: string | null) {
  if (!value) return "Recorded time unavailable";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? "Recorded time unavailable"
    : parsed.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
}

function formatHistoryDate(value: string) {
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function Age({ days }: { days?: number | null }) {
  if (days == null) return null;
  const tone = days >= 90 ? "age-chip-danger" : days >= 60 ? "age-chip-warning" : "age-chip-neutral";
  return <span className={`age-chip ${tone}`}>{days}d old</span>;
}

export function InventoryPage({ online }: { online: boolean }) {
  const [confirmingSales, setConfirmingSales] = useState<Record<string, number>>({});
  const [pendingSales, setPendingSales] = useState<string[]>([]);
  const [failedSaleFocus, setFailedSaleFocus] = useState<string | null>(null);
  const saleClickTimes = useRef<Record<string, number>>({});
  const saleButtons = useRef<Record<string, HTMLButtonElement | null>>({});
  const searchRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("IN_STOCK");
  const [soldFrom, setSoldFrom] = useState("");
  const [soldTo, setSoldTo] = useState("");
  const [saleDate, setSaleDate] = useState("");
  const [date, setDate] = useState(indiaBusinessDate);
  const [price, setPrice] = useState("");
  const [selected, setSelected] = useState<Item | null>(null);
  const [editing, setEditing] = useState<Item | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [correctionConfirm, setCorrectionConfirm] = useState(false);
  const [archiveConfirm, setArchiveConfirm] = useState(false);
  const [action, setAction] = useState<"reverse" | null>(null);
  const [reason, setReason] = useState("");
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  useEffect(() => {
    const t = window.setTimeout(() => setSearch(searchInput.trim()), 250);
    return () => window.clearTimeout(t);
  }, [searchInput]);
  useEffect(() => {
    setConfirmingSales({});
  }, [searchInput, status, soldFrom, soldTo, online]);
  useEffect(() => {
    if (!Object.keys(confirmingSales).length) return;
    const interval = window.setInterval(() => {
      const now = Date.now();
      setConfirmingSales((current) => Object.fromEntries(Object.entries(current).filter(([, started]) => now - started < 5000)));
    }, 50);
    return () => window.clearInterval(interval);
  }, [confirmingSales]);
  useEffect(() => {
    if (failedSaleFocus && !pendingSales.includes(failedSaleFocus)) {
      saleButtons.current[failedSaleFocus]?.focus();
      setFailedSaleFocus(null);
    }
  }, [failedSaleFocus, pendingSales]);
  const inventory = useInfiniteQuery({
    queryKey: ["inventory", search, status, soldFrom, soldTo],
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) =>
      api<Page>(
        `/api/v1/inventory?limit=25${status === "ARCHIVED" ? "&archived=true" : ""}${status && status !== "ARCHIVED" ? `&status=${status}` : ""}${search ? `&search=${encodeURIComponent(search)}` : ""}${status === "SOLD" && soldFrom ? `&sold_from=${soldFrom}` : ""}${status === "SOLD" && soldTo ? `&sold_to=${soldTo}` : ""}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
        { signal },
      ),
    getNextPageParam: (p) => (p.has_more ? p.next_cursor : undefined),
  });
  useEffect(() => {
    const target = loadMoreRef.current;
    if (!target || !inventory.hasNextPage) return;
    const o = new IntersectionObserver(
      (e) => {
        if (e[0].isIntersecting && !inventory.isFetchingNextPage)
          inventory.fetchNextPage();
      },
      { rootMargin: "240px" },
    );
    o.observe(target);
    return () => o.disconnect();
  }, [
    inventory.hasNextPage,
    inventory.isFetchingNextPage,
    inventory.fetchNextPage,
  ]);
  const items = inventory.data?.pages.flatMap((p) => p.items) ?? [];
  const history = useQuery({
    queryKey: ["inventory-history", editing?.id],
    queryFn: () => api<HistoryResponse>(`/api/v1/inventory/${editing!.id}/history`),
    enabled: Boolean(editing && historyOpen && online),
  });
  const save = useMutation({
    mutationFn: () =>
      api("/api/v1/inventory", {
        method: "POST",
        body: JSON.stringify({
          item_code: code,
          purchase_date: date,
          purchase_price_paise: toPaise(price),
        }),
      }),
    onSuccess: () => {
      setCode("");
      setPrice("");
      window.requestAnimationFrame(() => codeRef.current?.focus());
      qc.invalidateQueries({ queryKey: ["inventory"] });
      toast.success("Inventory item added");
    },
  });
  const update = useMutation({
    mutationFn: () =>
      api(`/api/v1/inventory/${editing!.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          item_code: code,
          purchase_date: date,
          purchase_price_paise: toPaise(price),
          sale_date: editing!.current_status === "SOLD" ? saleDate : undefined,
          expected_version: editing!.version,
          confirm_historical_correction: correctionConfirm,
        }),
      }),
    onSuccess: () => {
      setEditing(null);
      setHistoryOpen(false);
      setCorrectionConfirm(false);
      qc.invalidateQueries({ queryKey: ["inventory"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Inventory item updated");
    },
  });
  const archive = useMutation({
    mutationFn: () => api(`/api/v1/inventory/${editing!.id}?expected_version=${editing!.version}`, { method: "DELETE" }),
    onSuccess: () => {
      setEditing(null);
      setArchiveConfirm(false);
      qc.invalidateQueries({ queryKey: ["inventory"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Inventory entry archived");
    },
  });
  const restore = useMutation({
    mutationFn: () => api(`/api/v1/inventory/${editing!.id}/restore?expected_version=${editing!.version}`, { method: "POST" }),
    onSuccess: () => {
      setEditing(null);
      setHistoryOpen(false);
      setArchiveConfirm(false);
      qc.invalidateQueries({ queryKey: ["inventory"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Inventory entry restored");
    },
  });
  const sell = useMutation({
    mutationFn: (item: Item) =>
      api(`/api/v1/inventory/${item.id}/sell`, {
        method: "POST",
        body: JSON.stringify({
          sold_date: indiaBusinessDate(),
          expected_version: item.version,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["inventory"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Item marked sold");
    },
    onError: (error) => {
      qc.invalidateQueries({ queryKey: ["inventory"] });
      toast.error((error as Error).message || "Could not mark item sold");
    },
    onSettled: (_data, error, item) => {
      if (error) setFailedSaleFocus(item.id);
      setPendingSales((current) => current.filter((id) => id !== item.id));
    },
  });
  const change = useMutation({
    mutationFn: () =>
      api(`/api/v1/inventory/${selected!.id}/reverse-sale`, {
        method: "POST",
        body: JSON.stringify({
          reversal_date: indiaBusinessDate(),
          reason,
          expected_version: selected!.version,
        }),
      }),
    onSuccess: () => {
      setAction(null);
      setSelected(null);
      setReason("");
      qc.invalidateQueries({ queryKey: ["inventory"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Sale reversed; correct daily sales separately if needed");
    },
  });
  const openEdit = (item: Item) => {
    setEditing(item);
    setHistoryOpen(Boolean(item.archived_at));
    setCorrectionConfirm(false);
    setArchiveConfirm(false);
    setCode(item.item_code);
    setDate(item.purchase_date);
    setPrice(Math.round(item.purchase_price_paise / 100).toString());
    setSaleDate(item.sale_date || "");
  };
  return (
    <>
      <div className="inventory-workspace">
      <form
        className="card form inventory-entry"
        onSubmit={(e) => {
          e.preventDefault();
          if (!/^[1-9]\d*$/.test(price)) {
            toast.error("Enter a positive whole-rupee price");
            priceRef.current?.focus();
            return;
          }
          if (online) save.mutate();
        }}
      >
        <h2>Add inventory item</h2>
        <label>
          Purchase date
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </label>
        <label>
          Item code
          <input
            ref={codeRef}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\s/g, ""))}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                priceRef.current?.focus();
              }
            }}
            autoCapitalize="characters"
            required
          />
        </label>
        <label>
          Purchase price
          <input
            ref={priceRef}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            value={price}
            onChange={(e) => setPrice(e.target.value.replace(/[^0-9]/g, ""))}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="₹ amount"
            required
          />
        </label>
        <button className="primary" disabled={!online || save.isPending}>
          {save.isPending ? "Saving..." : "Add item"}
        </button>
      </form>
      <div className="inventory-results">
      <div className="toolbar inventory-toolbar">
        <label className="search-field">
          Search
          <input
            ref={searchRef}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Item code"
          />
        </label>
        <label>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="IN_STOCK">In stock</option>
            <option value="">All</option>
            <option value="SOLD">Sold</option>
            <option value="ARCHIVED">Archived</option>
          </select>
        </label>
        {status === "SOLD" && <>
          <label>Sold from<input type="date" value={soldFrom} onChange={e => setSoldFrom(e.target.value)} /></label>
          <label>To<input type="date" value={soldTo} onChange={e => setSoldTo(e.target.value)} /></label>
        </>}
      </div>
      <section className="card inventory-list">
        <div className="section-heading">
          <h2>Items</h2>
          <span className="muted">{items.length} shown</span>
        </div>
        {inventory.error ? (
          <p className="error" role="alert">
            {(inventory.error as Error).message}
          </p>
        ) : inventory.isLoading ? (
          <p className="muted">Loading inventory...</p>
        ) : items.length === 0 ? (
          <p className="muted">No matching inventory.</p>
        ) : (
          items.map((item) => (
            <div
              className="list-row list-button"
              role="button"
              tabIndex={0}
              key={item.id}
              onClick={() => openEdit(item)}
              onKeyDown={(e) => e.key === "Enter" && openEdit(item)}
            >
              <div>
                <strong>{item.item_code}</strong>
                <small>
                  Purchase {item.purchase_date} · {formatINR(item.purchase_price_paise)}
                </small>
                {item.current_status === "SOLD" && item.sale_date && <small>Sold {item.sale_date}</small>}
                <Age days={item.age_days} />
              </div>
              <span className="row-end">
                {status !== "ARCHIVED" && item.current_status === "IN_STOCK" ? (
                  <button
                    ref={(button) => { saleButtons.current[item.id] = button; }}
                    className={`secondary${confirmingSales[item.id] ? " sale-confirming" : ""}`}
                    disabled={!online || pendingSales.includes(item.id)}
                    onClick={(e) => {
                      e.stopPropagation();
                      const now = Date.now();
                      const started = confirmingSales[item.id];
                      if (!started) {
                        setConfirmingSales((current) => ({ ...current, [item.id]: now }));
                        saleClickTimes.current[item.id] = now;
                      } else if (now - saleClickTimes.current[item.id] >= 300) {
                        if (now - started >= 5000) {
                          setConfirmingSales((current) => { const next = { ...current }; delete next[item.id]; return next; });
                        } else {
                          setConfirmingSales((current) => { const next = { ...current }; delete next[item.id]; return next; });
                          setPendingSales((current) => [...current, item.id]);
                          sell.mutate(item, { onSuccess: () => { if (status === "IN_STOCK") searchRef.current?.focus(); } });
                        }
                      }
                    }}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    {pendingSales.includes(item.id) ? "Saving…" : confirmingSales[item.id] ? <><span>Confirm sale</span><span className="sale-progress" style={{ width: `${Math.max(0, 100 - (Date.now() - confirmingSales[item.id]) / 50)}%` }} /></> : "Mark sold"}
                  </button>
                ) : status === "ARCHIVED" ? (
                  <span className="badge">Archived</span>
                ) : (
                  <span className="badge sold-badge">Sold</span>
                )}
              </span>
            </div>
          ))
        )}
        <div ref={loadMoreRef} className="load-more">
          {inventory.hasNextPage ? "Scroll to load more" : "End of inventory"}
        </div>
      </section>
      </div>
      </div>
      {editing && (
        <Modal
          title={historyOpen ? "History" : "Edit inventory"}
          description={editing.item_code}
          onClose={() => {
            setEditing(null);
            setHistoryOpen(false);
            setCorrectionConfirm(false);
            setArchiveConfirm(false);
          }}
        >
          {historyOpen ? (
            <div className="history-view">
              <p className="muted">Oldest recorded first</p>
              {!editing.archived_at && <button className="ghost history-back" type="button" onClick={() => setHistoryOpen(false)}>
                ‹ Back to item
              </button>}
              {history.isLoading ? <p className="muted">Loading history...</p> : history.error ? <p className="error" role="alert">Could not load history.</p> : history.data?.entries?.length ? history.data.entries.map((entry, index) => (
                <div className={`history-event${index === history.data.entries.length - 1 ? " history-event-last" : ""}`} key={`${entry.event_type}-${entry.recorded_at}-${index}`}>
                  <span className="history-dot" aria-hidden="true" />
                  <div className="history-event-body">
                    <div className="history-event-heading">
                      <strong>{({ PURCHASED: "Purchased", CORRECTION: "Purchase correction", SOLD: "Sold", SALE_DATE_CORRECTION: "Sale date correction", SALE_REVERSED: "Sale reversed", ARCHIVE: "Archived", RESTORE: "Restored" } as Record<string, string>)[entry.event_type] ?? entry.event_type}</strong>
                      {entry.purchase_price_paise != null && <strong className="history-amount">{formatINR(entry.purchase_price_paise)}</strong>}
                    </div>
                    {entry.event_date && <time dateTime={entry.event_date}>{formatHistoryDate(entry.event_date)}</time>}
                    <small>Recorded {formatRecordedAt(entry.recorded_at)}</small>
                    {entry.previous_purchase_date && <small>Changed from {formatHistoryDate(entry.previous_purchase_date)} · {formatINR(entry.previous_purchase_price_paise ?? 0)}</small>}
                    {entry.event_type === "SALE_DATE_CORRECTION" && <small>Changed from {formatHistoryDate(entry.previous_sale_date ?? "")} to {formatHistoryDate(entry.sale_date ?? entry.event_date ?? "")}</small>}
                    {entry.event_type === "SALE_REVERSED" && entry.reason && <small>{entry.reason}</small>}
                  </div>
                </div>
              )) : <p className="muted">No history recorded.</p>}
              {editing.archived_at && <div className="dialog-actions">
                {restore.error && <p className="error" role="alert">{(restore.error as Error).message}</p>}
                {!archiveConfirm ? <button className="primary" type="button" disabled={!online || restore.isPending} onClick={() => setArchiveConfirm(true)}><RotateCcw size={16} />Restore</button> : <>
                  <p className="warning-panel" role="alert"><strong>Restore this entry?</strong><br />It will return to active inventory, exports, and reports.</p>
                  <button className="primary" type="button" disabled={!online || restore.isPending} onClick={() => restore.mutate()}>{restore.isPending ? "Restoring..." : "Confirm restore"}</button>
                </>}
              </div>}
            </div>
          ) : (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                if (!online) return;
                if (!/^[1-9]\d*$/.test(price)) {
                  toast.error("Enter a positive whole-rupee price");
                  return;
                }
                if (!correctionConfirm && (date !== editing.purchase_date || toPaise(price) !== editing.purchase_price_paise || (editing.current_status === "SOLD" && saleDate !== (editing.sale_date || "")))) {
                  setCorrectionConfirm(true);
                  return;
                }
                update.mutate();
              }}
            >
              <label>Purchase date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
              <label>Item code<input value={code} onChange={(e) => setCode(e.target.value.replace(/\s/g, ""))} required /></label>
              <label>Purchase price<input type="text" inputMode="numeric" pattern="[0-9]*" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9]/g, ""))} required /></label>
              {editing.current_status === "SOLD" && <label>Sale date<input type="date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} required /></label>}
              {correctionConfirm && <p className="warning-panel" role="status"><AlertCircle size={16} /><span><strong>Historical correction</strong><br />This may affect an earlier report. The original purchase and sale records will be preserved.</span></p>}
              {archiveConfirm && <p className="warning-panel" role="alert"><strong>Archive this entry?</strong><br />It will leave active inventory and reports, while its history remains preserved.</p>}
              {update.error && <p className="error" role="alert">{(update.error as Error).message}</p>}
              {editing.current_status === "SOLD" && <div className="dialog-actions"><button className="danger" type="button" disabled={!online} onClick={() => { setSelected(editing); setEditing(null); setAction("reverse"); }}>Reverse sale</button></div>}
              <div className="dialog-actions">
                <button className="secondary" type="button" onClick={() => setHistoryOpen(true)} disabled={!online}>History</button>
                {editing.current_status !== "SOLD" && (!archiveConfirm ? <button className="danger inventory-delete" type="button" onClick={() => setArchiveConfirm(true)} disabled={!online || archive.isPending}><Trash2 size={16} />Archive</button> : <button className="danger" type="button" onClick={() => archive.mutate()} disabled={!online || archive.isPending}>{archive.isPending ? "Archiving..." : "Confirm archive"}</button>)}
                <button className="primary" type="submit" disabled={!online || update.isPending || archiveConfirm}>{update.isPending ? "Saving..." : correctionConfirm ? "Confirm correction" : "Save changes"}</button>
              </div>
            </form>
          )}
        </Modal>
      )}
      {selected && (
        <Modal
          title={selected.item_code}
          onClose={() => {
            setSelected(null);
            setAction(null);
          }}
        >
          <p className="muted">
            <Age days={selected.age_days} />
          </p>
          {selected.current_status === "SOLD" && !action && (
            <div className="dialog-actions">
              <button
                className="danger"
                disabled={!online}
                onClick={() => setAction("reverse")}
              >
                Reverse sale
              </button>
            </div>
          )}
          {action && (
            <div className="form">
              <label>
                Reason (required)
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  required
                  rows={3}
                />
              </label>
              <div className="dialog-actions">
                <button
                  className="primary"
                  disabled={
                    change.isPending || !reason.trim()
                  }
                  onClick={() => change.mutate()}
                >
                  {change.isPending ? "Saving..." : "Confirm reversal"}
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}

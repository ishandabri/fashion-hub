import { useEffect, useRef, useState } from "react";
import { AlertCircle, Download, RotateCcw, Trash2, Upload } from "lucide-react";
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
};
type Page = { items: Item[]; next_cursor: string | null; has_more: boolean };
type ImportError = { row: number; message: string };
type ImportPreview = {
  rows: Record<string, string>[];
  errors: ImportError[];
  warnings: ImportError[];
  total_rows: number;
  ready: boolean;
};
type HistoryEntry = {
  event_type: string;
  event_date: string;
  recorded_at?: string | null;
  purchase_date?: string | null;
  purchase_price_paise?: number | null;
  previous_purchase_date?: string | null;
  previous_purchase_price_paise?: number | null;
};
type HistoryResponse = { item_id: string; entries: HistoryEntry[] };

function formatRecordedAt(value?: string | null) {
  if (!value) return "Recorded time unavailable";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? "Recorded time unavailable"
    : parsed.toLocaleString();
}

function Age({ days }: { days?: number | null }) {
  if (days == null) return null;
  const tone = days >= 90 ? "age-chip-danger" : days >= 60 ? "age-chip-warning" : "age-chip-neutral";
  return <span className={`age-chip ${tone}`}>{days}d old</span>;
}
function downloadImportTemplate() {
  const csv =
    "item_code,purchase_date,purchase_price_paise,status,sold_date\nABC-001,2026-11-20,12500,IN_STOCK,\n";
  const url = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "inventory-import-template.csv";
  link.click();
  URL.revokeObjectURL(url);
}

export function InventoryPage({ online }: { online: boolean }) {
  const [code, setCode] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("IN_STOCK");
  const [date, setDate] = useState(indiaBusinessDate);
  const [price, setPrice] = useState("");
  const [selected, setSelected] = useState<Item | null>(null);
  const [editing, setEditing] = useState<Item | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [correctionConfirm, setCorrectionConfirm] = useState(false);
  const [archiveConfirm, setArchiveConfirm] = useState(false);
  const [action, setAction] = useState<"return" | "reverse" | null>(null);
  const [reason, setReason] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  useEffect(() => {
    const t = window.setTimeout(() => setSearch(searchInput.trim()), 250);
    return () => window.clearTimeout(t);
  }, [searchInput]);
  const inventory = useInfiniteQuery({
    queryKey: ["inventory", search, status],
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) =>
      api<Page>(
        `/api/v1/inventory?limit=25${status === "ARCHIVED" ? "&archived=true" : ""}${status && status !== "ARCHIVED" ? `&status=${status}` : ""}${search ? `&search=${encodeURIComponent(search)}` : ""}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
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
  });
  const change = useMutation({
    mutationFn: () =>
      api(
        `/api/v1/inventory/${selected!.id}/${action === "return" ? "return" : "reverse-sale"}`,
        {
          method: "POST",
          body: JSON.stringify(
            action === "return"
              ? {
                  return_date: indiaBusinessDate(),
                  reason: reason || null,
                  expected_version: selected!.version,
                }
              : {
                  reversal_date: indiaBusinessDate(),
                  reason,
                  expected_version: selected!.version,
                },
          ),
        },
      ),
    onSuccess: () => {
      setAction(null);
      setSelected(null);
      setReason("");
      qc.invalidateQueries({ queryKey: ["inventory"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success(
        action === "return" ? "Item returned to stock" : "Sale reversed",
      );
    },
  });
  const previewImport = async () => {
    if (!file) return;
    setPreviewBusy(true);
    try {
      const body = new FormData();
      body.append("file", file);
      setPreview(
        await api<ImportPreview>("/api/v1/inventory/import/preview", {
          method: "POST",
          body,
        }),
      );
      setImportOpen(false);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setPreviewBusy(false);
    }
  };
  const commitImport = useMutation({
    mutationFn: () =>
      api("/api/v1/inventory/import/commit", {
        method: "POST",
        body: JSON.stringify({ filename: file?.name, rows: preview?.rows }),
      }),
    onSuccess: () => {
      setPreview(null);
      setFile(null);
      qc.invalidateQueries({ queryKey: ["inventory"] });
      toast.success("Import committed");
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
            placeholder="Whole rupees"
            required
          />
        </label>
        <label>
          Purchase date
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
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
        {status !== "ARCHIVED" && <button
          className="secondary toolbar-action"
          type="button"
          disabled={!online}
          onClick={() => setImportOpen(true)}
        >
          <Upload size={16} />
          Import
        </button>}
        {status !== "ARCHIVED" && <a
          className="secondary toolbar-action"
          href={`/api/v1/inventory/export${status ? `?status=${status}` : ""}`}
        >
          <Download size={16} />
          Export
        </a>}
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
                  {item.purchase_date} · {formatINR(item.purchase_price_paise)}
                </small>
                <Age days={item.age_days} />
              </div>
              <span className="row-end">
                {status !== "ARCHIVED" && item.current_status === "IN_STOCK" ? (
                  <button
                    className="secondary"
                    disabled={!online}
                    onClick={(e) => {
                      e.stopPropagation();
                      sell.mutate(item);
                    }}
                  >
                    Mark sold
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
      {importOpen && (
        <Modal title="Import inventory CSV" onClose={() => setImportOpen(false)}>
          <div className="form">
            <div className="import-help">
              <p className="muted">Select a CSV file to import.</p>
              <button
                className="secondary template-download"
                type="button"
                onClick={downloadImportTemplate}
              >
                <Download size={16} />
                Download template
              </button>
            </div>
            <label className="file-picker secondary">
              <Upload size={16} />
              Browse
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </label>
            <span className="muted">{file?.name || "No file selected"}</span>
            <div className="dialog-actions">
              <button
                className="primary"
                type="button"
                disabled={!file || previewBusy || !online}
                onClick={previewImport}
              >
                {previewBusy ? "Loading preview..." : "Preview"}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {preview && (
        <Modal title="Import preview" onClose={() => setPreview(null)}>
          <div className="form">
            <div className="import-summary">
              <strong>{file?.name || "inventory.csv"}</strong>
              <span className="muted">
                {preview.total_rows} rows found ·{" "}
                {preview.rows.length - preview.errors.length} valid ·{" "}
                {preview.errors.length} error
                {preview.errors.length === 1 ? "" : "s"}
              </span>
            </div>
            <div className="import-preview-list">
              {preview.rows.map((row, index) => {
                const error = preview.errors.find(
                  (item) => item.row === index + 2,
                );
                return (
                  <div
                    className={`import-preview-row ${error ? "has-error" : ""}`}
                    key={`${row.item_code || "row"}-${index}`}
                  >
                    <span>Row {index + 2}</span>
                    <strong>{row.item_code || "-"}</strong>
                    <span>{row.purchase_date || "-"}</span>
                    <span>
                      {row.purchase_price_paise
                        ? formatINR(Number(row.purchase_price_paise))
                        : "-"}
                    </span>
                    <span>{error?.message || "Valid"}</span>
                  </div>
                );
              })}
            </div>
            {preview.errors.length > 0 && (
              <p className="error" role="alert">
                Fix the CSV errors before importing.
              </p>
            )}
            {preview.warnings.length > 0 && (
              <p className="warning-panel">
                {preview.warnings.length} warning
                {preview.warnings.length === 1 ? "" : "s"} found.
              </p>
            )}
            <div className="dialog-actions">
              <button
                className="primary"
                type="button"
                disabled={!preview.ready || commitImport.isPending || !online}
                onClick={() => commitImport.mutate()}
              >
                {commitImport.isPending
                  ? "Importing..."
                  : `Import ${preview.rows.length} valid row${preview.rows.length === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
        </Modal>
      )}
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
              {!editing.archived_at && <button className="ghost history-back" type="button" onClick={() => setHistoryOpen(false)}>
                ‹ Edit item
              </button>}
              {history.isLoading ? <p className="muted">Loading history...</p> : history.error ? <p className="error" role="alert">Could not load history.</p> : history.data?.entries?.length ? history.data.entries.map((entry, index) => (
                <div className="history-event" key={`${entry.event_type}-${entry.recorded_at}-${index}`}>
                  <span className="history-dot" aria-hidden="true" />
                  <div>
                    <strong>{entry.event_type === "CORRECTION" ? `Correction · ${formatINR(entry.purchase_price_paise ?? 0)}` : `Original purchase · ${formatINR(entry.purchase_price_paise ?? 0)}`}</strong>
                    <small>{entry.event_date} · {formatRecordedAt(entry.recorded_at)}</small>
                    {entry.purchase_date && <small>Purchase: {entry.purchase_date} · {formatINR(entry.purchase_price_paise ?? 0)}</small>}
                    {entry.previous_purchase_date && <small>Previous: {entry.previous_purchase_date} · {formatINR(entry.previous_purchase_price_paise ?? 0)}</small>}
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
                if (!correctionConfirm && (date !== editing.purchase_date || toPaise(price) !== editing.purchase_price_paise)) {
                  setCorrectionConfirm(true);
                  return;
                }
                update.mutate();
              }}
            >
              <label>Item code<input value={code} onChange={(e) => setCode(e.target.value.replace(/\s/g, ""))} required /></label>
              <label>Purchase date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
              <label>Purchase price<input type="text" inputMode="numeric" pattern="[0-9]*" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9]/g, ""))} required /></label>
              {correctionConfirm && <p className="warning-panel" role="status"><AlertCircle size={16} /><span><strong>Historical correction</strong><br />This may affect an earlier report. The original purchase record will be preserved.</span></p>}
              {archiveConfirm && <p className="warning-panel" role="alert"><strong>Archive this entry?</strong><br />It will leave active inventory and reports, while its history remains preserved.</p>}
              {update.error && <p className="error" role="alert">{(update.error as Error).message}</p>}
              {editing.current_status === "SOLD" && <div className="dialog-actions"><button className="secondary" type="button" disabled={!online} onClick={() => { setSelected(editing); setEditing(null); setAction("return"); }}>Mark returned</button><button className="danger" type="button" disabled={!online} onClick={() => { setSelected(editing); setEditing(null); setAction("reverse"); }}>Reverse sale</button></div>}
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
                className="secondary"
                disabled={!online}
                onClick={() => setAction("return")}
              >
                Mark returned
              </button>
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
                Reason{action === "reverse" && " (required)"}
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  required={action === "reverse"}
                  rows={3}
                />
              </label>
              <div className="dialog-actions">
                <button
                  className="primary"
                  disabled={
                    change.isPending || (action === "reverse" && !reason.trim())
                  }
                  onClick={() => change.mutate()}
                >
                  {change.isPending
                    ? "Saving..."
                    : action === "return"
                      ? "Confirm return"
                      : "Confirm reversal"}
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}

import { FormEvent, useState } from "react";
import { AlertCircle } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "../lib/api";
import { formatINR, toPaise } from "../lib/currency-display";
import { indiaBusinessDate } from "../lib/business-date";
import { BusyButton, EmptyState, ErrorState, Modal, Page, SkeletonBlock } from "../components/app-ui";

type Sale = { id: string; sale_date: string; amount_paise: number; version?: number; deleted_at?: string | null };
type Expense = { id: string; expense_date: string; category: string; description: string; amount_paise: number; version: number; deleted_at?: string | null };
type HistoryEntry = { action: string; recorded_at: string; old_values: Record<string, unknown>; new_values: Record<string, unknown> };
type HistoryResponse = { entity_id: string; entries: HistoryEntry[] };

function historyLabel(key: string) { return key.replaceAll("_", " ").replace(/\b\w/g, (value) => value.toUpperCase()); }
function historyValue(key: string, value: unknown) { if (value == null) return "—"; return key.endsWith("_paise") ? formatINR(Number(value)) : String(value); }
function HistoryView({ data, isLoading, error }: { data?: HistoryResponse; isLoading: boolean; error: unknown }) {
  if (isLoading) return <p className="muted">Loading history...</p>;
  if (error) return <p className="error" role="alert">Could not load history.</p>;
  if (!data?.entries.length) return <p className="muted">No history recorded.</p>;
  return <div className="history-view">{data.entries.map((entry, index) => { const keys = Array.from(new Set([...Object.keys(entry.old_values), ...Object.keys(entry.new_values)])).filter((key) => entry.old_values[key] !== entry.new_values[key]); return <div className="history-event" key={`${entry.action}-${entry.recorded_at}-${index}`}><span className="history-dot" aria-hidden="true" /><div><strong>{entry.action.replaceAll("_", " ")}</strong><small>{new Date(entry.recorded_at).toLocaleString()}</small>{keys.map((key) => <small key={key}>{historyLabel(key)}: {historyValue(key, entry.old_values[key])} → {historyValue(key, entry.new_values[key])}</small>)}</div></div>; })}</div>;
}

export function Entries({ online }: { online: boolean }) {
  const [tab, setTab] = useState<"sales" | "expenses">("sales");
  const [date, setDate] = useState(indiaBusinessDate);
  const [salesMonth, setSalesMonth] = useState(indiaBusinessDate().slice(0, 7));
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("Miscellaneous");
  const [description, setDescription] = useState("");
  const [editSale, setEditSale] = useState<Sale | null>(null);
  const [editExpense, setEditExpense] = useState<Expense | null>(null);
  const [salesArchived, setSalesArchived] = useState(false);
  const [expensesArchived, setExpensesArchived] = useState(false);
  const [saleHistoryOpen, setSaleHistoryOpen] = useState(false);
  const [expenseHistoryOpen, setExpenseHistoryOpen] = useState(false);
  const [confirmDeleteSale, setConfirmDeleteSale] = useState(false);
  const [confirmDeleteExpense, setConfirmDeleteExpense] = useState(false);
  const queryClient = useQueryClient();
  const sales = useQuery({ queryKey: ["sales", salesMonth, salesArchived], queryFn: () => api<Sale[]>(`/api/v1/sales?month=${salesMonth}&archived=${salesArchived}`), enabled: tab === "sales" });
  const expenses = useQuery({ queryKey: ["expenses", expensesArchived], queryFn: () => api<Expense[]>(`/api/v1/expenses?archived=${expensesArchived}`), enabled: tab === "expenses" });
  const saleHistory = useQuery({ queryKey: ["sales-history", editSale?.id], queryFn: () => api<HistoryResponse>(`/api/v1/sales/${editSale!.id}/history`), enabled: Boolean(editSale && saleHistoryOpen && online) });
  const expenseHistory = useQuery({ queryKey: ["expense-history", editExpense?.id], queryFn: () => api<HistoryResponse>(`/api/v1/expenses/${editExpense!.id}/history`), enabled: Boolean(editExpense && expenseHistoryOpen && online) });

  const save = useMutation({
    mutationFn: ({ entryTab, entryDate }: { entryTab: "sales" | "expenses"; entryDate: string }) => entryTab === "sales"
      ? api("/api/v1/sales", { method: "POST", body: JSON.stringify({ sale_date: entryDate, amount_paise: toPaise(amount) }) })
      : api("/api/v1/expenses", { method: "POST", body: JSON.stringify({ expense_date: entryDate, category, description, amount_paise: toPaise(amount) }) }),
    onSuccess: (_data, variables) => { if (variables.entryTab === "sales") setSalesMonth(variables.entryDate.slice(0, 7)); setAmount(""); setDescription(""); queryClient.invalidateQueries(); toast.success("Saved"); },
  });
  const updateSale = useMutation({
    mutationFn: () => api(`/api/v1/sales/${editSale!.id}`, { method: "PATCH", body: JSON.stringify({ sale_date: editSale!.sale_date, amount_paise: toPaise(amount), expected_version: editSale!.version }) }),
    onSuccess: () => { setEditSale(null); setSaleHistoryOpen(false); setAmount(""); queryClient.invalidateQueries(); toast.success("Sales updated"); },
  });
  const deleteSale = useMutation({
    mutationFn: () => api(`/api/v1/sales/${editSale!.id}?expected_version=${editSale!.version}`, { method: "DELETE" }),
    onSuccess: () => { setEditSale(null); setConfirmDeleteSale(false); queryClient.invalidateQueries(); toast.success("Sales record deleted"); },
  });
  const updateExpense = useMutation({
    mutationFn: () => api(`/api/v1/expenses/${editExpense!.id}`, { method: "PATCH", body: JSON.stringify({ expense_date: date, category, description, amount_paise: toPaise(amount), expected_version: editExpense!.version }) }),
    onSuccess: () => { setEditExpense(null); setExpenseHistoryOpen(false); queryClient.invalidateQueries(); toast.success("Expense updated"); },
  });
  const deleteExpense = useMutation({
    mutationFn: () => api(`/api/v1/expenses/${editExpense!.id}?expected_version=${editExpense!.version}`, { method: "DELETE" }),
    onSuccess: () => { setEditExpense(null); setConfirmDeleteExpense(false); queryClient.invalidateQueries(); toast.success("Expense deleted"); },
  });
  const submit = (event: FormEvent) => { event.preventDefault(); if (!online) return toast.error("You are offline"); save.mutate({ entryTab: tab, entryDate: date }); };
  const openSale = (sale: Sale) => { setEditSale(sale); setSaleHistoryOpen(Boolean(sale.deleted_at)); setConfirmDeleteSale(false); setAmount(String(Math.round(sale.amount_paise / 100))); };
  const openExpense = (expense: Expense) => { setEditExpense(expense); setExpenseHistoryOpen(Boolean(expense.deleted_at)); setConfirmDeleteExpense(false); setDate(expense.expense_date); setCategory(expense.category); setDescription(expense.description); setAmount(String(Math.round(expense.amount_paise / 100))); };

  return <Page title="Entries">
    <div className="tabs" role="tablist">
      {([["sales", "Sales"], ["expenses", "Expenses"]] as const).map(([value, label]) => <button key={value} className={`tab ${tab === value ? "active" : ""}`} role="tab" aria-selected={tab === value} onClick={() => setTab(value)} type="button">{label}</button>)}
    </div>
    <div className="entries-workspace">
    <form className="card form entries-entry" onSubmit={submit}>
      <h2>{tab === "sales" ? "Record daily sales" : "Record expense"}</h2>
      <label>Date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} required /></label>
      {tab === "expenses" && <><label>Category<input value={category} onChange={(event) => setCategory(event.target.value)} required /></label><label>Description<input value={description} onChange={(event) => setDescription(event.target.value)} required /></label></>}
      <label>{tab === "sales" ? "Total sales amount" : "Amount"}<input inputMode="numeric" placeholder="0" value={amount} onChange={(event) => setAmount(event.target.value)} required /></label>
      {save.error && <p className="error" role="alert"><AlertCircle size={16} />{(save.error as Error).message}</p>}
      <BusyButton className="primary" type="submit" busy={save.isPending} disabled={!online}>Save {tab === "sales" ? "sales" : "expense"}</BusyButton>
    </form>
    <div className="entries-results">
    <div className="entries-filters">
      {tab === "sales" && <label className="entries-filter-month">Month<input type="month" value={salesMonth} onChange={(event) => setSalesMonth(event.target.value)} /></label>}
      {tab === "sales" && <label className="entries-filter-view">View<select value={salesArchived ? "archived" : "active"} onChange={(event) => setSalesArchived(event.target.value === "archived")}><option value="active">Active sales</option><option value="archived">Archived sales</option></select></label>}
      {tab === "expenses" && <label className="entries-filter-view">View<select value={expensesArchived ? "archived" : "active"} onChange={(event) => setExpensesArchived(event.target.value === "archived")}><option value="active">Active expenses</option><option value="archived">Archived expenses</option></select></label>}
    </div>
    <section className="card"><h2>{tab === "sales" ? `Sales for ${salesMonth}` : "Expenses"}</h2>
      {tab === "sales" && (sales.isLoading ? <SkeletonBlock /> : sales.error ? <ErrorState message="Could not load sales." onRetry={() => sales.refetch()} /> : sales.data?.length ? sales.data.map((item) => <button className="list-row list-button" key={item.id} onClick={() => openSale(item)}><span>{item.sale_date}</span><strong>{formatINR(item.amount_paise)}</strong></button>) : <EmptyState text="No sales recorded for this month." />)}
      {tab === "expenses" && (expenses.isLoading ? <SkeletonBlock /> : expenses.error ? <ErrorState message="Could not load expenses." onRetry={() => expenses.refetch()} /> : expenses.data?.length ? expenses.data.map((item) => <button className="list-row list-button" key={item.id} onClick={() => openExpense(item)}><div><strong>{item.description}</strong><small>{item.expense_date} - {item.category}</small></div><strong>{formatINR(item.amount_paise)}</strong></button>) : <EmptyState text="No expenses recorded." />)}
    </section>
    </div>
    </div>
    {editExpense && <Modal title={expenseHistoryOpen ? "History" : "Edit expense"} description={editExpense.description} onClose={() => { setEditExpense(null); setExpenseHistoryOpen(false); }}>
      {expenseHistoryOpen ? <div className="history-view">{!editExpense.deleted_at && <button className="ghost history-back" type="button" onClick={() => setExpenseHistoryOpen(false)}>‹ Edit expense</button>}<HistoryView {...expenseHistory} /></div> : <form className="form" onSubmit={(event) => { event.preventDefault(); if (online) updateExpense.mutate(); }}><label>Date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} required /></label><label>Category<input value={category} onChange={(event) => setCategory(event.target.value)} required /></label><label>Description<input value={description} onChange={(event) => setDescription(event.target.value)} required /></label><label>Amount<input inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value)} required /></label>{updateExpense.error && <p className="error" role="alert">{(updateExpense.error as Error).message}</p>}<div className="dialog-actions entries-dialog-actions"><button className="secondary" type="button" onClick={() => setExpenseHistoryOpen(true)} disabled={!online}>History</button>{confirmDeleteExpense ? <button className="danger" type="button" onClick={() => deleteExpense.mutate()} disabled={!online || deleteExpense.isPending}>Confirm delete</button> : <button className="danger" type="button" onClick={() => setConfirmDeleteExpense(true)} disabled={!online}>Delete</button>}<BusyButton className="primary" type="submit" busy={updateExpense.isPending} disabled={!online}>Save changes</BusyButton></div></form>}
    </Modal>}
    {editSale && <Modal title={saleHistoryOpen ? "History" : "Edit daily sales"} description={`Sales recorded for ${editSale.sale_date}.`} onClose={() => { setEditSale(null); setSaleHistoryOpen(false); }}>
      {saleHistoryOpen ? <div className="history-view">{!editSale.deleted_at && <button className="ghost history-back" type="button" onClick={() => setSaleHistoryOpen(false)}>‹ Edit sale</button>}<HistoryView {...saleHistory} /></div> : <form className="form" onSubmit={(event) => { event.preventDefault(); if (online) updateSale.mutate(); }}><label>Date<input type="date" value={editSale.sale_date} onChange={(event) => setEditSale({ ...editSale, sale_date: event.target.value })} required /></label><label>Total sales amount<input inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value)} required /></label>{updateSale.error && <p className="error" role="alert">{(updateSale.error as Error).message}</p>}<div className="dialog-actions entries-dialog-actions"><button className="secondary" type="button" onClick={() => setSaleHistoryOpen(true)} disabled={!online}>History</button>{confirmDeleteSale ? <button className="danger" type="button" onClick={() => deleteSale.mutate()} disabled={!online || deleteSale.isPending}>Confirm delete</button> : <button className="danger" type="button" onClick={() => setConfirmDeleteSale(true)} disabled={!online}>Delete</button>}<BusyButton className="primary" type="submit" busy={updateSale.isPending} disabled={!online}>Save changes</BusyButton></div></form>}
    </Modal>}
  </Page>;
}

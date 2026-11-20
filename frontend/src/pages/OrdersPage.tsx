import * as React from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Search } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatDateWIB, formatRupiah } from "@/lib/utils/format";
import { Badge } from "@/components/ui/card";

interface OrderRow {
  id: string;
  code: string;
  status: string;
  deadline: string;
  totalAmount: number;
  remainingAmount: number;
  totalQty: number;
  doneQty: number;
  progressPct: number;
  nearDeadline: boolean;
  customer: { name: string };
}

const STATUS_BADGE: Record<string, "neutral" | "accent" | "warning" | "success" | "danger"> = {
  BARU: "neutral",
  DESAIN: "accent",
  PROSES: "warning",
  QC: "accent",
  SELESAI: "success",
  DIAMBIL: "success",
  BATAL: "danger",
};

export function OrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const status = searchParams.get("status") || "ALL";
  const q = searchParams.get("q") || "";

  const [queryInput, setQueryInput] = React.useState(q);
  const [statusInput, setStatusInput] = React.useState(status);
  const [orders, setOrders] = React.useState<OrderRow[]>([]);

  React.useEffect(() => {
    setQueryInput(q);
    setStatusInput(status);
    const params = new URLSearchParams();
    if (status && status !== "ALL") params.set("status", status);
    if (q) params.set("q", q);
    const qs = params.toString() ? `?${params.toString()}` : "";
    void (async () => {
      const res = await apiFetch<{ orders: OrderRow[] }>(`/api/orders${qs}`);
      if (res.ok) setOrders(res.data.orders);
    })();
  }, [status, q]);

  function handleFilter(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (queryInput.trim()) next.q = queryInput.trim();
    if (statusInput && statusInput !== "ALL") next.status = statusInput;
    setSearchParams(next);
  }

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-medium tracking-[-0.01em] text-ink">Daftar Pesanan</h1>
      <form onSubmit={handleFilter} className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={queryInput}
          onChange={(e) => setQueryInput(e.target.value)}
          placeholder="Cari kode NCV- atau nama pelanggan..."
          className="h-10 w-full sm:w-72 rounded-lg border border-line bg-card px-3.5 text-sm text-ink placeholder:text-muted/70"
        />
        <select
          value={statusInput}
          onChange={(e) => setStatusInput(e.target.value)}
          className="h-10 rounded-lg border border-line bg-card px-3.5 text-sm text-ink"
        >
          <option value="ALL">Semua Status</option>
          <option value="BARU">BARU</option>
          <option value="DESAIN">DESAIN</option>
          <option value="PROSES">PROSES</option>
          <option value="QC">QC</option>
          <option value="SELESAI">SELESAI</option>
          <option value="DIAMBIL">DIAMBIL</option>
          <option value="BATAL">BATAL</option>
        </select>
        <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-4 h-10 text-sm font-medium text-ink hover:bg-soft cursor-pointer">
          <Search className="h-4 w-4" />
          Filter
        </button>
      </form>

      {orders.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line bg-card p-8 text-center text-sm text-muted">
          Belum ada pesanan yang sesuai filter.
        </div>
      ) : (
        <>
          {/* Mobile Card View */}
          <div className="space-y-3 md:hidden">
            {orders.map((o) => (
              <Link
                key={o.id}
                to={`/pesanan/${o.id}`}
                className="block rounded-xl border border-line bg-card p-4 space-y-2.5 active:bg-soft/60"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-medium text-brand">{o.code}</span>
                  <div className="flex items-center gap-1.5">
                    <Badge variant={STATUS_BADGE[o.status] ?? "neutral"}>{o.status}</Badge>
                    {o.nearDeadline ? <Badge variant="danger">Dekat</Badge> : null}
                  </div>
                </div>
                <div>
                  <p className="text-sm font-medium text-ink">{o.customer.name}</p>
                  <p className="text-xs text-muted font-mono">
                    {o.totalQty} pcs • Deadline {formatDateWIB(o.deadline)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="h-1.5 flex-1 rounded-full bg-soft overflow-hidden">
                    <div className="h-full rounded-full bg-brand" style={{ width: `${o.progressPct}%` }} />
                  </div>
                  <span className="font-mono text-xs text-sec tabular-nums">
                    {o.doneQty}/{o.totalQty} ({o.progressPct}%)
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-line pt-2 font-mono text-xs">
                  <span className="text-ink font-medium">{formatRupiah(o.totalAmount)}</span>
                  <span className={o.remainingAmount > 0 ? "text-amber-600" : "text-emerald-600"}>
                    {o.remainingAmount > 0 ? `Sisa ${formatRupiah(o.remainingAmount)}` : "Lunas"}
                  </span>
                </div>
              </Link>
            ))}
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto rounded-xl border border-line bg-card">
            <table className="w-full text-left text-sm tabular-nums">
            <thead className="border-b border-line text-xs font-medium text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Kode</th>
                <th className="px-4 py-3 font-medium">Pelanggan</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Progres</th>
                <th className="px-4 py-3 font-medium">Deadline</th>
                <th className="px-4 py-3 font-medium">Tagihan / Sisa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {orders.map((o) => (
                <tr key={o.id} className="hover:bg-soft/60">
                  <td className="px-4 py-3 font-mono font-semibold">
                    <Link to={`/pesanan/${o.id}`} className="text-brand hover:underline">{o.code}</Link>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-ink">{o.customer.name}</div>
                    <div className="font-mono text-xs text-muted">{o.totalQty} pcs</div>
                  </td>
                  <td className="px-4 py-3"><Badge variant={STATUS_BADGE[o.status] ?? "neutral"}>{o.status}</Badge></td>
                  <td className="px-4 py-3">
                    <div className="font-mono text-xs text-ink">{o.doneQty}/{o.totalQty} ({o.progressPct}%)</div>
                    <div className="mt-1.5 h-1.5 w-24 rounded-full bg-soft overflow-hidden">
                      <div className="h-full rounded-full bg-brand" style={{ width: `${o.progressPct}%` }} />
                    </div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className={o.nearDeadline ? "font-semibold text-red-600" : "text-muted"}>{formatDateWIB(o.deadline)}</span>
                    {o.nearDeadline ? <Badge variant="danger" className="ml-1.5">Dekat</Badge> : null}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">
                    <div className="font-semibold text-ink">{formatRupiah(o.totalAmount)}</div>
                    <div className={o.remainingAmount > 0 ? "text-amber-600" : "text-emerald-600"}>
                      {o.remainingAmount > 0 ? `Sisa ${formatRupiah(o.remainingAmount)}` : "Lunas"}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

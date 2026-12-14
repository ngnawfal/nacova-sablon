import * as React from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatDateWIB, formatNumberID, formatRupiah } from "@/lib/utils/format";
import { Alert } from "@/components/ui/card";

interface DashboardSummary {
  canSeeFinance: boolean;
  revenue: {
    monthly: number;
    delta: number;
    methods: Array<{ method: string; value: number; pct: number }>;
  };
  completion: { pct: number; delta: number; total: number };
  target: { done: number; total: number };
  attendance: { present: number; late: number; total: number; pct: number };
  counts: { activeOrders: number; nearDeadline: number; lowStock: number };
  activeOrders: Array<{
    id: string;
    code: string;
    customerName: string;
    status: string;
    deadline: string;
    totalAmount: number;
    progressPct: number;
  }>;
  lowStockItems: Array<{
    id: string;
    name: string;
    unit: string;
    currentStock: number;
    minStock: number;
  }>;
  cash: { today: number; yesterday: number; unpaid: number };
  outputByDay: Array<{ iso: string; label: string; value: number }>;
}

const STATUS_DOT: Record<string, string> = {
  BARU: "bg-muted",
  DESAIN: "bg-brand",
  PROSES: "bg-amber-600",
  QC: "bg-sky-600",
  SELESAI: "bg-emerald-600",
};

export function DashboardPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const forbidden = searchParams.get("forbidden") === "1";

  const [summary, setSummary] = React.useState<DashboardSummary | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    void (async () => {
      const res = await apiFetch<DashboardSummary>("/api/reports/dashboard");
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSummary(res.data);
    })();
  }, []);

  if (error) return <Alert variant="error">{error}</Alert>;
  if (!summary || !user) {
    return <div className="py-12 text-center text-sm text-muted">Memuat ringkasan workshop</div>;
  }

  const s = summary;
  const now = new Date();
  const monthName = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    month: "long",
  }).format(now);
  const yearLabel = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
  }).format(now);

  const remainingTarget = Math.max(0, s.target.total - s.target.done);
  const chartData = s.outputByDay.map((d) => ({
    day: d.iso.slice(5),
    output: d.value,
  }));

  return (
    <div className="space-y-6">
      {forbidden ? (
        <Alert variant="error">
          Akses ditolak: role {user.role} tidak memiliki izin ke halaman tersebut.
        </Alert>
      ) : null}

      {/* Period Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[28px] leading-[1.15] tracking-[-0.02em] font-medium text-ink">
          {monthName} <span className="text-muted font-normal">{yearLabel}</span>
        </h2>
        {s.canSeeFinance ? (
          <Link to="/laporan" className="text-xs sm:text-sm text-sec hover:text-ink transition-colors duration-150">
            Lihat laporan bulanan →
          </Link>
        ) : null}
      </div>

      {/* Row 1: 4 Clean Stat Cards — 2x2 on mobile, 4-col on desktop */}
      <section className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <div className="rounded-xl border border-line bg-card p-4 sm:p-5">
          <p className="text-xs text-muted truncate">
            {s.canSeeFinance ? "Pemasukan bulan ini" : "Pesanan aktif saya"}
          </p>
          <p className="mt-2 text-lg sm:text-[28px] leading-none font-medium tabular-nums text-ink truncate">
            {s.canSeeFinance ? formatRupiah(s.revenue.monthly) : `${s.counts.activeOrders} batch`}
          </p>
          <p className="mt-2 text-[11px] sm:text-xs text-muted">
            {s.canSeeFinance ? (
              <>
                <span className={s.revenue.delta >= 0 ? "text-emerald-700" : "text-red-700"}>
                  {s.revenue.delta >= 0 ? "+" : ""}
                  {formatRupiah(s.revenue.delta)}
                </span>{" "}
                vs bln lalu
              </>
            ) : (
              `${s.counts.nearDeadline} mendekati deadline`
            )}
          </p>
        </div>

        <div className="rounded-xl border border-line bg-card p-4 sm:p-5">
          <p className="text-xs text-muted truncate">Target produksi aktif</p>
          <p className="mt-2 text-lg sm:text-[28px] leading-none font-medium tabular-nums text-ink">
            {formatNumberID(s.target.done)}
            <span className="text-xs sm:text-base font-normal text-muted"> / {formatNumberID(s.target.total)}</span>
          </p>
          <p className="mt-2 text-[11px] sm:text-xs text-muted truncate">
            {formatNumberID(remainingTarget)} pcs tersisa
          </p>
        </div>

        <div className="rounded-xl border border-line bg-card p-4 sm:p-5">
          <p className="text-xs text-muted truncate">
            {s.canSeeFinance ? "Sisa piutang" : "Kehadiran hari ini"}
          </p>
          <p className="mt-2 text-lg sm:text-[28px] leading-none font-medium tabular-nums text-ink truncate">
            {s.canSeeFinance
              ? formatRupiah(s.cash.unpaid)
              : `${s.attendance.present + s.attendance.late} / ${s.attendance.total}`}
          </p>
          <p className="mt-2 text-[11px] sm:text-xs text-muted truncate">
            {s.canSeeFinance
              ? `${s.counts.activeOrders} pesanan aktif`
              : `${s.attendance.late} terlambat hari ini`}
          </p>
        </div>

        <div className="rounded-xl border border-line bg-card p-4 sm:p-5">
          <p className="text-xs text-muted truncate">Bahan perlu restok</p>
          <p className="mt-2 text-lg sm:text-[28px] leading-none font-medium tabular-nums text-ink">
            {String(s.counts.lowStock).padStart(2, "0")}
          </p>
          <p className="mt-2 text-[11px] sm:text-xs text-muted truncate">
            {s.counts.nearDeadline} deadline ≤ 2 hari
          </p>
        </div>
      </section>

      {/* Row 2: One Big Main Chart (8 cols) + Narrow Ranked List (4 cols) */}
      <section className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8 rounded-xl border border-line bg-card p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
            <div>
              <p className="text-xs text-muted">Output sablon 7 hari terakhir</p>
              <p className="mt-1 text-xl font-medium tabular-nums text-ink">
                {formatNumberID(s.outputByDay.reduce((sum, d) => sum + d.value, 0))} pcs selesai
              </p>
            </div>
            <Link to="/produksi" className="text-xs text-sec hover:text-ink">
              Catat output →
            </Link>
          </div>

          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 22, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="nacovaOutputWash" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#b84a1e" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#b84a1e" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(31,27,22,0.08)" vertical={false} />
                <XAxis
                  dataKey="day"
                  tick={{ fontSize: 11, fill: "#7b7266", fontFamily: "JetBrains Mono, monospace" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: "#7b7266", fontFamily: "JetBrains Mono, monospace" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#fdfbf7",
                    border: "1px solid rgba(31,27,22,0.12)",
                    borderRadius: "8px",
                    fontSize: "12px",
                    color: "#1f1b16",
                    boxShadow: "0 8px 24px rgba(31,27,22,0.06)",
                  }}
                  formatter={(v) => [`${v} pcs`, "Output"]}
                />
                <Area
                  type="monotone"
                  dataKey="output"
                  stroke="#b84a1e"
                  strokeWidth={2}
                  fill="url(#nacovaOutputWash)"
                  isAnimationActive={false}
                  activeDot={{ r: 4, fill: "#b84a1e", stroke: "#fdfbf7", strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Narrow Right Panel: Ranked list (never a second chart of same size) */}
        <div className="lg:col-span-4 rounded-xl border border-line bg-card p-5 flex flex-col justify-between space-y-5">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-medium text-ink">
                {s.canSeeFinance ? "Metode pembayaran" : "Stok perlu restok"}
              </h3>
              <Link
                to={s.canSeeFinance ? "/laporan" : "/stok"}
                className="text-xs text-muted hover:text-ink"
              >
                Detail →
              </Link>
            </div>

            {s.canSeeFinance ? (
              <div className="space-y-3">
                {s.revenue.methods.map((m, idx) => (
                  <div key={m.method} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-sec">{m.method}</span>
                      <span className="font-mono text-ink tabular-nums">
                        {formatRupiah(m.value)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-soft overflow-hidden">
                      <div
                        className={`h-full rounded-full ${idx === 0 ? "bg-brand" : "bg-muted/50"}`}
                        style={{ width: `${Math.max(m.pct, m.value > 0 ? 4 : 0)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2.5">
                {s.lowStockItems.length === 0 ? (
                  <p className="text-xs text-muted">Semua bahan di atas stok minimum.</p>
                ) : (
                  s.lowStockItems.map((m) => (
                    <Link
                      key={m.id}
                      to={`/stok/${m.id}`}
                      className="flex items-center justify-between py-1.5 text-xs hover:text-brand"
                    >
                      <span className="text-ink truncate pr-2">{m.name}</span>
                      <span className="font-mono text-red-700 shrink-0">
                        {formatNumberID(m.currentStock)} {m.unit}
                      </span>
                    </Link>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="border-t border-line pt-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted">Stok menipis</span>
              <Link to="/stok" className="text-sec hover:text-ink">
                Buka gudang →
              </Link>
            </div>
            {s.lowStockItems.length === 0 ? (
              <p className="text-xs text-muted">Stok bahan aman</p>
            ) : (
              <div className="space-y-1.5">
                {s.lowStockItems.slice(0, 3).map((m) => (
                  <div key={m.id} className="flex items-center justify-between text-xs">
                    <Link to={`/stok/${m.id}`} className="text-sec hover:text-ink truncate pr-2">
                      {m.name}
                    </Link>
                    <span className="font-mono text-ink tabular-nums shrink-0">
                      {formatNumberID(m.currentStock)} / {formatNumberID(m.minStock)} {m.unit}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Row 3: Active Orders Table */}
      <section className="rounded-xl border border-line bg-card p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-medium text-ink">Pesanan aktif</h3>
          <Link
            to={s.canSeeFinance ? "/pesanan" : "/produksi"}
            className="text-xs text-muted hover:text-ink"
          >
            Lihat semua →
          </Link>
        </div>

        {s.activeOrders.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">Belum ada pesanan aktif.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs text-muted">
                <tr>
                  <th className="pb-2.5 pr-4 font-normal">Kode</th>
                  <th className="pb-2.5 pr-4 font-normal">Pelanggan</th>
                  <th className="pb-2.5 pr-4 font-normal">Deadline</th>
                  <th className="pb-2.5 pr-4 font-normal">Progres</th>
                  <th className="pb-2.5 pr-4 font-normal">Status</th>
                  <th className="pb-2.5 text-right font-normal">
                    {s.canSeeFinance ? "Tagihan" : "Aksi"}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {s.activeOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-soft/50 transition-colors duration-150">
                    <td className="py-3 pr-4 font-mono text-xs font-medium text-ink">
                      <Link
                        to={s.canSeeFinance ? `/pesanan/${o.id}` : "/produksi"}
                        className="hover:text-brand"
                      >
                        {o.code}
                      </Link>
                    </td>
                    <td className="py-3 pr-4 text-ink">{o.customerName}</td>
                    <td className="py-3 pr-4 font-mono text-xs text-muted whitespace-nowrap">
                      {formatDateWIB(o.deadline)}
                    </td>
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 rounded-full bg-soft overflow-hidden">
                          <div className="h-full rounded-full bg-brand" style={{ width: `${o.progressPct}%` }} />
                        </div>
                        <span className="font-mono text-xs text-sec tabular-nums">{o.progressPct}%</span>
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      <span className="inline-flex items-center gap-1.5 text-xs text-ink">
                        <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[o.status] ?? "bg-muted"}`} />
                        {o.status}
                      </span>
                    </td>
                    <td className="py-3 text-right font-mono text-xs text-ink tabular-nums">
                      {s.canSeeFinance ? formatRupiah(o.totalAmount) : (
                        <Link to="/produksi" className="text-brand hover:underline">Input</Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

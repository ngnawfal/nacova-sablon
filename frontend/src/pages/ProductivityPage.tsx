import * as React from "react";
import { useSearchParams } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiFetch } from "@/lib/api";
import { formatNumberID, getJakartaParts } from "@/lib/utils/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

interface ProductivityRow {
  userId: string;
  name: string;
  totalDone: number;
  totalReject: number;
  logsCount: number;
  rejectRatePct: number;
}

export function ProductivityPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const parts = getJakartaParts();
  const defaultFrom = `${parts.year}-${String(parts.month).padStart(2, "0")}-01`;
  const defaultTo = parts.isoDate;

  const fromParam = searchParams.get("from") || defaultFrom;
  const toParam = searchParams.get("to") || defaultTo;

  const [from, setFrom] = React.useState(fromParam);
  const [to, setTo] = React.useState(toParam);
  const [rows, setRows] = React.useState<ProductivityRow[]>([]);

  React.useEffect(() => {
    void (async () => {
      const res = await apiFetch<{ rows: ProductivityRow[] }>(
        `/api/reports/productivity?from=${fromParam}&to=${toParam}`
      );
      if (res.ok) setRows(res.data.rows);
    })();
  }, [fromParam, toParam]);

  function handleFilter(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setSearchParams({ from, to });
  }

  const totalDone = rows.reduce((s, r) => s + r.totalDone, 0);
  const totalReject = rows.reduce((s, r) => s + r.totalReject, 0);
  const avgRejectPct =
    totalDone + totalReject > 0
      ? Math.round((totalReject / (totalDone + totalReject)) * 1000) / 10
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-[-0.01em] text-ink">
            Produktivitas karyawan
          </h1>
        </div>
        <form onSubmit={handleFilter} className="flex flex-wrap items-end gap-2">
          <div>
            <Label htmlFor="from">Dari</Label>
            <Input id="from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="to">Sampai</Label>
            <Input id="to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <Button type="submit" variant="outline">
            Filter
          </Button>
        </form>
      </div>

      {/* Summary numbers */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
        <div className="rounded-xl border border-line bg-card p-3.5 sm:p-5">
          <p className="text-[11px] sm:text-xs text-muted truncate">Output selesai</p>
          <p className="mt-1.5 text-lg sm:text-[28px] leading-none font-medium tabular-nums text-ink">
            {formatNumberID(totalDone)} <span className="text-xs sm:text-base font-normal text-muted">pcs</span>
          </p>
        </div>
        <div className="rounded-xl border border-line bg-card p-3.5 sm:p-5">
          <p className="text-[11px] sm:text-xs text-muted truncate">Total reject</p>
          <p className="mt-1.5 text-lg sm:text-[28px] leading-none font-medium tabular-nums text-ink">
            {formatNumberID(totalReject)} <span className="text-xs sm:text-base font-normal text-muted">pcs</span>
          </p>
        </div>
        <div className="rounded-xl border border-line bg-card p-3.5 sm:p-5">
          <p className="text-[11px] sm:text-xs text-muted truncate">Rasio reject</p>
          <p className="mt-1.5 text-lg sm:text-[28px] leading-none font-medium tabular-nums text-ink">
            {avgRejectPct}%
          </p>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <CardTitle>Perbandingan output dan reject</CardTitle>
          <div className="flex items-center gap-4 text-xs text-sec shrink-0">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="h-2.5 w-2.5 rounded-xs bg-ink shrink-0" />
              Output selesai
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="h-2.5 w-2.5 rounded-xs bg-brand shrink-0" />
              Reject
            </span>
          </div>
        </CardHeader>
        <CardContent className="h-[280px] pt-3">
          {rows.length === 0 ? (
            <div className="h-full flex items-center justify-center text-sm text-muted">
              Belum ada data operator produksi pada rentang ini.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={rows}
                barGap={6}
                margin={{ top: 8, right: 16, left: -16, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(31,27,22,0.08)" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 12, fill: "#5e554a" }}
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
                  cursor={{ fill: "rgba(31,27,22,0.04)" }}
                  contentStyle={{
                    backgroundColor: "#fdfbf7",
                    border: "1px solid rgba(31,27,22,0.12)",
                    borderRadius: "8px",
                    fontSize: "12px",
                    color: "#1f1b16",
                    boxShadow: "0 8px 24px rgba(31,27,22,0.06)",
                  }}
                  formatter={(v, name) => [`${v} pcs`, name]}
                />
                <Bar
                  dataKey="totalDone"
                  name="Output selesai"
                  fill="#1f1b16"
                  maxBarSize={36}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="totalReject"
                  name="Reject"
                  fill="#b84a1e"
                  maxBarSize={36}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      <div className="overflow-x-auto rounded-xl border border-line bg-card">
        <table className="w-full text-left text-sm tabular-nums">
          <thead className="border-b border-line text-xs text-muted">
            <tr>
              <th className="px-4 py-3 font-normal">Karyawan</th>
              <th className="px-4 py-3 font-normal">Jumlah input</th>
              <th className="px-4 py-3 font-normal">Total selesai</th>
              <th className="px-4 py-3 font-normal">Total reject</th>
              <th className="px-4 py-3 text-right font-normal">Rasio reject</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.userId} className="hover:bg-soft/50 transition-colors duration-150">
                <td className="px-4 py-3 font-medium text-ink">{r.name}</td>
                <td className="px-4 py-3 font-mono text-muted">{r.logsCount}</td>
                <td className="px-4 py-3 font-mono text-ink">{r.totalDone} pcs</td>
                <td className="px-4 py-3 font-mono text-brand">{r.totalReject} pcs</td>
                <td className="px-4 py-3 text-right font-mono text-ink">{r.rejectRatePct}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

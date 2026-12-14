import * as React from "react";
import { useSearchParams } from "react-router-dom";
import { Download } from "lucide-react";
import { apiFetch, apiUrl } from "@/lib/api";
import { formatDateWIB, formatNumberID, formatRupiah, getJakartaParts } from "@/lib/utils/format";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface MonthlyReport {
  month: number;
  year: number;
  totalOrders: number;
  totalOrderValue: number;
  totalPaymentsReceived: number;
  orders: Array<{ id: string; code: string; customerName: string; status: string; totalAmount: number; paidAmount: number; createdAt: string }>;
  materialSummary: Array<{ materialId: string; name: string; unit: string; category: string; totalIn: number; totalOut: number }>;
}

export function ReportsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const nowParts = getJakartaParts();
  const month = Number(searchParams.get("month")) || nowParts.month;
  const year = Number(searchParams.get("year")) || nowParts.year;

  const [mInput, setMInput] = React.useState(month);
  const [yInput, setYInput] = React.useState(year);
  const [report, setReport] = React.useState<MonthlyReport | null>(null);

  React.useEffect(() => {
    void (async () => {
      const res = await apiFetch<MonthlyReport>(`/api/reports/monthly?month=${month}&year=${year}`);
      if (res.ok) setReport(res.data);
    })();
  }, [month, year]);

  function handleFilter(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setSearchParams({ month: String(mInput), year: String(yInput) });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-[-0.01em] text-ink">Laporan Omzet &amp; Pemakaian Bahan</h1>
          <p className="text-sm text-muted">Periode {String(month).padStart(2, "0")}/{year}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form onSubmit={handleFilter} className="flex items-center gap-2">
            <select value={mInput} onChange={(e) => setMInput(Number(e.target.value))} className="h-10 rounded-lg border border-line bg-card px-3 text-sm text-ink">
              {Array.from({ length: 12 }, (_, idx) => (<option key={idx + 1} value={idx + 1}>Bulan {idx + 1}</option>))}
            </select>
            <input type="number" value={yInput} onChange={(e) => setYInput(Number(e.target.value))} className="h-10 w-24 rounded-lg border border-line bg-card px-3 text-sm text-ink" />
            <button type="submit" className="h-10 rounded-lg border border-line bg-card px-4 text-sm font-medium text-ink hover:bg-soft cursor-pointer">Tampilkan</button>
          </form>
          <a href={apiUrl(`/api/reports/export/excel?month=${month}&year=${year}`)} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 h-10 text-xs font-medium text-emerald-700 hover:bg-emerald-100">
            <Download className="h-4 w-4" /> Export Excel
          </a>
          <a href={apiUrl(`/api/reports/export/pdf?month=${month}&year=${year}`)} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 h-10 text-xs font-medium text-white hover:bg-brand-hover">
            <Download className="h-4 w-4" /> Export PDF
          </a>
        </div>
      </div>

      {!report ? (
        <div className="py-12 text-center text-sm text-muted">Memuat laporan...</div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Card><CardHeader><CardTitle className="text-xs font-medium text-muted">Total Pesanan</CardTitle></CardHeader><CardContent className="font-mono text-2xl font-medium text-ink">{report.totalOrders}</CardContent></Card>
            <Card><CardHeader><CardTitle className="text-xs font-medium text-muted">Nilai Pesanan (Omzet)</CardTitle></CardHeader><CardContent className="font-mono text-2xl font-medium text-ink">{formatRupiah(report.totalOrderValue)}</CardContent></Card>
            <Card><CardHeader><CardTitle className="text-xs font-medium text-muted">Pembayaran Diterima</CardTitle></CardHeader><CardContent className="font-mono text-2xl font-medium text-emerald-600">{formatRupiah(report.totalPaymentsReceived)}</CardContent></Card>
          </div>

          <Card>
            <CardHeader><CardTitle>Pesanan Periode Ini</CardTitle></CardHeader>
            <CardContent>
              {report.orders.length === 0 ? (
                <p className="text-sm text-muted">Tidak ada pesanan pada periode ini.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm tabular-nums">
                    <thead className="border-b border-line text-xs font-medium text-muted">
                      <tr><th className="py-2 pr-4 font-medium">Kode</th><th className="py-2 pr-4 font-medium">Pelanggan</th><th className="py-2 pr-4 font-medium">Tanggal</th><th className="py-2 pr-4 font-medium">Status</th><th className="py-2 pr-4 font-medium">Total</th><th className="py-2 font-medium">Terbayar</th></tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {report.orders.map((o) => (
                        <tr key={o.id}>
                          <td className="py-2.5 pr-4 font-mono font-semibold text-brand">{o.code}</td>
                          <td className="py-2.5 pr-4 text-ink">{o.customerName}</td>
                          <td className="py-2.5 pr-4 font-mono text-xs text-muted">{formatDateWIB(o.createdAt)}</td>
                          <td className="py-2.5 pr-4"><Badge variant="neutral">{o.status}</Badge></td>
                          <td className="py-2.5 pr-4 font-mono text-ink">{formatRupiah(o.totalAmount)}</td>
                          <td className="py-2.5 font-mono text-emerald-600">{formatRupiah(o.paidAmount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Rekap Mutasi Bahan Periode Ini</CardTitle></CardHeader>
            <CardContent>
              {report.materialSummary.length === 0 ? (
                <p className="text-sm text-muted">Tidak ada mutasi bahan pada periode ini.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm tabular-nums">
                    <thead className="border-b border-line text-xs font-medium text-muted">
                      <tr><th className="py-2 pr-4 font-medium">Bahan</th><th className="py-2 pr-4 font-medium">Kategori</th><th className="py-2 pr-4 font-medium">Masuk (IN)</th><th className="py-2 font-medium">Keluar (OUT)</th></tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {report.materialSummary.map((m) => (
                        <tr key={m.materialId}>
                          <td className="py-2.5 pr-4 font-medium text-ink">{m.name}</td>
                          <td className="py-2.5 pr-4 text-muted">{m.category}</td>
                          <td className="py-2.5 pr-4 font-mono text-emerald-600">+{formatNumberID(m.totalIn)} {m.unit}</td>
                          <td className="py-2.5 font-mono text-red-600">-{formatNumberID(m.totalOut)} {m.unit}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

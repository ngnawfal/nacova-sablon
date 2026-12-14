import * as React from "react";
import { CalendarCheck2, DatabaseBackup, Download, FileSpreadsheet, Trash2 } from "lucide-react";
import { apiFetch, apiUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatDateTimeWIB } from "@/lib/utils/format";
import { Alert, Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

interface BackupRow {
  id: string;
  fileName: string;
  periodKey: string;
  kind: "MANUAL" | "MONTHLY_AUTO";
  sizeBytes: number;
  checksum: string;
  recordCounts: Record<string, number>;
  createdAt: string;
  createdByName: string;
}

export function BackupPage() {
  const { user } = useAuth();
  const [currentPeriodKey, setCurrentPeriodKey] = React.useState("");
  const [backups, setBackups] = React.useState<BackupRow[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ type: "success" | "error"; text: string } | null>(null);

  const load = React.useCallback(async (announceAuto = false) => {
    const res = await apiFetch<{
      currentPeriodKey: string;
      autoCreatedNow: boolean;
      backups: BackupRow[];
    }>("/api/backup");
    if (res.ok) {
      setCurrentPeriodKey(res.data.currentPeriodKey);
      setBackups(res.data.backups);
      if (announceAuto && res.data.autoCreatedNow) {
        setFeedback({
          type: "success",
          text: `Backup rutin bulan ${res.data.currentPeriodKey} otomatis dibuat dan tersimpan.`,
        });
      }
    }
  }, []);

  React.useEffect(() => {
    void load(true);
  }, [load]);

  const hasCurrentMonthly = backups.some(
    (b) => b.periodKey === currentPeriodKey && b.kind === "MONTHLY_AUTO"
  );

  async function handleManualBackup() {
    setFeedback(null);
    setBusy(true);
    const res = await apiFetch<{ message?: string }>("/api/backup/manual", { method: "POST" });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error });
      return;
    }
    setFeedback({ type: "success", text: res.data.message ?? "Backup berhasil dibuat." });
    await load(false);
  }

  async function handleDelete(b: BackupRow) {
    if (!window.confirm(`Hapus arsip backup ${b.fileName}?`)) return;
    setFeedback(null);
    const res = await apiFetch<{ message?: string }>(`/api/backup/${b.id}`, { method: "DELETE" });
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error });
      return;
    }
    setFeedback({ type: "success", text: res.data.message ?? "Backup dihapus." });
    await load(false);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium tracking-[-0.01em] text-ink">
            Backup Semua Data &amp; Rutin Bulanan
          </h1>
        </div>

        <div className="flex flex-wrap gap-2">
          <a href={apiUrl("/api/backup/excel")} className="inline-flex items-center gap-2 rounded-lg border border-line bg-card px-4 h-10 text-sm font-medium text-ink hover:bg-soft">
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            Export Excel All Tables
          </a>
          <Button onClick={handleManualBackup} disabled={busy}>
            <DatabaseBackup className="h-4 w-4" />
            {busy ? "Membuat Backup..." : "Backup Semua Sekarang"}
          </Button>
        </div>
      </div>

      {feedback ? (
        <Alert variant={feedback.type === "error" ? "error" : "success"}>{feedback.text}</Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader><CardTitle className="text-xs font-medium text-muted">Status Rutin Bulan Ini</CardTitle></CardHeader>
          <CardContent className="flex items-center justify-between">
            <div>
              <p className="font-mono text-lg font-medium text-ink">{currentPeriodKey || "-"}</p>
              <p className="text-xs text-muted mt-0.5">Otomatis tiap awal bulan</p>
            </div>
            <Badge variant={hasCurrentMonthly ? "success" : "warning"}>
              <CalendarCheck2 className="h-3.5 w-3.5" />
              {hasCurrentMonthly ? "Tersimpan" : "Menunggu"}
            </Badge>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-xs font-medium text-muted">Total Arsip Backup</CardTitle></CardHeader>
          <CardContent>
            <p className="font-mono text-2xl font-medium text-ink">{backups.length}</p>
            <p className="text-xs text-muted mt-0.5">File snapshot terkompresi</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-xs font-medium text-muted">Endpoint Cron Bulanan</CardTitle></CardHeader>
          <CardContent>
            <p className="font-mono text-xs font-semibold text-brand">/api/backup/monthly</p>
            <p className="text-xs text-muted mt-1">Jadwal: 02:00 WIB tiap tanggal 1</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>Riwayat Arsip Backup Database</CardTitle></CardHeader>
        <CardContent>
          {backups.length === 0 ? (
            <p className="text-sm text-muted">Belum ada arsip backup.</p>
          ) : (
            <>
              <div className="space-y-3 md:hidden">
                {backups.map((b) => {
                  const totalRows = Object.values(b.recordCounts).reduce((sum, n) => sum + (Number(n) || 0), 0);
                  return (
                    <div key={b.id} className="rounded-xl border border-line bg-page p-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-mono text-xs font-medium text-ink break-all">{b.fileName}</p>
                        <Badge variant={b.kind === "MONTHLY_AUTO" ? "accent" : "neutral"} className="shrink-0">
                          {b.kind === "MONTHLY_AUTO" ? "Rutin" : "Manual"}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted font-mono">
                        {b.periodKey} • {(b.sizeBytes / 1024).toFixed(1)} KB • {totalRows} baris
                      </p>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[11px] text-muted">{formatDateTimeWIB(b.createdAt)}</span>
                        <div className="flex gap-1.5">
                          <a href={apiUrl(`/api/backup/${b.id}/download`)} className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 h-9 text-xs font-medium text-ink hover:bg-soft">
                            <Download className="h-3.5 w-3.5" /> Unduh
                          </a>
                          {user?.role === "OWNER" ? (
                            <Button size="sm" variant="outline" onClick={() => handleDelete(b)} aria-label={`Hapus ${b.fileName}`}>
                              <Trash2 className="h-3.5 w-3.5 text-red-600" />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-sm tabular-nums">
                <thead className="border-b border-line text-xs font-medium text-muted">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium">File</th>
                    <th className="py-2.5 pr-4 font-medium">Periode</th>
                    <th className="py-2.5 pr-4 font-medium">Jenis</th>
                    <th className="py-2.5 pr-4 font-medium">Ukuran</th>
                    <th className="py-2.5 pr-4 font-medium">Ringkasan Data</th>
                    <th className="py-2.5 pr-4 font-medium">Dibuat</th>
                    <th className="py-2.5 text-right font-medium">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {backups.map((b) => {
                    const totalRows = Object.values(b.recordCounts).reduce((sum, n) => sum + (Number(n) || 0), 0);
                    return (
                      <tr key={b.id} className="hover:bg-soft/60">
                        <td className="py-3 pr-4">
                          <p className="font-mono text-xs font-semibold text-ink">{b.fileName}</p>
                          <p className="font-mono text-[10px] text-muted">SHA-256: {b.checksum.slice(0, 14)}…</p>
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs text-ink">{b.periodKey}</td>
                        <td className="py-3 pr-4">
                          <Badge variant={b.kind === "MONTHLY_AUTO" ? "accent" : "neutral"}>
                            {b.kind === "MONTHLY_AUTO" ? "Rutin Bulanan" : "Manual"}
                          </Badge>
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs text-muted">{(b.sizeBytes / 1024).toFixed(1)} KB</td>
                        <td className="py-3 pr-4 text-xs text-muted">
                          {totalRows} baris ({b.recordCounts.orders ?? 0} pesanan, {b.recordCounts.materials ?? 0} bahan)
                        </td>
                        <td className="py-3 pr-4 text-xs text-muted">
                          <div>{formatDateTimeWIB(b.createdAt)}</div>
                          <div>{b.createdByName}</div>
                        </td>
                        <td className="py-3">
                          <div className="flex justify-end gap-1.5">
                            <a href={apiUrl(`/api/backup/${b.id}/download`)} className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-soft">
                              <Download className="h-3.5 w-3.5" /> Unduh
                            </a>
                            {user?.role === "OWNER" ? (
                              <Button size="sm" variant="outline" onClick={() => handleDelete(b)} aria-label={`Hapus ${b.fileName}`}>
                                <Trash2 className="h-3.5 w-3.5 text-red-600" />
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

import * as React from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Download, FileUp, Trash2, UserPlus } from "lucide-react";
import { apiFetch, apiUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { canTransitionOrderStatus, type OrderStatusType } from "@/lib/utils/business-rules";
import { formatDateTimeWIB, formatDateWIB, formatRupiah } from "@/lib/utils/format";
import { Alert, Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";

const STATUS_STEPS: OrderStatusType[] = ["BARU", "DESAIN", "PROSES", "QC", "SELESAI", "DIAMBIL"];

interface OrderDetail {
  id: string;
  code: string;
  status: OrderStatusType;
  deadline: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  totalQty: number;
  doneQty: number;
  rejectQty: number;
  progressPct: number;
  notes: string | null;
  customer: { name: string; phone: string; company: string | null };
  items: Array<{ id: string; productName: string; variant: string | null; quantity: number; unitPrice: number; subtotal: number }>;
  statusLogs: Array<{ id: string; fromStatus: string | null; toStatus: string; note: string | null; createdAt: string; changedByName: string }>;
  assignments: Array<{ userId: string; name: string; role: string }>;
  payments: Array<{ id: string; amount: number; method: string; note: string | null; paidAt: string; receivedByName: string }>;
  files: Array<{ id: string; fileName: string; fileSize: number; createdAt: string; uploadedByName: string }>;
}

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const [order, setOrder] = React.useState<OrderDetail | null>(null);
  const [workers, setWorkers] = React.useState<Array<{ id: string; name: string }>>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ type: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = React.useState(false);

  const [selectedNextStatus, setSelectedNextStatus] = React.useState<OrderStatusType>("DESAIN");
  const [statusNote, setStatusNote] = React.useState("");
  const [overrideUnpaid, setOverrideUnpaid] = React.useState(false);
  const [workerId, setWorkerId] = React.useState("");
  const [payAmount, setPayAmount] = React.useState("");
  const [payMethod, setPayMethod] = React.useState<"TUNAI" | "TRANSFER" | "QRIS">("TRANSFER");
  const [payNote, setPayNote] = React.useState("");
  const [uploading, setUploading] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const load = React.useCallback(async () => {
    if (!id) return;
    const [orderRes, workersRes] = await Promise.all([
      apiFetch<{ order: OrderDetail }>(`/api/orders/${id}`),
      user?.role !== "PRODUCTION"
        ? apiFetch<{ workers: Array<{ id: string; name: string }> }>("/api/orders/workers")
        : Promise.resolve({ ok: true as const, data: { workers: [] } }),
    ]);
    if (!orderRes.ok) {
      setError(orderRes.error);
      return;
    }
    setOrder(orderRes.data.order);
    if (workersRes.ok) {
      setWorkers(workersRes.data.workers);
      setWorkerId((prev) => prev || workersRes.data.workers[0]?.id || "");
    }
  }, [id, user?.role]);

  React.useEffect(() => {
    void load();
  }, [load]);

  if (error) return <Alert variant="error">{error}</Alert>;
  if (!order || !user) return <div className="py-12 text-center text-sm text-muted">Memuat detail pesanan...</div>;

  const canManage = user.role === "OWNER" || user.role === "ADMIN";
  const currentIdx = STATUS_STEPS.indexOf(order.status);
  const availableNext = (["DESAIN", "PROSES", "QC", "SELESAI", "DIAMBIL", "BATAL"] as OrderStatusType[]).filter((s) =>
    canTransitionOrderStatus(order.status, s)
  );
  const nextStatus = availableNext.includes(selectedNextStatus) ? selectedNextStatus : (availableNext[0] ?? order.status);

  async function handleStatusChange(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!order) return;
    setFeedback(null);
    setBusy(true);
    const res = await apiFetch<{ message?: string }>(`/api/orders/${order.id}/status`, {
      method: "POST",
      body: JSON.stringify({ toStatus: nextStatus, note: statusNote, overrideUnpaid }),
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error });
      return;
    }
    setFeedback({ type: "success", text: res.data.message ?? "Status diubah." });
    setStatusNote("");
    setOverrideUnpaid(false);
    await load();
  }

  async function handleAssign(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!order || !workerId) return;
    setFeedback(null);
    setBusy(true);
    const res = await apiFetch<{ message?: string }>(`/api/orders/${order.id}/assign`, {
      method: "POST",
      body: JSON.stringify({ userId: workerId }),
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error });
      return;
    }
    setFeedback({ type: "success", text: res.data.message ?? "Karyawan ditugaskan." });
    await load();
  }

  async function handleUnassign(uid: string) {
    if (!order) return;
    setFeedback(null);
    const res = await apiFetch<{ message?: string }>(`/api/orders/${order.id}/assign/${uid}`, { method: "DELETE" });
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error });
      return;
    }
    await load();
  }

  async function handlePayment(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!order) return;
    setFeedback(null);
    setBusy(true);
    const res = await apiFetch<{ message?: string }>(`/api/orders/${order.id}/payments`, {
      method: "POST",
      body: JSON.stringify({ amount: Number(payAmount), method: payMethod, note: payNote }),
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error });
      return;
    }
    setFeedback({ type: "success", text: res.data.message ?? "Pembayaran dicatat." });
    setPayAmount("");
    setPayNote("");
    await load();
  }

  async function handleFileUpload(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!order) return;
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setFeedback({ type: "error", text: "Pilih file desain terlebih dahulu." });
      return;
    }
    setFeedback(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await apiFetch<{ ok: boolean }>(`/api/orders/${order.id}/files`, { method: "POST", body: fd });
      if (!res.ok) {
        setFeedback({ type: "error", text: res.error });
        return;
      }
      setFeedback({ type: "success", text: "File desain berhasil diunggah." });
      if (fileRef.current) fileRef.current.value = "";
      await load();
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link to="/pesanan" className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-3 py-2 text-sm font-medium text-ink hover:bg-soft min-h-[44px]">
            <ArrowLeft className="h-4 w-4" />
            Daftar Pesanan
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-mono text-xl font-medium text-ink">{order.code}</h1>
              <Badge variant={order.status === "BATAL" ? "danger" : "accent"}>{order.status}</Badge>
            </div>
            <p className="text-sm text-muted">
              {order.customer.name} ({order.customer.phone}) • Deadline {formatDateWIB(order.deadline)}
            </p>
          </div>
        </div>
      </div>

      {feedback ? <Alert variant={feedback.type === "error" ? "error" : "success"}>{feedback.text}</Alert> : null}

      <Card>
        <CardHeader><CardTitle>Alur Status &amp; Progres Produksi ({order.doneQty}/{order.totalQty} pcs • {order.progressPct}%)</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
            {STATUS_STEPS.map((st, idx) => {
              const reached = order.status !== "BATAL" && currentIdx >= idx;
              return (
                <div key={st} className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2.5 font-mono text-xs font-semibold ${reached ? "border-brand bg-brand-soft text-brand" : "border-line bg-soft text-muted"}`}>
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{st}</span>
                </div>
              );
            })}
          </div>

          {canManage && availableNext.length > 0 ? (
            <form onSubmit={handleStatusChange} className="grid gap-3 sm:grid-cols-4 items-end border-t border-line pt-4">
              <div>
                <Label htmlFor="nextStatus">Ubah Status ke</Label>
                <Select id="nextStatus" value={nextStatus} onChange={(e) => setSelectedNextStatus(e.target.value as OrderStatusType)}>
                  {availableNext.map((s) => (<option key={s} value={s}>{s}</option>))}
                </Select>
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="statusNote">Catatan</Label>
                <Input id="statusNote" value={statusNote} onChange={(e) => setStatusNote(e.target.value)} placeholder="Catatan transisi status..." />
              </div>
              <div><Button type="submit" className="w-full" disabled={busy}>Update Status</Button></div>
              {nextStatus === "DIAMBIL" && order.remainingAmount > 0 && user.role === "OWNER" ? (
                <label className="sm:col-span-4 inline-flex items-center gap-2 text-sm text-amber-700 cursor-pointer">
                  <input type="checkbox" checked={overrideUnpaid} onChange={(e) => setOverrideUnpaid(e.target.checked)} className="h-4 w-4 accent-brand" />
                  Override OWNER: izinkan status DIAMBIL walau sisa tagihan {formatRupiah(order.remainingAmount)}
                </label>
              ) : null}
            </form>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Rincian Item</CardTitle></CardHeader>
        <CardContent>
          <table className="w-full text-left text-sm tabular-nums">
            <thead className="border-b border-line text-xs font-medium text-muted">
              <tr>
                <th className="py-2 pr-4 font-medium">Produk</th>
                <th className="py-2 pr-4 font-medium">Varian</th>
                <th className="py-2 pr-4 font-medium">Qty</th>
                <th className="py-2 pr-4 font-medium">Harga Satuan</th>
                <th className="py-2 text-right font-medium">Subtotal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {order.items.map((it) => (
                <tr key={it.id}>
                  <td className="py-2.5 pr-4 font-medium text-ink">{it.productName}</td>
                  <td className="py-2.5 pr-4 text-muted">{it.variant || "-"}</td>
                  <td className="py-2.5 pr-4 font-mono text-ink">{it.quantity}</td>
                  <td className="py-2.5 pr-4 font-mono text-muted">{formatRupiah(it.unitPrice)}</td>
                  <td className="py-2.5 text-right font-mono font-semibold text-ink">{formatRupiah(it.subtotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {order.notes ? <p className="mt-3 text-sm text-muted">Catatan: {order.notes}</p> : null}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Pembayaran (DP &amp; Pelunasan)</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-3 gap-2 rounded-lg bg-soft p-3 text-xs">
              <div><p className="text-muted">Total</p><p className="font-mono font-medium text-ink mt-0.5">{formatRupiah(order.totalAmount)}</p></div>
              <div><p className="text-muted">Terbayar</p><p className="font-mono font-medium text-emerald-600 mt-0.5">{formatRupiah(order.paidAmount)}</p></div>
              <div><p className="text-muted">Sisa</p><p className="font-mono font-medium text-amber-600 mt-0.5">{formatRupiah(order.remainingAmount)}</p></div>
            </div>

            {canManage && order.remainingAmount > 0 && order.status !== "BATAL" ? (
              <form onSubmit={handlePayment} className="grid gap-2 sm:grid-cols-3 items-end">
                <div>
                  <Label htmlFor="payAmount">Nominal (Rp)</Label>
                  <Input id="payAmount" type="number" min="1" max={order.remainingAmount} required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder={String(order.remainingAmount)} />
                </div>
                <div>
                  <Label htmlFor="payMethod">Metode</Label>
                  <Select id="payMethod" value={payMethod} onChange={(e) => setPayMethod(e.target.value as "TUNAI" | "TRANSFER" | "QRIS")}>
                    <option value="TRANSFER">TRANSFER</option>
                    <option value="TUNAI">TUNAI</option>
                    <option value="QRIS">QRIS</option>
                  </Select>
                </div>
                <Button type="submit" disabled={busy}>Catat Bayar</Button>
                <div className="sm:col-span-3">
                  <Input value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="Catatan pembayaran (mis. DP 50% / Pelunasan)" />
                </div>
              </form>
            ) : null}

            <div className="divide-y divide-line text-sm">
              {order.payments.length === 0 ? (
                <p className="text-muted">Belum ada pembayaran.</p>
              ) : (
                order.payments.map((p) => (
                  <div key={p.id} className="py-2 flex items-center justify-between">
                    <div>
                      <p className="font-mono font-semibold text-ink">{formatRupiah(p.amount)} <Badge variant="neutral">{p.method}</Badge></p>
                      <p className="text-xs text-muted">{formatDateTimeWIB(p.paidAt)} • {p.receivedByName}{p.note ? ` • ${p.note}` : ""}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle>Penugasan Karyawan Produksi</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {canManage ? (
                <form onSubmit={handleAssign} className="flex gap-2">
                  <Select value={workerId} onChange={(e) => setWorkerId(e.target.value)}>
                    {workers.map((w) => (<option key={w.id} value={w.id}>{w.name}</option>))}
                  </Select>
                  <Button type="submit" disabled={busy || !workerId}><UserPlus className="h-4 w-4" /> Tugaskan</Button>
                </form>
              ) : null}
              <div className="space-y-2">
                {order.assignments.length === 0 ? (
                  <p className="text-sm text-muted">Belum ada karyawan ditugaskan.</p>
                ) : (
                  order.assignments.map((a) => (
                    <div key={a.userId} className="flex items-center justify-between rounded-lg border border-line bg-soft/60 px-3 py-2 text-sm text-ink">
                      <span>{a.name}</span>
                      {canManage ? (
                        <Button size="sm" variant="outline" onClick={() => handleUnassign(a.userId)}><Trash2 className="h-3.5 w-3.5 text-red-600" /></Button>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>File Desain (US-20)</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {canManage ? (
                <form onSubmit={handleFileUpload} className="flex flex-wrap gap-2 items-center">
                  <input ref={fileRef} type="file" accept=".png,.jpg,.jpeg,.webp,.pdf,.svg,.ai,.cdr,.psd,.zip" className="text-sm text-muted file:mr-3 file:rounded-lg file:border file:border-line file:bg-soft file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-ink" />
                  <Button type="submit" variant="outline" disabled={uploading}><FileUp className="h-4 w-4" /> {uploading ? "Mengunggah..." : "Upload"}</Button>
                </form>
              ) : null}
              <div className="divide-y divide-line text-sm">
                {order.files.length === 0 ? (
                  <p className="text-muted">Belum ada file desain terlampir.</p>
                ) : (
                  order.files.map((f) => (
                    <div key={f.id} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-ink">{f.fileName}</p>
                        <p className="font-mono text-xs text-muted">{Math.round(f.fileSize / 1024)} KB • {f.uploadedByName}</p>
                      </div>
                      <a href={apiUrl(`/api/orders/${order.id}/files/${f.id}`)} className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-soft">
                        <Download className="h-3.5 w-3.5" /> Unduh
                      </a>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader><CardTitle>Riwayat Status Pesanan</CardTitle></CardHeader>
        <CardContent>
          <div className="divide-y divide-line text-sm">
            {order.statusLogs.map((log) => (
              <div key={log.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-semibold text-ink">{log.fromStatus ? `${log.fromStatus} → ` : ""}{log.toStatus}</span>
                  {log.note ? <span className="ml-2 text-muted">— {log.note}</span> : null}
                </div>
                <span className="font-mono text-xs text-muted">{log.changedByName} • {formatDateTimeWIB(log.createdAt)}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

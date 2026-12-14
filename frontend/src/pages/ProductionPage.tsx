import * as React from "react";
import { apiFetch } from "@/lib/api";
import { formatDateWIB } from "@/lib/utils/format";
import { Alert, Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

interface TaskRow {
  id: string;
  code: string;
  customerName: string;
  status: string;
  deadline: string;
  nearDeadline: boolean;
  totalQty: number;
  doneQty: number;
  rejectQty: number;
  progressPct: number;
  itemsLabel: string;
}

export function ProductionPage() {
  const [tasks, setTasks] = React.useState<TaskRow[]>([]);
  const [qtyDoneByOrder, setQtyDoneByOrder] = React.useState<Record<string, string>>({});
  const [qtyRejectByOrder, setQtyRejectByOrder] = React.useState<Record<string, string>>({});
  const [noteByOrder, setNoteByOrder] = React.useState<Record<string, string>>({});
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ type: "success" | "error"; text: string } | null>(null);

  const load = React.useCallback(async () => {
    const res = await apiFetch<{ tasks: TaskRow[] }>("/api/orders/production-tasks");
    if (res.ok) setTasks(res.data.tasks);
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function handleSubmit(orderId: string, e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setFeedback(null);
    setBusyId(orderId);
    const res = await apiFetch<{ message?: string }>(`/api/orders/${orderId}/output`, {
      method: "POST",
      body: JSON.stringify({
        qtyDone: Number(qtyDoneByOrder[orderId] || 0),
        qtyReject: Number(qtyRejectByOrder[orderId] || 0),
        note: noteByOrder[orderId] || "",
      }),
    });
    setBusyId(null);
    if (!res.ok) {
      setFeedback({ type: "error", text: res.error });
      return;
    }
    setFeedback({ type: "success", text: res.data.message ?? "Output dicatat." });
    setQtyDoneByOrder((prev) => ({ ...prev, [orderId]: "" }));
    setQtyRejectByOrder((prev) => ({ ...prev, [orderId]: "" }));
    setNoteByOrder((prev) => ({ ...prev, [orderId]: "" }));
    await load();
  }

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-medium tracking-[-0.01em] text-ink">Tugas Produksi</h1>

      {feedback ? (
        <Alert variant={feedback.type === "error" ? "error" : "success"}>{feedback.text}</Alert>
      ) : null}

      {tasks.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line bg-card p-8 text-center text-sm text-muted">
          Belum ada tugas produksi aktif untukmu saat ini.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {tasks.map((t) => {
            const remaining = Math.max(0, t.totalQty - t.doneQty);
            return (
              <Card key={t.id} className="overflow-hidden flex flex-col">
                <div className="border-b border-line bg-soft px-5 py-3 flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-medium text-brand">{t.code}</span>
                  <div className="flex items-center gap-2">
                    <Badge variant={t.nearDeadline ? "danger" : "neutral"}>{t.status}</Badge>
                    <span className="font-mono text-[11px] text-muted">{formatDateWIB(t.deadline)}</span>
                  </div>
                </div>
                <CardHeader className="pb-1">
                  <CardTitle>{t.customerName}</CardTitle>
                  <p className="text-xs text-muted mt-0.5">{t.itemsLabel}</p>
                </CardHeader>
                <CardContent className="flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex justify-between font-mono text-xs font-medium text-ink mb-1.5">
                      <span>Progres: {t.doneQty}/{t.totalQty} pcs</span>
                      <span className="text-muted">Sisa {remaining} ({t.progressPct}%)</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-soft overflow-hidden">
                      <div className="h-full bg-brand transition-all" style={{ width: `${t.progressPct}%` }} />
                    </div>
                    {t.rejectQty > 0 ? (
                      <p className="mt-1.5 font-mono text-xs text-red-600">Reject tercatat: {t.rejectQty} pcs</p>
                    ) : null}
                  </div>

                  <form onSubmit={(e) => handleSubmit(t.id, e)} className="grid grid-cols-2 gap-2 pt-3 border-t border-line">
                    <div>
                      <Label>Output Selesai</Label>
                      <Input type="number" min="0" max={remaining} value={qtyDoneByOrder[t.id] ?? ""} onChange={(e) => setQtyDoneByOrder((prev) => ({ ...prev, [t.id]: e.target.value }))} placeholder={`Maks ${remaining}`} />
                    </div>
                    <div>
                      <Label>Qty Reject</Label>
                      <Input type="number" min="0" value={qtyRejectByOrder[t.id] ?? ""} onChange={(e) => setQtyRejectByOrder((prev) => ({ ...prev, [t.id]: e.target.value }))} placeholder="0" />
                    </div>
                    <div className="col-span-2">
                      <Input value={noteByOrder[t.id] ?? ""} onChange={(e) => setNoteByOrder((prev) => ({ ...prev, [t.id]: e.target.value }))} placeholder="Catatan shift / kendala (opsional)" />
                    </div>
                    <div className="col-span-2">
                      <Button type="submit" className="w-full" disabled={busyId === t.id}>
                        {busyId === t.id ? "Menyimpan..." : "Simpan Output"}
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

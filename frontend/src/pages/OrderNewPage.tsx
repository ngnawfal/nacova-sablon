import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { createOrderSchema, type CreateOrderInput } from "@/lib/validations/order";
import { calculateOrderTotals } from "@/lib/utils/business-rules";
import { formatRupiah } from "@/lib/utils/format";
import { Alert, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";

export function OrderNewPage() {
  const navigate = useNavigate();
  const [customers, setCustomers] = React.useState<Array<{ id: string; name: string; phone: string }>>([]);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const defaultDeadline = React.useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  }, []);

  const {
    register,
    control,
    watch,
    setValue,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof createOrderSchema>, unknown, CreateOrderInput>({
    resolver: zodResolver(createOrderSchema),
    defaultValues: {
      customerId: "",
      deadline: defaultDeadline,
      notes: "",
      items: [{ productName: "", variant: "", quantity: 24, unitPrice: 45000 }],
    },
  });

  React.useEffect(() => {
    void (async () => {
      const res = await apiFetch<{ customers: Array<{ id: string; name: string; phone: string }> }>("/api/customers");
      if (res.ok) {
        setCustomers(res.data.customers);
        if (res.data.customers[0]) setValue("customerId", res.data.customers[0].id);
      }
    })();
  }, [setValue]);

  const { fields, append, remove } = useFieldArray({ control, name: "items" });
  const watchedItems = watch("items");
  const preview = calculateOrderTotals(
    (watchedItems ?? []).map((i) => ({
      quantity: Number(i?.quantity) || 0,
      unitPrice: Number(i?.unitPrice) || 0,
    }))
  );

  async function onSubmit(values: CreateOrderInput) {
    setErrorMsg(null);
    const res = await apiFetch<{ id: string }>("/api/orders", {
      method: "POST",
      body: JSON.stringify(values),
    });
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    navigate(`/pesanan/${res.data.id}`);
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Link to="/pesanan" className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-3 py-2 text-sm font-medium text-ink hover:bg-soft min-h-[44px]">
          <ArrowLeft className="h-4 w-4" />
          Kembali
        </Link>
        <div>
          <h1 className="text-xl font-medium tracking-[-0.01em] text-ink">Buat Pesanan Baru</h1>
        </div>
      </div>

      {errorMsg ? <Alert variant="error">{errorMsg}</Alert> : null}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <Card>
          <CardHeader><CardTitle>Informasi Pesanan</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="customerId">Pelanggan</Label>
              <Select id="customerId" {...register("customerId")}>
                {customers.length === 0 ? (
                  <option value="">Belum ada pelanggan</option>
                ) : (
                  customers.map((c) => (<option key={c.id} value={c.id}>{c.name} ({c.phone})</option>))
                )}
              </Select>
              {errors.customerId ? <p className="mt-1 text-xs text-red-600">{errors.customerId.message}</p> : null}
            </div>
            <div>
              <Label htmlFor="deadline">Deadline Pengerjaan</Label>
              <Input id="deadline" type="date" {...register("deadline")} />
              {errors.deadline ? <p className="mt-1 text-xs text-red-600">{errors.deadline.message}</p> : null}
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="notes">Catatan Sablon / Spesifikasi</Label>
              <Textarea id="notes" {...register("notes")} placeholder="Jenis tinta, posisi cetak, dll..." />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Item Pesanan</CardTitle>
            <Button type="button" variant="outline" size="sm" onClick={() => append({ productName: "", variant: "", quantity: 12, unitPrice: 50000 })}>
              <Plus className="h-4 w-4" />
              Tambah Item
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {fields.map((field, index) => (
              <div key={field.id} className="grid gap-3 rounded-lg border border-line bg-soft/50 p-3 sm:grid-cols-12 items-end">
                <div className="sm:col-span-4"><Label>Produk / Sablon</Label><Input {...register(`items.${index}.productName`)} placeholder="Kaos Combed 30s" /></div>
                <div className="sm:col-span-3"><Label>Ukuran / Varian</Label><Input {...register(`items.${index}.variant`)} placeholder="Hitam / L" /></div>
                <div className="sm:col-span-2"><Label>Qty</Label><Input type="number" min="1" {...register(`items.${index}.quantity`)} /></div>
                <div className="sm:col-span-2"><Label>Harga Satuan</Label><Input type="number" min="0" {...register(`items.${index}.unitPrice`)} /></div>
                <div className="sm:col-span-1 flex justify-end">
                  {fields.length > 1 ? (
                    <Button type="button" variant="outline" size="sm" onClick={() => remove(index)} aria-label="Hapus item">
                      <Trash2 className="h-4 w-4 text-red-600" />
                    </Button>
                  ) : null}
                </div>
                <div className="sm:col-span-12 text-right font-mono text-xs text-muted">
                  Subtotal: {formatRupiah(preview.subtotals[index] ?? 0)}
                </div>
              </div>
            ))}
            <div className="flex items-center justify-between border-t border-line pt-3">
              <span className="text-sm font-medium text-muted">Estimasi Total Tagihan</span>
              <span className="font-mono text-2xl font-medium text-ink">{formatRupiah(preview.total)}</span>
            </div>
          </CardContent>
        </Card>

        <div className="flex justify-end gap-2">
          <Button type="submit" size="lg" disabled={isSubmitting || customers.length === 0}>
            {isSubmitting ? "Menyimpan..." : "Simpan Pesanan"}
          </Button>
        </div>
      </form>
    </div>
  );
}

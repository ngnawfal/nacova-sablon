import { z } from "zod";

export const orderStatusEnum = z.enum([
  "BARU",
  "DESAIN",
  "PROSES",
  "QC",
  "SELESAI",
  "DIAMBIL",
  "BATAL",
]);

export const paymentMethodEnum = z.enum(["TUNAI", "TRANSFER", "QRIS"]);

export const orderItemInputSchema = z.object({
  productName: z.string().trim().min(2, "Nama item minimal 2 karakter").max(120),
  variant: z.string().trim().max(100).optional().or(z.literal("")),
  quantity: z.coerce.number().int().positive("Jumlah harus minimal 1"),
  unitPrice: z.coerce.number().min(0, "Harga satuan tidak boleh negatif"),
});

export const createOrderSchema = z.object({
  customerId: z.string().min(1, "Pilih pelanggan"),
  deadline: z.string().min(1, "Deadline wajib diisi"),
  notes: z.string().trim().max(1000).optional().or(z.literal("")),
  items: z.array(orderItemInputSchema).min(1, "Minimal 1 item pesanan"),
});

export const updateOrderItemsSchema = z.object({
  orderId: z.string().min(1),
  items: z.array(orderItemInputSchema).min(1, "Minimal 1 item pesanan"),
});

export const changeOrderStatusSchema = z.object({
  orderId: z.string().min(1),
  toStatus: orderStatusEnum,
  note: z.string().trim().max(300).optional().or(z.literal("")),
  overrideUnpaid: z.boolean().optional(),
});

export const assignWorkerSchema = z.object({
  orderId: z.string().min(1),
  userId: z.string().min(1, "Pilih karyawan"),
});

export const logOutputSchema = z.object({
  orderId: z.string().min(1),
  qtyDone: z.coerce.number().int().min(0, "Output selesai tidak boleh negatif"),
  qtyReject: z.coerce.number().int().min(0, "Reject tidak boleh negatif"),
  note: z.string().trim().max(300).optional().or(z.literal("")),
});

export const addPaymentSchema = z.object({
  orderId: z.string().min(1),
  amount: z.coerce.number().positive("Nominal pembayaran harus lebih dari 0"),
  method: paymentMethodEnum,
  note: z.string().trim().max(300).optional().or(z.literal("")),
});

export type OrderItemInput = z.infer<typeof orderItemInputSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type ChangeOrderStatusInput = z.infer<typeof changeOrderStatusSchema>;
export type LogOutputInput = z.infer<typeof logOutputSchema>;
export type AddPaymentInput = z.infer<typeof addPaymentSchema>;

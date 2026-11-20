import { Router, type Request, type Response } from "express";
import { readFile } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { BackupKind } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { extractToken, requireAuth, verifySessionToken, type AuthedRequest } from "../lib/auth.js";
import {
  createFullBackupSnapshot,
  ensureMonthlyRoutineBackup,
  getBackupRootDir,
  getCurrentPeriodKey,
  removeBackupRecordAndFile,
} from "../lib/backup.js";
import { formatDateTimeWIB, getJakartaParts } from "../lib/utils/format.js";

export const backupRouter = Router();

backupRouter.get("/", requireAuth(["OWNER", "ADMIN"]), async (req: AuthedRequest, res) => {
  const periodKey = getCurrentPeriodKey();
  const monthlyResult = await ensureMonthlyRoutineBackup(req.user!.id);

  const backups = await prisma.backupLog.findMany({
    include: { createdBy: { select: { id: true, name: true } } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  res.json({
    currentPeriodKey: periodKey,
    autoCreatedNow: monthlyResult.created,
    backups: backups.map((b) => ({
      id: b.id,
      fileName: b.fileName,
      periodKey: b.periodKey,
      kind: b.kind,
      sizeBytes: b.sizeBytes,
      checksum: b.checksum,
      recordCounts: (b.recordCounts ?? {}) as Record<string, number>,
      createdAt: b.createdAt.toISOString(),
      createdByName: b.createdBy?.name ?? "Sistem Otomatis",
    })),
  });
});

backupRouter.post("/manual", requireAuth(["OWNER", "ADMIN"]), async (req: AuthedRequest, res) => {
  const created = await createFullBackupSnapshot({
    kind: BackupKind.MANUAL,
    createdById: req.user!.id,
  });
  res.status(201).json({
    ok: true,
    id: created.id,
    fileName: created.fileName,
    message: `Backup lengkap (${created.fileName}) berhasil dibuat.`,
  });
});

async function handleMonthlyCron(req: Request, res: Response) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.authorization;
  const validCron = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

  let actorId: string | null = null;
  if (!validCron) {
    const token = extractToken(req);
    const user = token ? await verifySessionToken(token) : null;
    if (!user) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    if (user.role !== "OWNER" && user.role !== "ADMIN") {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    actorId = user.id;
  }

  const result = await ensureMonthlyRoutineBackup(actorId);
  res.json({
    ok: true,
    created: result.created,
    periodKey: result.backup.periodKey,
    fileName: result.backup.fileName,
  });
}

backupRouter.get("/monthly", handleMonthlyCron);
backupRouter.post("/monthly", handleMonthlyCron);

backupRouter.get("/excel", requireAuth(["OWNER", "ADMIN"]), async (_req, res) => {
  const [
    users,
    attendances,
    customers,
    suppliers,
    materials,
    stockMovements,
    orders,
    orderItems,
    productionLogs,
    payments,
  ] = await Promise.all([
    prisma.user.findMany({
      select: { id: true, name: true, email: true, role: true, phone: true, isActive: true, deletedAt: true },
    }),
    prisma.attendance.findMany({ include: { user: { select: { name: true } } } }),
    prisma.customer.findMany(),
    prisma.supplier.findMany(),
    prisma.material.findMany(),
    prisma.stockMovement.findMany({ include: { material: { select: { name: true } } } }),
    prisma.order.findMany({ include: { customer: { select: { name: true } } } }),
    prisma.orderItem.findMany(),
    prisma.productionLog.findMany({ include: { user: { select: { name: true } } } }),
    prisma.payment.findMany({ include: { order: { select: { code: true } } } }),
  ]);

  const wb = new ExcelJS.Workbook();
  wb.creator = "Nacova Ops Backup";

  const addSheet = (
    name: string,
    columns: Array<{ header: string; key: string; width?: number }>,
    rows: Array<Record<string, unknown>>
  ) => {
    const ws = wb.addWorksheet(name);
    ws.columns = columns.map((c) => ({ ...c, width: c.width ?? 20 }));
    for (const r of rows) ws.addRow(r);
  };

  addSheet(
    "Users",
    [
      { header: "ID", key: "id" },
      { header: "Nama", key: "name" },
      { header: "Email", key: "email", width: 26 },
      { header: "Role", key: "role", width: 14 },
      { header: "Telepon", key: "phone" },
      { header: "Aktif", key: "isActive", width: 10 },
    ],
    users.map((u) => ({ ...u, phone: u.phone ?? "" }))
  );

  addSheet(
    "Attendances",
    [
      { header: "Tanggal", key: "date" },
      { header: "Karyawan", key: "name" },
      { header: "Status", key: "status", width: 14 },
      { header: "Menit Kerja", key: "workMinutes", width: 14 },
      { header: "Catatan", key: "note" },
    ],
    attendances.map((a) => ({
      date: formatDateTimeWIB(a.date),
      name: a.user.name,
      status: a.status,
      workMinutes: a.workMinutes,
      note: a.note ?? "",
    }))
  );

  addSheet(
    "Customers",
    [
      { header: "ID", key: "id" },
      { header: "Nama", key: "name", width: 26 },
      { header: "HP", key: "phone" },
      { header: "Instansi", key: "company" },
      { header: "Alamat", key: "address", width: 28 },
    ],
    customers.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      company: c.company ?? "",
      address: c.address ?? "",
    }))
  );

  addSheet(
    "Suppliers",
    [
      { header: "ID", key: "id" },
      { header: "Nama", key: "name", width: 26 },
      { header: "HP", key: "phone" },
      { header: "Alamat", key: "address" },
    ],
    suppliers.map((s) => ({
      id: s.id,
      name: s.name,
      phone: s.phone ?? "",
      address: s.address ?? "",
    }))
  );

  addSheet(
    "Materials",
    [
      { header: "ID", key: "id" },
      { header: "Nama", key: "name", width: 28 },
      { header: "SKU", key: "sku" },
      { header: "Kategori", key: "category" },
      { header: "Satuan", key: "unit", width: 12 },
      { header: "Stok", key: "currentStock", width: 14 },
      { header: "Min Stok", key: "minStock", width: 14 },
    ],
    materials.map((m) => ({
      id: m.id,
      name: m.name,
      sku: m.sku ?? "",
      category: m.category,
      unit: m.unit,
      currentStock: Number(m.currentStock),
      minStock: Number(m.minStock),
    }))
  );

  addSheet(
    "StockMovements",
    [
      { header: "Waktu", key: "createdAt" },
      { header: "Bahan", key: "material", width: 26 },
      { header: "Tipe", key: "type", width: 10 },
      { header: "Qty", key: "qty", width: 12 },
      { header: "Sebelum", key: "before", width: 12 },
      { header: "Sesudah", key: "after", width: 12 },
      { header: "Alasan", key: "reason", width: 28 },
    ],
    stockMovements.map((mv) => ({
      createdAt: formatDateTimeWIB(mv.createdAt),
      material: mv.material.name,
      type: mv.type,
      qty: Number(mv.qty),
      before: Number(mv.beforeStock),
      after: Number(mv.afterStock),
      reason: mv.reason ?? "",
    }))
  );

  addSheet(
    "Orders",
    [
      { header: "Kode", key: "code" },
      { header: "Pelanggan", key: "customer", width: 26 },
      { header: "Status", key: "status", width: 14 },
      { header: "Deadline", key: "deadline" },
      { header: "Total", key: "total", width: 16 },
      { header: "Terbayar", key: "paid", width: 16 },
    ],
    orders.map((o) => ({
      code: o.code,
      customer: o.customer.name,
      status: o.status,
      deadline: formatDateTimeWIB(o.deadline),
      total: Number(o.totalAmount),
      paid: Number(o.paidAmount),
    }))
  );

  addSheet(
    "OrderItems",
    [
      { header: "OrderID", key: "orderId" },
      { header: "Produk", key: "productName", width: 26 },
      { header: "Varian", key: "variant" },
      { header: "Qty", key: "quantity", width: 10 },
      { header: "Harga", key: "unitPrice", width: 14 },
      { header: "Subtotal", key: "subtotal", width: 16 },
    ],
    orderItems.map((i) => ({
      orderId: i.orderId,
      productName: i.productName,
      variant: i.variant ?? "",
      quantity: i.quantity,
      unitPrice: Number(i.unitPrice),
      subtotal: Number(i.subtotal),
    }))
  );

  addSheet(
    "ProductionLogs",
    [
      { header: "Waktu", key: "loggedAt" },
      { header: "OrderID", key: "orderId" },
      { header: "Operator", key: "operator" },
      { header: "Selesai", key: "qtyDone", width: 12 },
      { header: "Reject", key: "qtyReject", width: 12 },
      { header: "Catatan", key: "note" },
    ],
    productionLogs.map((l) => ({
      loggedAt: formatDateTimeWIB(l.loggedAt),
      orderId: l.orderId,
      operator: l.user.name,
      qtyDone: l.qtyDone,
      qtyReject: l.qtyReject,
      note: l.note ?? "",
    }))
  );

  addSheet(
    "Payments",
    [
      { header: "Waktu", key: "paidAt" },
      { header: "Kode Pesanan", key: "code" },
      { header: "Metode", key: "method", width: 14 },
      { header: "Nominal", key: "amount", width: 16 },
      { header: "Catatan", key: "note" },
    ],
    payments.map((p) => ({
      paidAt: formatDateTimeWIB(p.paidAt),
      code: p.order.code,
      method: p.method,
      amount: Number(p.amount),
      note: p.note ?? "",
    }))
  );

  const { isoDate } = getJakartaParts();
  const buf = await wb.xlsx.writeBuffer();
  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  );
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="nacova-full-backup-${isoDate}.xlsx"`
  );
  res.send(Buffer.from(buf));
});

backupRouter.get("/:id/download", requireAuth(["OWNER", "ADMIN"]), async (req, res) => {
  const id = String(req.params.id);
  const record = await prisma.backupLog.findUnique({ where: { id } });
  if (!record) {
    res.status(404).json({ error: "Backup tidak ditemukan" });
    return;
  }

  const backupRoot = getBackupRootDir();
  const absPath = path.resolve(backupRoot, record.storedPath);
  if (!absPath.startsWith(backupRoot + path.sep)) {
    res.status(400).json({ error: "Invalid path" });
    return;
  }

  try {
    const data = await readFile(absPath);
    res.setHeader("Content-Type", "application/gzip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${encodeURIComponent(record.fileName)}"`
    );
    res.send(data);
  } catch {
    res.status(404).json({ error: "File fisik backup tidak ditemukan" });
  }
});

backupRouter.delete("/:id", requireAuth(["OWNER"]), async (req, res) => {
  const id = String(req.params.id);
  const removed = await removeBackupRecordAndFile(id);
  if (!removed) {
    res.status(404).json({ error: "Data backup tidak ditemukan." });
    return;
  }
  res.json({ ok: true, message: "Backup dihapus." });
});

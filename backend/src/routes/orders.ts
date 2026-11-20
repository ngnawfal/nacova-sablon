import { Router } from "express";
import multer from "multer";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { OrderStatus, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { requireAuth, type AuthedRequest } from "../lib/auth.js";
import {
  calculateOrderTotals,
  canMarkOrderPickedUp,
  canRecordProductionOutput,
  canTransitionOrderStatus,
  isNearDeadline,
  type OrderStatusType,
} from "../lib/utils/business-rules.js";
import { getJakartaParts } from "../lib/utils/format.js";
import {
  addPaymentSchema,
  assignWorkerSchema,
  changeOrderStatusSchema,
  createOrderSchema,
  logOutputSchema,
  updateOrderItemsSchema,
} from "../lib/validations/order.js";

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXT: Record<string, true> = {
  ".png": true,
  ".jpg": true,
  ".jpeg": true,
  ".webp": true,
  ".pdf": true,
  ".svg": true,
  ".ai": true,
  ".cdr": true,
  ".psd": true,
  ".zip": true,
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES },
});

async function generateOrderCode(tx: Prisma.TransactionClient): Promise<string> {
  const { year } = getJakartaParts();
  const prefix = `NCV-${year}-`;
  const last = await tx.order.findFirst({
    where: { code: { startsWith: prefix } },
    orderBy: { code: "desc" },
    select: { code: true },
  });
  const lastSeq = last ? Number(last.code.slice(prefix.length)) : 0;
  const nextSeq = (Number.isFinite(lastSeq) ? lastSeq : 0) + 1;
  return `${prefix}${String(nextSeq).padStart(4, "0")}`;
}

export const ordersRouter = Router();

ordersRouter.get("/", requireAuth(), async (req: AuthedRequest, res) => {
  const user = req.user!;
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const status = typeof req.query.status === "string" ? req.query.status : "ALL";
  const statusFilter = status && status !== "ALL" ? (status as OrderStatus) : undefined;

  const orders = await prisma.order.findMany({
    where: {
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(q
        ? { OR: [{ code: { contains: q } }, { customer: { name: { contains: q } } }] }
        : {}),
      ...(user.role === "PRODUCTION" ? { assignments: { some: { userId: user.id } } } : {}),
    },
    include: {
      customer: { select: { id: true, name: true, phone: true } },
      items: { select: { quantity: true } },
      productionLogs: { select: { qtyDone: true, qtyReject: true } },
      assignments: { include: { user: { select: { id: true, name: true } } } },
    },
    orderBy: [{ deadline: "asc" }, { createdAt: "desc" }],
  });

  const now = new Date();
  res.json({
    orders: orders.map((o) => {
      const totalQty = o.items.reduce((sum, i) => sum + i.quantity, 0);
      const doneQty = o.productionLogs.reduce((sum, l) => sum + l.qtyDone, 0);
      const totalAmount = Number(o.totalAmount);
      const paidAmount = Number(o.paidAmount);
      return {
        ...o,
        totalAmount,
        paidAmount,
        remainingAmount: Math.max(0, totalAmount - paidAmount),
        totalQty,
        doneQty,
        progressPct: totalQty > 0 ? Math.min(100, Math.round((doneQty / totalQty) * 100)) : 0,
        nearDeadline: isNearDeadline(o.deadline, o.status as OrderStatusType, now),
      };
    }),
  });
});

ordersRouter.get("/production-tasks", requireAuth(), async (req: AuthedRequest, res) => {
  const user = req.user!;
  const orders = await prisma.order.findMany({
    where: {
      status: { in: ["BARU", "DESAIN", "PROSES", "QC"] },
      ...(user.role === "PRODUCTION" ? { assignments: { some: { userId: user.id } } } : {}),
    },
    include: {
      customer: { select: { name: true } },
      items: { select: { productName: true, variant: true, quantity: true } },
      productionLogs: { select: { qtyDone: true, qtyReject: true } },
      assignments: { include: { user: { select: { id: true, name: true } } } },
    },
    orderBy: { deadline: "asc" },
  });

  res.json({
    tasks: orders.map((o) => {
      const totalQty = o.items.reduce((s, i) => s + i.quantity, 0);
      const doneQty = o.productionLogs.reduce((s, l) => s + l.qtyDone, 0);
      const rejectQty = o.productionLogs.reduce((s, l) => s + l.qtyReject, 0);
      return {
        id: o.id,
        code: o.code,
        customerName: o.customer.name,
        status: o.status,
        deadline: o.deadline,
        nearDeadline: isNearDeadline(o.deadline, o.status as OrderStatusType),
        totalQty,
        doneQty,
        rejectQty,
        progressPct: totalQty > 0 ? Math.min(100, Math.round((doneQty / totalQty) * 100)) : 0,
        itemsLabel: o.items.map((i) => `${i.productName} (${i.quantity})`).join(", "),
      };
    }),
  });
});

ordersRouter.get("/workers", requireAuth(["OWNER", "ADMIN"]), async (_req, res) => {
  const workers = await prisma.user.findMany({
    where: { deletedAt: null, isActive: true, role: "PRODUCTION" },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  res.json({ workers });
});

ordersRouter.get("/:id", requireAuth(), async (req: AuthedRequest, res) => {
  const user = req.user!;
  const id = String(req.params.id);
  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      customer: true,
      createdBy: { select: { id: true, name: true } },
      items: { orderBy: { createdAt: "asc" } },
      statusLogs: {
        include: { changedBy: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
      },
      assignments: {
        include: { user: { select: { id: true, name: true, email: true, role: true } } },
        orderBy: { assignedAt: "asc" },
      },
      productionLogs: {
        include: { user: { select: { id: true, name: true } } },
        orderBy: { loggedAt: "desc" },
      },
      payments: {
        include: { receivedBy: { select: { id: true, name: true } } },
        orderBy: { paidAt: "desc" },
      },
      files: {
        include: { uploadedBy: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!order) {
    res.status(404).json({ error: "Pesanan tidak ditemukan." });
    return;
  }
  if (user.role === "PRODUCTION" && !order.assignments.some((a) => a.userId === user.id)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }

  const totalQty = order.items.reduce((s, i) => s + i.quantity, 0);
  const doneQty = order.productionLogs.reduce((s, l) => s + l.qtyDone, 0);
  const rejectQty = order.productionLogs.reduce((s, l) => s + l.qtyReject, 0);
  const totalAmount = Number(order.totalAmount);
  const paidAmount = Number(order.paidAmount);

  res.json({
    order: {
      id: order.id,
      code: order.code,
      status: order.status,
      deadline: order.deadline,
      totalAmount,
      paidAmount,
      remainingAmount: Math.max(0, totalAmount - paidAmount),
      totalQty,
      doneQty,
      rejectQty,
      progressPct: totalQty > 0 ? Math.min(100, Math.round((doneQty / totalQty) * 100)) : 0,
      notes: order.notes,
      customer: {
        name: order.customer.name,
        phone: order.customer.phone,
        company: order.customer.company,
      },
      items: order.items.map((i) => ({
        ...i,
        unitPrice: Number(i.unitPrice),
        subtotal: Number(i.subtotal),
      })),
      statusLogs: order.statusLogs.map((l) => ({
        id: l.id,
        fromStatus: l.fromStatus,
        toStatus: l.toStatus,
        note: l.note,
        createdAt: l.createdAt,
        changedByName: l.changedBy.name,
      })),
      assignments: order.assignments.map((a) => ({
        userId: a.userId,
        name: a.user.name,
        role: a.user.role,
      })),
      payments: order.payments.map((p) => ({
        id: p.id,
        amount: Number(p.amount),
        method: p.method,
        note: p.note,
        paidAt: p.paidAt,
        receivedByName: p.receivedBy.name,
      })),
      files: order.files.map((f) => ({
        id: f.id,
        fileName: f.fileName,
        fileSize: f.fileSize,
        createdAt: f.createdAt,
        uploadedByName: f.uploadedBy.name,
      })),
    },
  });
});

ordersRouter.post("/", requireAuth(["OWNER", "ADMIN"]), async (req: AuthedRequest, res) => {
  const parsed = createOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Input tidak valid" });
    return;
  }

  const customer = await prisma.customer.findFirst({
    where: { id: parsed.data.customerId, deletedAt: null },
    select: { id: true },
  });
  if (!customer) {
    res.status(404).json({ error: "Pelanggan tidak ditemukan." });
    return;
  }

  const deadlineDate = new Date(parsed.data.deadline);
  if (Number.isNaN(deadlineDate.getTime())) {
    res.status(400).json({ error: "Format deadline tidak valid." });
    return;
  }

  const { subtotals, total } = calculateOrderTotals(parsed.data.items);

  const created = await prisma.$transaction(async (tx) => {
    const code = await generateOrderCode(tx);
    return tx.order.create({
      data: {
        code,
        customerId: parsed.data.customerId,
        status: "BARU",
        deadline: deadlineDate,
        totalAmount: new Prisma.Decimal(total),
        paidAmount: new Prisma.Decimal(0),
        notes: parsed.data.notes || null,
        createdById: req.user!.id,
        items: {
          create: parsed.data.items.map((item, idx) => ({
            productName: item.productName,
            variant: item.variant || null,
            quantity: item.quantity,
            unitPrice: new Prisma.Decimal(item.unitPrice),
            subtotal: new Prisma.Decimal(subtotals[idx] ?? 0),
          })),
        },
        statusLogs: {
          create: {
            fromStatus: null,
            toStatus: "BARU",
            note: "Pesanan dibuat",
            changedById: req.user!.id,
          },
        },
      },
      select: { id: true, code: true },
    });
  });

  res.status(201).json({
    ok: true,
    id: created.id,
    code: created.code,
    message: `Pesanan ${created.code} berhasil dibuat.`,
  });
});

ordersRouter.put("/:id/items", requireAuth(["OWNER", "ADMIN"]), async (req, res) => {
  const orderId = String(req.params.id);
  const parsed = updateOrderItemsSchema.safeParse({ ...req.body, orderId });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Input tidak valid" });
    return;
  }

  const { subtotals, total } = calculateOrderTotals(parsed.data.items);
  try {
    await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId }, select: { id: true, status: true } });
      if (!order) throw new Error("Pesanan tidak ditemukan.");
      if (order.status === "DIAMBIL" || order.status === "BATAL") {
        throw new Error("Item pesanan yang sudah diambil/dibatalkan tidak dapat diubah.");
      }
      await tx.orderItem.deleteMany({ where: { orderId } });
      await tx.orderItem.createMany({
        data: parsed.data.items.map((item, idx) => ({
          orderId,
          productName: item.productName,
          variant: item.variant || null,
          quantity: item.quantity,
          unitPrice: new Prisma.Decimal(item.unitPrice),
          subtotal: new Prisma.Decimal(subtotals[idx] ?? 0),
        })),
      });
      await tx.order.update({ where: { id: orderId }, data: { totalAmount: new Prisma.Decimal(total) } });
    });
    res.json({ ok: true, total, message: "Item pesanan diperbarui." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Gagal memperbarui item." });
  }
});

ordersRouter.post("/:id/status", requireAuth(["OWNER", "ADMIN"]), async (req: AuthedRequest, res) => {
  const orderId = String(req.params.id);
  const parsed = changeOrderStatusSchema.safeParse({ ...req.body, orderId });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Input tidak valid" });
    return;
  }

  const actor = req.user!;
  try {
    await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order) throw new Error("Pesanan tidak ditemukan.");

      const fromStatus = order.status as OrderStatusType;
      const toStatus = parsed.data.toStatus as OrderStatusType;

      if (!canTransitionOrderStatus(fromStatus, toStatus)) {
        throw new Error(`Transisi status dari ${fromStatus} ke ${toStatus} tidak diizinkan.`);
      }

      if (toStatus === "DIAMBIL") {
        const pickupCheck = canMarkOrderPickedUp(
          Number(order.totalAmount),
          Number(order.paidAmount),
          actor.role,
          Boolean(parsed.data.overrideUnpaid)
        );
        if (!pickupCheck.allowed) {
          throw new Error(pickupCheck.reason ?? "Pesanan belum lunas.");
        }
      }

      await tx.order.update({ where: { id: order.id }, data: { status: parsed.data.toStatus } });
      const overrideNote =
        toStatus === "DIAMBIL" && parsed.data.overrideUnpaid && actor.role === "OWNER"
          ? " [Override OWNER belum lunas]"
          : "";

      await tx.orderStatusLog.create({
        data: {
          orderId: order.id,
          fromStatus: order.status,
          toStatus: parsed.data.toStatus,
          note: `${parsed.data.note || "Perubahan status"}${overrideNote}`,
          changedById: actor.id,
        },
      });
    });

    res.json({ ok: true, status: parsed.data.toStatus, message: `Status pesanan diubah ke ${parsed.data.toStatus}.` });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Gagal mengubah status." });
  }
});

ordersRouter.post("/:id/assign", requireAuth(["OWNER", "ADMIN"]), async (req: AuthedRequest, res) => {
  const orderId = String(req.params.id);
  const parsed = assignWorkerSchema.safeParse({ ...req.body, orderId });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Input tidak valid" });
    return;
  }

  const worker = await prisma.user.findFirst({
    where: { id: parsed.data.userId, deletedAt: null, isActive: true },
    select: { id: true },
  });
  if (!worker) {
    res.status(404).json({ error: "Karyawan tidak aktif atau tidak ditemukan." });
    return;
  }

  const existing = await prisma.orderAssignment.findUnique({
    where: { orderId_userId: { orderId, userId: parsed.data.userId } },
  });
  if (existing) {
    res.status(409).json({ error: "Karyawan sudah ditugaskan pada pesanan ini." });
    return;
  }

  const created = await prisma.orderAssignment.create({
    data: { orderId, userId: parsed.data.userId, assignedById: req.user!.id },
    select: { id: true },
  });
  res.status(201).json({ ok: true, id: created.id, message: "Karyawan berhasil ditugaskan." });
});

ordersRouter.delete("/:id/assign/:userId", requireAuth(["OWNER", "ADMIN"]), async (req, res) => {
  const orderId = String(req.params.id);
  const userId = String(req.params.userId);
  await prisma.orderAssignment.delete({ where: { orderId_userId: { orderId, userId } } });
  res.json({ ok: true, message: "Penugasan dihapus." });
});

ordersRouter.post("/:id/output", requireAuth(), async (req: AuthedRequest, res) => {
  const orderId = String(req.params.id);
  const parsed = logOutputSchema.safeParse({ ...req.body, orderId });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Input tidak valid" });
    return;
  }
  if (parsed.data.qtyDone === 0 && parsed.data.qtyReject === 0) {
    res.status(400).json({ error: "Isi minimal qty selesai atau reject lebih dari 0." });
    return;
  }

  const actor = req.user!;
  try {
    const progressPct = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: {
          items: { select: { quantity: true } },
          productionLogs: { select: { qtyDone: true } },
          assignments: { select: { userId: true } },
        },
      });
      if (!order) throw new Error("Pesanan tidak ditemukan.");
      if (order.status === "BATAL" || order.status === "DIAMBIL") {
        throw new Error("Pesanan sudah selesai/dibatalkan.");
      }
      if (actor.role === "PRODUCTION" && !order.assignments.some((a) => a.userId === actor.id)) {
        throw new Error("Kamu tidak ditugaskan pada pesanan ini.");
      }

      const orderedQty = order.items.reduce((s, i) => s + i.quantity, 0);
      const existingDone = order.productionLogs.reduce((s, l) => s + l.qtyDone, 0);
      const check = canRecordProductionOutput(orderedQty, existingDone, parsed.data.qtyDone);
      if (!check.allowed) throw new Error(check.reason ?? "Output melebihi target pesanan.");

      await tx.productionLog.create({
        data: {
          orderId: order.id,
          userId: actor.id,
          qtyDone: parsed.data.qtyDone,
          qtyReject: parsed.data.qtyReject,
          note: parsed.data.note || null,
        },
      });
      const newDone = existingDone + parsed.data.qtyDone;
      return orderedQty > 0 ? Math.min(100, Math.round((newDone / orderedQty) * 100)) : 0;
    });

    res.status(201).json({ ok: true, progressPct, message: `Output produksi dicatat (${progressPct}%).` });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Gagal mencatat output." });
  }
});

ordersRouter.post("/:id/payments", requireAuth(["OWNER", "ADMIN"]), async (req: AuthedRequest, res) => {
  const orderId = String(req.params.id);
  const parsed = addPaymentSchema.safeParse({ ...req.body, orderId });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Input tidak valid" });
    return;
  }

  const amountDec = new Prisma.Decimal(parsed.data.amount);
  try {
    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order) throw new Error("Pesanan tidak ditemukan.");
      if (order.status === "BATAL") {
        throw new Error("Tidak dapat mencatat pembayaran pada pesanan batal.");
      }
      const currentRemaining = order.totalAmount.minus(order.paidAmount);
      if (amountDec.greaterThan(currentRemaining)) {
        throw new Error(
          `Nominal melebihi sisa tagihan (Rp ${Number(currentRemaining).toLocaleString("id-ID")}).`
        );
      }

      await tx.payment.create({
        data: {
          orderId: order.id,
          amount: amountDec,
          method: parsed.data.method,
          note: parsed.data.note || null,
          receivedById: req.user!.id,
        },
      });

      const updated = await tx.order.update({
        where: { id: order.id },
        data: { paidAmount: { increment: amountDec } },
      });

      const paidAmount = Number(updated.paidAmount);
      const remaining = Math.max(0, Number(updated.totalAmount) - paidAmount);
      return { paidAmount, remaining };
    });

    res.status(201).json({ ok: true, ...result, message: "Pembayaran berhasil dicatat." });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Gagal mencatat pembayaran." });
  }
});

ordersRouter.post(
  "/:id/files",
  requireAuth(["OWNER", "ADMIN"]),
  upload.single("file"),
  async (req: AuthedRequest, res) => {
    const orderId = String(req.params.id);
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true } });
    if (!order) {
      res.status(404).json({ error: "Pesanan tidak ditemukan" });
      return;
    }

    const file = req.file;
    if (!file) {
      res.status(400).json({ error: "File wajib dipilih" });
      return;
    }

    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXT[ext]) {
      res.status(400).json({
        error:
          "Format file tidak didukung. Gunakan PNG, JPG, WEBP, PDF, SVG, AI, CDR, PSD, atau ZIP.",
      });
      return;
    }

    const uploadRoot = process.env.UPLOAD_DIR
      ? path.resolve(process.env.UPLOAD_DIR)
      : path.resolve(import.meta.dirname, "../../../uploads");
    const orderDir = path.join(uploadRoot, orderId);
    await mkdir(orderDir, { recursive: true });

    const safeFileName = `${crypto.randomUUID()}${ext}`;
    const storedAbs = path.join(orderDir, safeFileName);
    const storedRel = path.join(orderId, safeFileName);
    await writeFile(storedAbs, file.buffer);

    const created = await prisma.orderFile.create({
      data: {
        orderId,
        fileName: path.basename(file.originalname),
        storedPath: storedRel,
        mimeType: file.mimetype || "application/octet-stream",
        fileSize: file.size,
        uploadedById: req.user!.id,
      },
    });

    res.status(201).json({ ok: true, file: created });
  }
);

ordersRouter.get("/:id/files/:fileId", requireAuth(), async (req: AuthedRequest, res) => {
  const user = req.user!;
  const orderId = String(req.params.id);
  const fileId = String(req.params.fileId);

  const record = await prisma.orderFile.findFirst({ where: { id: fileId, orderId } });
  if (!record) {
    res.status(404).json({ error: "File tidak ditemukan" });
    return;
  }

  if (user.role === "PRODUCTION") {
    const assigned = await prisma.orderAssignment.findUnique({
      where: { orderId_userId: { orderId, userId: user.id } },
    });
    if (!assigned) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
  }

  const uploadRoot = process.env.UPLOAD_DIR
    ? path.resolve(process.env.UPLOAD_DIR)
    : path.resolve(import.meta.dirname, "../../../uploads");
  const absPath = path.resolve(uploadRoot, record.storedPath);
  if (!absPath.startsWith(uploadRoot + path.sep)) {
    res.status(400).json({ error: "Invalid path" });
    return;
  }

  try {
    const data = await readFile(absPath);
    res.setHeader("Content-Type", record.mimeType || "application/octet-stream");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${encodeURIComponent(record.fileName)}"`
    );
    res.send(data);
  } catch {
    res.status(404).json({ error: "File fisik tidak ditemukan" });
  }
});

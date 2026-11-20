import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth, type AuthedRequest } from "../lib/auth.js";
import {
  evaluateStockLevel,
  isNearDeadline,
  type OrderStatusType,
} from "../lib/utils/business-rules.js";
import { getJakartaDateOnly, getJakartaParts } from "../lib/utils/format.js";

export const reportsRouter = Router();

reportsRouter.get("/dashboard", requireAuth(), async (req: AuthedRequest, res) => {
  const user = req.user!;
  const canSeeFinance = user.role !== "PRODUCTION";
  const today = getJakartaDateOnly();
  const now = new Date();
  const sevenDaysAgo = new Date(now);
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);

  const [
    presentToday,
    lateToday,
    totalActiveEmployees,
    activeOrders,
    materials,
    prodLogs,
    unpaidOrders,
  ] = await Promise.all([
    prisma.attendance.count({ where: { date: today, status: "HADIR" } }),
    prisma.attendance.count({ where: { date: today, status: "TERLAMBAT" } }),
    prisma.user.count({ where: { deletedAt: null, isActive: true } }),
    prisma.order.findMany({
      where: {
        status: { in: ["BARU", "DESAIN", "PROSES", "QC"] },
        ...(user.role === "PRODUCTION" ? { assignments: { some: { userId: user.id } } } : {}),
      },
      include: {
        customer: { select: { name: true } },
        items: { select: { quantity: true } },
        productionLogs: { select: { qtyDone: true } },
      },
      orderBy: { deadline: "asc" },
    }),
    prisma.material.findMany({ where: { deletedAt: null } }),
    prisma.productionLog.findMany({
      where: { loggedAt: { gte: sevenDaysAgo } },
      select: { loggedAt: true, qtyDone: true },
    }),
    canSeeFinance
      ? prisma.order.findMany({
          where: { status: { not: "BATAL" } },
          select: { totalAmount: true, paidAmount: true },
        })
      : Promise.resolve([]),
  ]);

  const mappedActiveOrders = activeOrders.map((o) => {
    const totalQty = o.items.reduce((s, i) => s + i.quantity, 0);
    const doneQty = o.productionLogs.reduce((s, l) => s + l.qtyDone, 0);
    return {
      id: o.id,
      code: o.code,
      customerName: o.customer.name,
      status: o.status,
      deadline: o.deadline,
      totalAmount: Number(o.totalAmount),
      totalQty,
      doneQty,
      nearDeadline: isNearDeadline(o.deadline, o.status as OrderStatusType, now),
      progressPct: totalQty > 0 ? Math.min(100, Math.round((doneQty / totalQty) * 100)) : 0,
    };
  });

  const targetQty = mappedActiveOrders.reduce((s, o) => s + o.totalQty, 0);
  const doneQty = mappedActiveOrders.reduce((s, o) => s + o.doneQty, 0);

  const lowStockItems = materials
    .map((m) => ({
      id: m.id,
      name: m.name,
      unit: m.unit,
      currentStock: Number(m.currentStock),
      minStock: Number(m.minStock),
      alertStatus: evaluateStockLevel(Number(m.currentStock), Number(m.minStock)),
    }))
    .filter((m) => m.alertStatus !== "AMAN");

  const DAY_LABELS = ["M", "S", "S", "R", "K", "J", "S"];
  const outputByDay: Array<{ iso: string; label: string; value: number }> = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    outputByDay.push({ iso: getJakartaParts(d).isoDate, label: DAY_LABELS[d.getDay()] ?? "", value: 0 });
  }
  for (const l of prodLogs) {
    const bucket = outputByDay.find((b) => b.iso === getJakartaParts(l.loggedAt).isoDate);
    if (bucket) bucket.value += l.qtyDone;
  }

  const unpaidTotal = unpaidOrders.reduce(
    (s, o) => s + Math.max(0, Number(o.totalAmount) - Number(o.paidAmount)),
    0
  );

  res.json({
    sprint: 3,
    canSeeFinance,
    target: { done: doneQty, total: targetQty },
    attendance: { present: presentToday, late: lateToday, total: totalActiveEmployees },
    counts: {
      activeOrders: mappedActiveOrders.length,
      nearDeadline: mappedActiveOrders.filter((o) => o.nearDeadline).length,
      lowStock: lowStockItems.length,
    },
    activeOrders: mappedActiveOrders.slice(0, 6),
    lowStockItems,
    unpaidTotal,
    outputByDay,
  });
});

reportsRouter.get("/productivity", requireAuth(["OWNER", "ADMIN"]), async (req, res) => {
  const parts = getJakartaParts();
  const fromIso = typeof req.query.from === "string" && req.query.from
    ? req.query.from
    : `${parts.year}-${String(parts.month).padStart(2, "0")}-01`;
  const toIso = typeof req.query.to === "string" && req.query.to
    ? req.query.to
    : parts.isoDate;

  const from = new Date(`${fromIso}T00:00:00.000Z`);
  const to = new Date(`${toIso}T23:59:59.999Z`);

  const [workers, logs] = await Promise.all([
    prisma.user.findMany({
      where: { deletedAt: null, isActive: true, role: "PRODUCTION" },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.productionLog.findMany({
      where: { loggedAt: { gte: from, lte: to } },
      include: { user: { select: { id: true, name: true } } },
    }),
  ]);

  const byUser = new Map<
    string,
    { userId: string; name: string; totalDone: number; totalReject: number; logsCount: number }
  >();
  for (const w of workers) {
    byUser.set(w.id, { userId: w.id, name: w.name, totalDone: 0, totalReject: 0, logsCount: 0 });
  }
  for (const l of logs) {
    const row = byUser.get(l.userId) ?? {
      userId: l.userId,
      name: l.user.name,
      totalDone: 0,
      totalReject: 0,
      logsCount: 0,
    };
    row.totalDone += l.qtyDone;
    row.totalReject += l.qtyReject;
    row.logsCount += 1;
    byUser.set(l.userId, row);
  }

  const rows = Array.from(byUser.values()).map((r) => {
    const total = r.totalDone + r.totalReject;
    return {
      ...r,
      rejectRatePct: total > 0 ? Math.round((r.totalReject / total) * 1000) / 10 : 0,
    };
  });

  res.json({ fromDate: fromIso, toDate: toIso, rows });
});

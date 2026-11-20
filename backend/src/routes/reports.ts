import { Router } from "express";
import ExcelJS from "exceljs";
import React from "react";
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { prisma } from "../lib/prisma.js";
import { requireAuth, type AuthedRequest } from "../lib/auth.js";
import {
  evaluateStockLevel,
  isNearDeadline,
  type OrderStatusType,
} from "../lib/utils/business-rules.js";
import {
  formatDateWIB,
  formatRupiah,
  getJakartaDateOnly,
  getJakartaParts,
} from "../lib/utils/format.js";

const pdfStyles = StyleSheet.create({
  page: { padding: 28, fontSize: 10, fontFamily: "Helvetica", color: "#0F172A" },
  title: { fontSize: 16, fontWeight: "bold", marginBottom: 4 },
  subtitle: { fontSize: 10, color: "#475569", marginBottom: 14 },
  summaryRow: { flexDirection: "row", gap: 12, marginBottom: 16 },
  box: { flex: 1, padding: 8, borderWidth: 1, borderColor: "#CBD5E1", borderRadius: 4 },
  boxLabel: { fontSize: 8, color: "#475569", marginBottom: 2 },
  boxVal: { fontSize: 12, fontWeight: "bold" },
  sectionTitle: { fontSize: 11, fontWeight: "bold", marginTop: 10, marginBottom: 6 },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: "#F1F5F9",
    padding: 6,
    borderBottomWidth: 1,
    borderBottomColor: "#CBD5E1",
    fontWeight: "bold",
  },
  tableRow: {
    flexDirection: "row",
    padding: 6,
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  colCode: { width: "24%" },
  colCust: { width: "32%" },
  colStatus: { width: "16%" },
  colAmt: { width: "28%", textAlign: "right" },
});

async function buildMonthlyReport(month: number, year: number) {
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));

  const [orders, payments, stockMovements] = await Promise.all([
    prisma.order.findMany({
      where: { createdAt: { gte: start, lte: end }, status: { not: "BATAL" } },
      include: { customer: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.payment.findMany({
      where: { paidAt: { gte: start, lte: end } },
      include: { order: { select: { code: true } } },
      orderBy: { paidAt: "desc" },
    }),
    prisma.stockMovement.findMany({
      where: { createdAt: { gte: start, lte: end } },
      include: { material: { select: { name: true, unit: true, category: true } } },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const totalOrderValue = orders.reduce((s, o) => s + Number(o.totalAmount), 0);
  const totalPaymentsReceived = payments.reduce((s, p) => s + Number(p.amount), 0);

  const materialUsageMap = new Map<
    string,
    { materialId: string; name: string; unit: string; category: string; totalIn: number; totalOut: number }
  >();
  for (const mv of stockMovements) {
    const entry = materialUsageMap.get(mv.materialId) ?? {
      materialId: mv.materialId,
      name: mv.material.name,
      unit: mv.material.unit,
      category: mv.material.category,
      totalIn: 0,
      totalOut: 0,
    };
    if (mv.type === "IN") entry.totalIn += Number(mv.qty);
    if (mv.type === "OUT") entry.totalOut += Number(mv.qty);
    materialUsageMap.set(mv.materialId, entry);
  }

  return {
    month,
    year,
    totalOrders: orders.length,
    totalOrderValue,
    totalPaymentsReceived,
    orders: orders.map((o) => ({
      id: o.id,
      code: o.code,
      customerName: o.customer.name,
      status: o.status,
      totalAmount: Number(o.totalAmount),
      paidAmount: Number(o.paidAmount),
      createdAt: o.createdAt,
    })),
    payments: payments.map((p) => ({
      id: p.id,
      orderCode: p.order.code,
      amount: Number(p.amount),
      method: p.method,
      paidAt: p.paidAt,
    })),
    materialSummary: Array.from(materialUsageMap.values()),
  };
}

export const reportsRouter = Router();

reportsRouter.get("/dashboard", requireAuth(), async (req: AuthedRequest, res) => {
  const user = req.user!;
  const canSeeFinance = user.role !== "PRODUCTION";
  const today = getJakartaDateOnly();
  const now = new Date();
  const { year, month } = getJakartaParts(now);
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const prevMonthStart = new Date(Date.UTC(year, month - 2, 1));
  const fourMonthsStart = new Date(Date.UTC(year, month - 4, 1));
  const sevenDaysAgo = new Date(now);
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);

  const [
    presentToday,
    lateToday,
    totalActiveEmployees,
    activeOrders,
    materials,
    recentPayments,
    recentOrders,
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
    canSeeFinance
      ? prisma.payment.findMany({
          where: { paidAt: { gte: fourMonthsStart } },
          select: { paidAt: true, amount: true, method: true },
        })
      : Promise.resolve([]),
    canSeeFinance
      ? prisma.order.findMany({
          where: { createdAt: { gte: prevMonthStart }, status: { not: "BATAL" } },
          select: { createdAt: true, status: true },
        })
      : Promise.resolve([]),
    prisma.productionLog.findMany({
      where: { loggedAt: { gte: monthStart < sevenDaysAgo ? monthStart : sevenDaysAgo } },
      select: { loggedAt: true, qtyDone: true, qtyReject: true },
    }),
    canSeeFinance
      ? prisma.order.findMany({
          where: { status: { not: "BATAL" } },
          select: { totalAmount: true, paidAmount: true },
        })
      : Promise.resolve([]),
  ]);

  const monthKey = (d: Date) => {
    const p = getJakartaParts(d);
    return `${p.year}-${String(p.month).padStart(2, "0")}`;
  };
  const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const revenueByMonth: Array<{ label: string; key: string; value: number }> = [];
  for (let i = 3; i >= 0; i--) {
    const d = new Date(Date.UTC(year, month - 1 - i, 1));
    revenueByMonth.push({
      label: MONTH_LABELS[d.getUTCMonth()] ?? "",
      key: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`,
      value: 0,
    });
  }
  const methodTotals: Record<string, number> = { TRANSFER: 0, TUNAI: 0, QRIS: 0 };
  const todayIso = getJakartaParts(now).isoDate;
  const yesterdayIso = getJakartaParts(new Date(now.getTime() - 86400000)).isoDate;
  let paymentsToday = 0;
  let paymentsYesterday = 0;
  for (const p of recentPayments) {
    const amt = Number(p.amount);
    const bucket = revenueByMonth.find((m) => m.key === monthKey(p.paidAt));
    if (bucket) bucket.value += amt;
    if (monthKey(p.paidAt) === monthKey(now)) {
      methodTotals[p.method] = (methodTotals[p.method] ?? 0) + amt;
    }
    const iso = getJakartaParts(p.paidAt).isoDate;
    if (iso === todayIso) paymentsToday += amt;
    if (iso === yesterdayIso) paymentsYesterday += amt;
  }
  const monthlyRevenue = revenueByMonth[3]?.value ?? 0;
  const prevMonthRevenue = revenueByMonth[2]?.value ?? 0;
  const methodRows = (["TRANSFER", "TUNAI", "QRIS"] as const).map((method) => {
    const value = methodTotals[method] ?? 0;
    return { method, value, pct: monthlyRevenue > 0 ? Math.round((value / monthlyRevenue) * 100) : 0 };
  });

  const isDone = (s: string) => s === "SELESAI" || s === "DIAMBIL";
  const thisMonthOrders = recentOrders.filter((o) => monthKey(o.createdAt) === monthKey(now));
  const prevMonthOrders = recentOrders.filter((o) => monthKey(o.createdAt) !== monthKey(now));
  const pct = (done: number, total: number) => (total > 0 ? Math.round((done / total) * 100) : 0);
  const completionPct = pct(thisMonthOrders.filter((o) => isDone(o.status)).length, thisMonthOrders.length);
  const prevCompletionPct = pct(prevMonthOrders.filter((o) => isDone(o.status)).length, prevMonthOrders.length);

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

  const stock = materials.map((m) => ({
    id: m.id,
    name: m.name,
    unit: m.unit,
    currentStock: Number(m.currentStock),
    minStock: Number(m.minStock),
    alertStatus: evaluateStockLevel(Number(m.currentStock), Number(m.minStock)),
  }));
  const lowStockItems = stock.filter((m) => m.alertStatus !== "AMAN");
  const stockHealthPct = stock.length > 0 ? Math.round(((stock.length - lowStockItems.length) / stock.length) * 100) : 100;

  const DAY_LABELS = ["M", "S", "S", "R", "K", "J", "S"];
  const outputByDay: Array<{ iso: string; label: string; value: number }> = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    outputByDay.push({ iso: getJakartaParts(d).isoDate, label: DAY_LABELS[d.getDay()] ?? "", value: 0 });
  }
  let monthDone = 0;
  let monthReject = 0;
  for (const l of prodLogs) {
    const bucket = outputByDay.find((b) => b.iso === getJakartaParts(l.loggedAt).isoDate);
    if (bucket) bucket.value += l.qtyDone;
    if (monthKey(l.loggedAt) === monthKey(now)) {
      monthDone += l.qtyDone;
      monthReject += l.qtyReject;
    }
  }
  const rejectRatePct = pct(monthReject, monthDone + monthReject);
  const unpaidTotal = unpaidOrders.reduce(
    (s, o) => s + Math.max(0, Number(o.totalAmount) - Number(o.paidAmount)),
    0
  );
  const attendancePct = pct(presentToday + lateToday, totalActiveEmployees);

  res.json({
    canSeeFinance,
    revenue: {
      monthly: monthlyRevenue,
      delta: monthlyRevenue - prevMonthRevenue,
      byMonth: revenueByMonth,
      methods: methodRows,
    },
    completion: { pct: completionPct, delta: completionPct - prevCompletionPct, total: thisMonthOrders.length },
    target: { done: doneQty, total: targetQty },
    attendance: { present: presentToday, late: lateToday, total: totalActiveEmployees, pct: attendancePct },
    counts: {
      activeOrders: mappedActiveOrders.length,
      nearDeadline: mappedActiveOrders.filter((o) => o.nearDeadline).length,
      lowStock: lowStockItems.length,
    },
    activeOrders: mappedActiveOrders.slice(0, 5),
    lowStockItems: lowStockItems.slice(0, 4),
    gauges: { progressPct: pct(doneQty, targetQty), stockHealthPct, attendancePct, rejectRatePct },
    cash: { today: paymentsToday, yesterday: paymentsYesterday, unpaid: unpaidTotal },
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

reportsRouter.get("/monthly", requireAuth(["OWNER", "ADMIN"]), async (req, res) => {
  const nowParts = getJakartaParts();
  const month = Number(req.query.month) || nowParts.month;
  const year = Number(req.query.year) || nowParts.year;
  const report = await buildMonthlyReport(month, year);
  res.json(report);
});

reportsRouter.get("/export/:type", requireAuth(["OWNER", "ADMIN"]), async (req, res) => {
  const type = String(req.params.type);
  const nowParts = getJakartaParts();
  const month = Number(req.query.month) || nowParts.month;
  const year = Number(req.query.year) || nowParts.year;

  const report = await buildMonthlyReport(month, year);

  if (type === "excel") {
    const wb = new ExcelJS.Workbook();
    wb.creator = "Nacova Ops";

    const wsOrders = wb.addWorksheet("Pesanan & Omzet");
    wsOrders.columns = [
      { header: "Kode", key: "code", width: 18 },
      { header: "Pelanggan", key: "customer", width: 28 },
      { header: "Status", key: "status", width: 14 },
      { header: "Tanggal", key: "date", width: 16 },
      { header: "Total Tagihan", key: "total", width: 18 },
      { header: "Terbayar", key: "paid", width: 18 },
    ];
    for (const o of report.orders) {
      wsOrders.addRow({
        code: o.code,
        customer: o.customerName,
        status: o.status,
        date: formatDateWIB(o.createdAt),
        total: o.totalAmount,
        paid: o.paidAmount,
      });
    }
    wsOrders.addRow({});
    wsOrders.addRow({
      code: "TOTAL",
      total: report.totalOrderValue,
      paid: report.totalPaymentsReceived,
    });

    const wsMaterials = wb.addWorksheet("Pemakaian Bahan");
    wsMaterials.columns = [
      { header: "Bahan", key: "name", width: 28 },
      { header: "Kategori", key: "category", width: 18 },
      { header: "Satuan", key: "unit", width: 12 },
      { header: "Masuk (IN)", key: "inQty", width: 14 },
      { header: "Keluar (OUT)", key: "outQty", width: 14 },
    ];
    for (const m of report.materialSummary) {
      wsMaterials.addRow({
        name: m.name,
        category: m.category,
        unit: m.unit,
        inQty: m.totalIn,
        outQty: m.totalOut,
      });
    }

    const buf = await wb.xlsx.writeBuffer();
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="laporan-nacova-${year}-${String(month).padStart(2, "0")}.xlsx"`
    );
    res.send(Buffer.from(buf));
    return;
  }

  if (type === "pdf") {
    const doc = React.createElement(
      Document,
      null,
      React.createElement(
        Page,
        { size: "A4", style: pdfStyles.page },
        React.createElement(Text, { style: pdfStyles.title }, "Laporan Bulanan Sablon Nacova"),
        React.createElement(
          Text,
          { style: pdfStyles.subtitle },
          `Periode: ${String(month).padStart(2, "0")}/${year}`
        ),
        React.createElement(
          View,
          { style: pdfStyles.summaryRow },
          React.createElement(
            View,
            { style: pdfStyles.box },
            React.createElement(Text, { style: pdfStyles.boxLabel }, "Jumlah Pesanan"),
            React.createElement(Text, { style: pdfStyles.boxVal }, String(report.totalOrders))
          ),
          React.createElement(
            View,
            { style: pdfStyles.box },
            React.createElement(Text, { style: pdfStyles.boxLabel }, "Total Nilai Pesanan"),
            React.createElement(
              Text,
              { style: pdfStyles.boxVal },
              formatRupiah(report.totalOrderValue)
            )
          ),
          React.createElement(
            View,
            { style: pdfStyles.box },
            React.createElement(Text, { style: pdfStyles.boxLabel }, "Pembayaran Masuk"),
            React.createElement(
              Text,
              { style: pdfStyles.boxVal },
              formatRupiah(report.totalPaymentsReceived)
            )
          )
        ),
        React.createElement(Text, { style: pdfStyles.sectionTitle }, "Daftar Pesanan"),
        React.createElement(
          View,
          { style: pdfStyles.tableHeader },
          React.createElement(Text, { style: pdfStyles.colCode }, "Kode"),
          React.createElement(Text, { style: pdfStyles.colCust }, "Pelanggan"),
          React.createElement(Text, { style: pdfStyles.colStatus }, "Status"),
          React.createElement(Text, { style: pdfStyles.colAmt }, "Total")
        ),
        ...report.orders.map((o) =>
          React.createElement(
            View,
            { key: o.id, style: pdfStyles.tableRow },
            React.createElement(Text, { style: pdfStyles.colCode }, o.code),
            React.createElement(Text, { style: pdfStyles.colCust }, o.customerName),
            React.createElement(Text, { style: pdfStyles.colStatus }, o.status),
            React.createElement(Text, { style: pdfStyles.colAmt }, formatRupiah(o.totalAmount))
          )
        )
      )
    );

    const pdfBuf = await renderToBuffer(doc);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="laporan-nacova-${year}-${String(month).padStart(2, "0")}.pdf"`
    );
    res.send(Buffer.from(pdfBuf));
    return;
  }

  res.status(400).json({ error: "Tipe export tidak valid (gunakan excel atau pdf)" });
});

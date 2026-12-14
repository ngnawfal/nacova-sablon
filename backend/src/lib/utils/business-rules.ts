import { getJakartaParts } from "./format.js";

export type RoleType = "OWNER" | "ADMIN" | "PRODUCTION";
export type OrderStatusType = "BARU" | "DESAIN" | "PROSES" | "QC" | "SELESAI" | "DIAMBIL" | "BATAL";
export type StockLevelStatus = "HABIS" | "MENIPIS" | "AMAN";

export function parseTimeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 8 * 60;
  return h * 60 + m;
}

/**
 * BR-01: Determine HADIR vs TERLAMBAT based on Asia/Jakarta clock time vs work_start + tolerance.
 */
export function evaluateCheckInStatus(
  checkInAt: Date,
  workStartTime = "08:00",
  lateToleranceMin = 15
): "HADIR" | "TERLAMBAT" {
  const { hour, minute } = getJakartaParts(checkInAt);
  const checkInMinutes = hour * 60 + minute;
  const deadlineMinutes = parseTimeToMinutes(workStartTime) + lateToleranceMin;
  return checkInMinutes > deadlineMinutes ? "TERLAMBAT" : "HADIR";
}

/**
 * BR-02: Worked minutes between check-in and check-out.
 */
export function calculateWorkMinutes(checkInAt: Date, checkOutAt: Date): number {
  const diffMs = checkOutAt.getTime() - checkInAt.getTime();
  if (diffMs <= 0) return 0;
  return Math.floor(diffMs / 60000);
}

/**
 * BR-03: Count scheduled working days in (year, month 1..12) up to cutoffDate (inclusive).
 * workDaysCsv uses JS getDay(): 0=Sun, 1=Mon ... 6=Sat (default "1,2,3,4,5,6").
 */
export function countWorkingDaysInMonth(
  year: number,
  month: number,
  workDaysCsv = "1,2,3,4,5,6",
  cutoffDate: Date = new Date()
): number {
  const allowed = new Set(
    workDaysCsv
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
  );
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const { year: cy, month: cm, day: cd } = getJakartaParts(cutoffDate);

  let maxDay = daysInMonth;
  if (year > cy || (year === cy && month > cm)) {
    return 0;
  }
  if (year === cy && month === cm) {
    maxDay = Math.min(daysInMonth, cd);
  }

  let count = 0;
  for (let d = 1; d <= maxDay; d++) {
    const dayOfWeek = new Date(Date.UTC(year, month - 1, d)).getUTCDay();
    if (allowed.has(dayOfWeek)) count++;
  }
  return count;
}

/**
 * BR-05: Calculate order item subtotals and total using integer-cent rounding (no float drift).
 */
export function calculateOrderTotals(
  items: ReadonlyArray<{ quantity: number; unitPrice: number | string }>
): { subtotals: number[]; total: number } {
  let totalCents = 0;
  const subtotals = items.map((item) => {
    const qty = Math.max(0, Math.trunc(item.quantity));
    const unitCents = Math.round(Number(item.unitPrice) * 100);
    const subCents = qty * unitCents;
    totalCents += subCents;
    return subCents / 100;
  });
  return {
    subtotals,
    total: totalCents / 100,
  };
}

const FORWARD_ORDER_FLOW: OrderStatusType[] = [
  "BARU",
  "DESAIN",
  "PROSES",
  "QC",
  "SELESAI",
  "DIAMBIL",
];

/**
 * BR-04: Order status transitions move forward only; BATAL allowed only before SELESAI.
 */
export function canTransitionOrderStatus(
  from: OrderStatusType,
  to: OrderStatusType
): boolean {
  if (from === to) return false;
  if (from === "DIAMBIL" || from === "BATAL") return false;
  if (to === "BATAL") {
    return from === "BARU" || from === "DESAIN" || from === "PROSES" || from === "QC";
  }
  const fromIdx = FORWARD_ORDER_FLOW.indexOf(from);
  const toIdx = FORWARD_ORDER_FLOW.indexOf(to);
  return fromIdx !== -1 && toIdx !== -1 && toIdx > fromIdx;
}

/**
 * BR-06: Block DIAMBIL if remaining balance > 0 unless OWNER explicitly overrides.
 */
export function canMarkOrderPickedUp(
  totalAmount: number,
  paidAmount: number,
  role: RoleType,
  overrideUnpaid = false
): { allowed: boolean; remaining: number; reason?: string } {
  const remaining = Math.max(0, Math.round((totalAmount - paidAmount) * 100) / 100);
  if (remaining <= 0) {
    return { allowed: true, remaining: 0 };
  }
  if (role === "OWNER" && overrideUnpaid) {
    return { allowed: true, remaining };
  }
  return {
    allowed: false,
    remaining,
    reason:
      role === "OWNER"
        ? `Pesanan belum lunas (sisa tagihan Rp ${remaining.toLocaleString("id-ID")}). Centang override OWNER untuk tetap menandai DIAMBIL.`
        : `Pesanan tidak dapat diambil karena masih ada sisa tagihan (kecuali override OWNER).`,
  };
}

/**
 * US-08: Stock alert classification.
 */
export function evaluateStockLevel(
  currentStock: number,
  minStock: number
): StockLevelStatus {
  if (currentStock <= 0) return "HABIS";
  if (currentStock < minStock) return "MENIPIS";
  return "AMAN";
}

/**
 * BR-09: Cumulative qty_done cannot exceed total ordered quantity.
 */
export function canRecordProductionOutput(
  orderedQty: number,
  existingDoneQty: number,
  newDoneQty: number
): { allowed: boolean; remainingQty: number; reason?: string } {
  const remainingQty = Math.max(0, orderedQty - existingDoneQty);
  if (newDoneQty < 0) {
    return { allowed: false, remainingQty, reason: "Jumlah output tidak boleh negatif." };
  }
  if (existingDoneQty + newDoneQty > orderedQty) {
    return {
      allowed: false,
      remainingQty,
      reason: `Total output (${existingDoneQty + newDoneQty}) melebihi jumlah pesanan (${orderedQty}). Sisa target: ${remainingQty}.`,
    };
  }
  return { allowed: true, remainingQty: orderedQty - (existingDoneQty + newDoneQty) };
}

/**
 * BR-10: Near deadline within thresholdDays (default 2 days) for active orders.
 */
export function isNearDeadline(
  deadline: Date,
  status: OrderStatusType,
  now: Date = new Date(),
  thresholdDays = 2
): boolean {
  if (status === "SELESAI" || status === "DIAMBIL" || status === "BATAL") {
    return false;
  }
  const diffMs = deadline.getTime() - now.getTime();
  return diffMs <= thresholdDays * 24 * 60 * 60 * 1000;
}

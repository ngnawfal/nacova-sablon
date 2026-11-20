import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { gzipSync } from "node:zlib";
import { BackupKind } from "@prisma/client";
import { prisma } from "./prisma.js";
import { getJakartaParts } from "./utils/format.js";

export function getCurrentPeriodKey(date: Date = new Date()): string {
  const { year, month } = getJakartaParts(date);
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function getBackupRootDir(): string {
  return process.env.BACKUP_DIR
    ? path.resolve(process.env.BACKUP_DIR)
    : path.resolve(import.meta.dirname, "../../../backups");
}

export async function createFullBackupSnapshot(opts: {
  kind: BackupKind;
  periodKey?: string;
  createdById?: string | null;
}) {
  const now = new Date();
  const periodKey = opts.periodKey ?? getCurrentPeriodKey(now);

  const [
    workSettings,
    users,
    attendances,
    customers,
    suppliers,
    materials,
    stockMovements,
    orders,
    orderItems,
    orderStatusLogs,
    orderAssignments,
    productionLogs,
    payments,
    orderFiles,
  ] = await Promise.all([
    prisma.workSetting.findMany(),
    prisma.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        phone: true,
        isActive: true,
        deletedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.attendance.findMany(),
    prisma.customer.findMany(),
    prisma.supplier.findMany(),
    prisma.material.findMany(),
    prisma.stockMovement.findMany(),
    prisma.order.findMany(),
    prisma.orderItem.findMany(),
    prisma.orderStatusLog.findMany(),
    prisma.orderAssignment.findMany(),
    prisma.productionLog.findMany(),
    prisma.payment.findMany(),
    prisma.orderFile.findMany(),
  ]);

  const recordCounts = {
    workSettings: workSettings.length,
    users: users.length,
    attendances: attendances.length,
    customers: customers.length,
    suppliers: suppliers.length,
    materials: materials.length,
    stockMovements: stockMovements.length,
    orders: orders.length,
    orderItems: orderItems.length,
    orderStatusLogs: orderStatusLogs.length,
    orderAssignments: orderAssignments.length,
    productionLogs: productionLogs.length,
    payments: payments.length,
    orderFiles: orderFiles.length,
  };

  const payload = {
    meta: {
      app: "Nacova Ops",
      formatVersion: 1,
      kind: opts.kind,
      periodKey,
      exportedAt: now.toISOString(),
      recordCounts,
    },
    tables: {
      workSettings,
      users,
      attendances,
      customers,
      suppliers,
      materials,
      stockMovements,
      orders,
      orderItems,
      orderStatusLogs,
      orderAssignments,
      productionLogs,
      payments,
      orderFiles,
    },
  };

  const jsonBuffer = Buffer.from(JSON.stringify(payload, null, 2), "utf8");
  const gzBuffer = gzipSync(jsonBuffer);
  const checksum = crypto.createHash("sha256").update(gzBuffer).digest("hex");

  const stamp = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const prefix = opts.kind === "MONTHLY_AUTO" ? `nacova-monthly-${periodKey}` : `nacova-manual-${periodKey}`;
  const fileName = `${prefix}-${stamp}.json.gz`;

  const backupRoot = getBackupRootDir();
  await mkdir(backupRoot, { recursive: true });
  const absPath = path.join(backupRoot, fileName);
  await writeFile(absPath, gzBuffer);

  return prisma.backupLog.create({
    data: {
      fileName,
      storedPath: fileName,
      periodKey,
      kind: opts.kind,
      sizeBytes: gzBuffer.byteLength,
      checksum,
      recordCounts,
      createdById: opts.createdById ?? null,
    },
  });
}

export async function ensureMonthlyRoutineBackup(createdById?: string | null) {
  const periodKey = getCurrentPeriodKey();
  const existing = await prisma.backupLog.findFirst({
    where: { periodKey, kind: BackupKind.MONTHLY_AUTO },
    orderBy: { createdAt: "desc" },
  });
  if (existing) {
    return { created: false as const, backup: existing };
  }
  const backup = await createFullBackupSnapshot({
    kind: BackupKind.MONTHLY_AUTO,
    periodKey,
    createdById,
  });
  return { created: true as const, backup };
}

export async function removeBackupRecordAndFile(id: string) {
  const record = await prisma.backupLog.findUnique({ where: { id } });
  if (!record) return false;

  const backupRoot = getBackupRootDir();
  const absPath = path.resolve(backupRoot, record.storedPath);
  if (absPath.startsWith(backupRoot + path.sep)) {
    await unlink(absPath).catch(() => {});
  }

  await prisma.backupLog.delete({ where: { id } });
  return true;
}

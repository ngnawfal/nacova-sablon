import { describe, expect, it } from "vitest";
import {
  calculateOrderTotals,
  calculateWorkMinutes,
  canMarkOrderPickedUp,
  canRecordProductionOutput,
  canTransitionOrderStatus,
  countWorkingDaysInMonth,
  evaluateCheckInStatus,
  evaluateStockLevel,
  isNearDeadline,
} from "@/lib/utils/business-rules";

describe("BR-01 / BR-02 / BR-03 Absensi", () => {
  it("menandai HADIR sebelum/tepat batas toleransi WIB dan TERLAMBAT sesudahnya", () => {
    // 08:15 WIB = 01:15 UTC; 08:16 WIB = 01:16 UTC
    const onTime = new Date("2026-11-16T01:15:00.000Z");
    const late = new Date("2026-11-16T01:16:00.000Z");
    expect(evaluateCheckInStatus(onTime, "08:00", 15)).toBe("HADIR");
    expect(evaluateCheckInStatus(late, "08:00", 15)).toBe("TERLAMBAT");
  });

  it("menghitung durasi kerja dalam menit", () => {
    const start = new Date("2026-11-16T01:00:00.000Z");
    const end = new Date("2026-11-16T10:30:00.000Z");
    expect(calculateWorkMinutes(start, end)).toBe(570);
  });

  it("menghitung hari kerja berjalan dalam sebulan untuk perhitungan alpa", () => {
    // November 2026: 1 Nov is Sunday; Mon-Sat (1..6) through 7 Nov = 6 working days
    const cutoff = new Date("2026-11-07T05:00:00.000Z");
    expect(countWorkingDaysInMonth(2026, 11, "1,2,3,4,5,6", cutoff)).toBe(6);
  });
});

describe("US-08 Peringatan Stok Minimum", () => {
  it("menilai tinta putih 2 L dengan minimum 3 L sebagai MENIPIS", () => {
    expect(evaluateStockLevel(2, 3)).toBe("MENIPIS");
    expect(evaluateStockLevel(0, 3)).toBe("HABIS");
    expect(evaluateStockLevel(3, 3)).toBe("AMAN");
  });
});

describe("BR-05 Total Pesanan", () => {
  it("menghitung 24xRp45.000 + 12xRp50.000 = Rp1.680.000", () => {
    const res = calculateOrderTotals([
      { quantity: 24, unitPrice: 45000 },
      { quantity: 12, unitPrice: 50000 },
    ]);
    expect(res.subtotals).toEqual([1080000, 600000]);
    expect(res.total).toBe(1680000);
  });
});

describe("BR-04 Transisi Status Pesanan", () => {
  it("hanya mengizinkan alur maju dan BATAL sebelum SELESAI", () => {
    expect(canTransitionOrderStatus("BARU", "DESAIN")).toBe(true);
    expect(canTransitionOrderStatus("PROSES", "QC")).toBe(true);
    expect(canTransitionOrderStatus("QC", "BARU")).toBe(false);
    expect(canTransitionOrderStatus("PROSES", "BATAL")).toBe(true);
    expect(canTransitionOrderStatus("SELESAI", "BATAL")).toBe(false);
    expect(canTransitionOrderStatus("DIAMBIL", "SELESAI")).toBe(false);
  });
});

describe("BR-06 Blokir Status DIAMBIL Jika Belum Lunas", () => {
  it("memblokir DIAMBIL saat sisa tagihan > 0 kecuali override OWNER", () => {
    expect(canMarkOrderPickedUp(1000000, 500000, "ADMIN", false).allowed).toBe(false);
    expect(canMarkOrderPickedUp(1000000, 500000, "ADMIN", true).allowed).toBe(false);
    expect(canMarkOrderPickedUp(1000000, 500000, "OWNER", false).allowed).toBe(false);
    expect(canMarkOrderPickedUp(1000000, 500000, "OWNER", true).allowed).toBe(true);
    expect(canMarkOrderPickedUp(1000000, 1000000, "ADMIN", false).allowed).toBe(true);
  });
});

describe("BR-09 Batas Output Produksi & BR-10 Deadline Dekat", () => {
  it("menolak output kumulatif yang melebihi jumlah pesanan", () => {
    expect(canRecordProductionOutput(36, 30, 7).allowed).toBe(false);
    expect(canRecordProductionOutput(36, 30, 6).allowed).toBe(true);
  });

  it("menandai deadline <= 2 hari untuk pesanan aktif", () => {
    const now = new Date("2026-11-16T00:00:00.000Z");
    const tomorrow = new Date("2026-11-17T00:00:00.000Z");
    expect(isNearDeadline(tomorrow, "PROSES", now)).toBe(true);
    expect(isNearDeadline(tomorrow, "SELESAI", now)).toBe(false);
  });
});

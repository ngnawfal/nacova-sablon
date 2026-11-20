import { expect, test } from "@playwright/test";

test.describe("Nacova E2E — Auth, RBAC, dan Mobile Workshop", () => {
  test("login sebagai ADMIN, cek akses pelanggan & tolak akses /karyawan", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.fill('input[name="email"]', "admin@nacova.id");
    await page.fill('input[name="password"]', "nacova123");
    await page.click('button[type="submit"]');

    await page.waitForURL("**/");
    await expect(page.getByRole("heading", { name: "Ringkasan" })).toBeVisible();

    const collapseBtn = page.getByRole("button", { name: "Perkecil sidebar" });
    if (await collapseBtn.isVisible()) {
      await collapseBtn.click();
      await expect(page.getByRole("button", { name: "Perluas sidebar" })).toBeVisible();
      await page.getByRole("button", { name: "Perluas sidebar" }).click();
      await expect(collapseBtn).toBeVisible();
    }

    await page.goto("/pelanggan");
    await expect(page.getByRole("heading", { name: "Data Pelanggan" })).toBeVisible();

    // ADMIN cannot access /karyawan (OWNER only)
    await page.goto("/karyawan");
    await page.waitForURL("**/?forbidden=1");
    await expect(page.getByText("Akses ditolak")).toBeVisible();
  });

  test("PRODUCTION login di viewport 360px dapat membuka /absensi tanpa overflow horizontal", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("/login");
    await page.fill('input[name="email"]', "produksi@nacova.id");
    await page.fill('input[name="password"]', "nacova123");
    await page.click('button[type="submit"]');

    await page.waitForURL("**/");
    await page.goto("/absensi");
    await expect(page.getByText("Absensi Harian")).toBeVisible();

    const noHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    );
    expect(noHorizontalOverflow).toBe(true);
  });

  test("OWNER mengakses /karyawan, /stok, /pesanan, /laporan, dan export Excel/PDF", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.fill('input[name="email"]', "owner@nacova.id");
    await page.fill('input[name="password"]', "nacova123");
    await page.click('button[type="submit"]');
    await page.waitForURL("**/");

    await page.goto("/karyawan");
    await expect(page.getByText("Kelola Akun Karyawan")).toBeVisible();

    await page.goto("/stok");
    await expect(page.locator("a:visible", { hasText: "Tinta Plastisol Putih" })).toBeVisible();

    await page.goto("/pesanan");
    await expect(page.locator("a:visible", { hasText: "NCV-2026-0001" })).toBeVisible();

    await page.goto("/laporan");
    await expect(page.getByText("Laporan Omzet")).toBeVisible();

    const excelRes = await page.request.get("/api/reports/export/excel");
    expect(excelRes.status()).toBe(200);
    expect(excelRes.headers()["content-type"]).toContain("spreadsheetml.sheet");

    const pdfRes = await page.request.get("/api/reports/export/pdf");
    expect(pdfRes.status()).toBe(200);
    expect(pdfRes.headers()["content-type"]).toContain("application/pdf");

    await page.goto("/backup");
    await expect(page.getByText("Backup Semua Data")).toBeVisible();

    const fullExcelRes = await page.request.get("/api/backup/excel");
    expect(fullExcelRes.status()).toBe(200);
    expect(fullExcelRes.headers()["content-type"]).toContain("spreadsheetml.sheet");
  });
});

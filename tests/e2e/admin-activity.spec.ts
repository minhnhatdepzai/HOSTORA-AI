import { expect, test } from "@playwright/test";
import { authenticateAdmin } from "./helpers/admin-session";
import { CatalogStore } from "@/lib/admin/catalog-store";

const appUrl = process.env.HOSTORA_E2E_BASE_URL ?? "http://127.0.0.1:3000";

test.beforeEach(async ({ context }) => {
  await authenticateAdmin(context, appUrl);
});

test("nhật ký và quản lý nhân viên hiển thị trên desktop/mobile", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${appUrl}/admin/activity`);
  await expect(page.getByRole("heading", { name: "Nhật ký & hoàn tác" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tài khoản nhân viên" })).toBeVisible();
  await page.screenshot({ path: `output/playwright/admin-activity-${testInfo.project.name}.png`, fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test("chủ tạo nhân viên, nhân viên đăng nhập và không quản lý được tài khoản khác", async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "Một lượt API và phiên nhân viên trên dữ liệu cách ly là đủ");
  const username = `staff${Date.now().toString(36)}`;
  await page.goto(`${appUrl}/admin/activity`);
  await page.getByLabel("Tên đăng nhập").fill(username);
  await page.getByLabel("Tên hiển thị").fill("Nhân viên thử nghiệm");
  await page.getByRole("button", { name: "Tạo nhân viên" }).click();
  const password = (await page.locator("code").textContent())?.trim() ?? "";
  expect(password).toHaveLength(32);
  await expect(page.getByText(`${username} · Đang hoạt động`)).toBeVisible();

  await context.clearCookies();
  await page.goto(`${appUrl}/admin/login?next=%2Fadmin%2Factivity`);
  await page.getByLabel("Tên đăng nhập").fill(username);
  await page.getByLabel("Mật khẩu").fill(password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(`${appUrl}/admin/activity`);
  await expect(page.getByText("Nhân viên thử nghiệm · Nhân viên")).toBeVisible();
  expect((await page.request.get(`${appUrl}/api/admin/staff`)).status()).toBe(403);

  const beforeResponse = await page.request.get(`${appUrl}/api/admin/inventory`);
  expect(beforeResponse.status()).toBe(200);
  const before = (await beforeResponse.json() as { inventory: Array<{ planId: string; quantity: number }> })
    .inventory.find((item) => item.planId === "hostinger-single")!.quantity;
  const changed = await page.request.patch(`${appUrl}/api/admin/inventory/hostinger-single`, {
    headers: { origin: new URL(appUrl).origin, "content-type": "application/json" },
    data: { delta: 1 },
  });
  expect(changed.status()).toBe(200);
  await page.getByRole("button", { name: "Làm mới" }).click();
  const ownRow = page.getByRole("listitem").filter({ hasText: "Cập nhật kho Hostinger Đơn" }).first();
  await expect(ownRow.getByText("Nhân viên thử nghiệm", { exact: false })).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await ownRow.getByRole("button", { name: "Hoàn tác" }).click();
  await expect(ownRow.getByText(/Đã hoàn tác bởi Nhân viên thử nghiệm/)).toBeVisible();
  const afterResponse = await page.request.get(`${appUrl}/api/admin/inventory`);
  const after = (await afterResponse.json() as { inventory: Array<{ planId: string; quantity: number }> })
    .inventory.find((item) => item.planId === "hostinger-single")!.quantity;
  expect(after).toBe(before);
});

test("chủ hoàn tác thay đổi danh mục và chặn hoàn tác lặp lại", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "Chạy thao tác ghi một lần trong DB cách ly");
  const id = `hostora-undo-${Date.now().toString(36)}`;
  const catalog = new CatalogStore(process.env.HOSTORA_CATALOG_DB_PATH);
  catalog.createProduct({
    id, provider: "HOSTORA", name: "Dịch vụ thử hoàn tác", category: "monitoring",
    priceFromVnd: null, billingUnit: "contact", summary: "Dịch vụ kiểm tra hoàn tác từ trang quản trị.",
    bestFor: ["cửa hàng thử nghiệm"], sourceUrl: "https://hostora.example/undo-test",
    verifiedAt: "2026-12-10", status: "draft",
  });
  catalog.close();
  await page.goto(`${appUrl}/admin/activity`);
  const origin = new URL(appUrl).origin;
  const updated = await page.request.patch(`${appUrl}/api/admin/catalog/products/${id}`, {
    headers: { origin, "content-type": "application/json" }, data: { status: "published" },
  });
  expect(updated.status()).toBe(200);
  await page.getByRole("button", { name: "Làm mới" }).click();
  const row = page.getByRole("listitem").filter({ hasText: `Sửa dịch vụ HOSTORA Dịch vụ thử hoàn tác` }).first();
  await expect(row).toBeVisible();
  await page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "Hoàn tác" }).click();
  await expect(row.getByText(/Đã hoàn tác bởi/)).toBeVisible();
  const inspect = new CatalogStore(process.env.HOSTORA_CATALOG_DB_PATH);
  expect(inspect.getProduct(id)?.status).toBe("draft");
  inspect.close();
});

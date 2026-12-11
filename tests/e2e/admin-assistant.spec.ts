import { expect, test } from "@playwright/test";
import { authenticateAdmin } from "./helpers/admin-session";
import { PaymentStore } from "@/lib/payments/store";
import { CatalogStore } from "@/lib/admin/catalog-store";

const appUrl = process.env.HOSTORA_E2E_BASE_URL ?? "http://127.0.0.1:3000";

test.beforeEach(async ({ context }) => {
  await authenticateAdmin(context, appUrl);
});

test("trợ lý nội bộ hiển thị số liệu và lệnh ở desktop/mobile", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${appUrl}/admin/assistant`);
  await expect(
    page.getByRole("heading", { name: "Trợ lý vận hành" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Tình hình shop" }),
  ).toBeVisible();
  await expect(page.getByText("Yêu cầu chờ báo giá")).toBeVisible();
  await expect(page.getByText(/Mô hình: /)).toBeVisible();
  await expect(page.locator("aside dd").first()).not.toHaveText("—");
  await expect(
    page.getByRole("button", { name: "Gửi tin nhắn" }),
  ).toBeDisabled();
  await page.screenshot({
    path: `output/playwright/admin-assistant-${testInfo.project.name}.png`,
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("admin hỏi doanh thu và nhận số liệu ghi nhận thật", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium-desktop",
    "Chỉ cần một lần kiểm dữ liệu cách ly",
  );
  test.setTimeout(180_000);
  await page.goto(`${appUrl}/admin/assistant`);
  await page
    .getByRole("button", { name: "Doanh thu và số đơn 30 ngày qua thế nào?" })
    .click();
  await expect(
    page.getByText("Đang đọc dữ liệu và hỏi Ollama local…"),
  ).toBeHidden({ timeout: 150_000 });
  await expect(page.locator("p[role='alert']")).toHaveCount(0);
  await expect(
    page
      .locator("[aria-live='polite']")
      .getByText(/doanh thu|đơn/i)
      .last(),
  ).toBeVisible();
  await page.screenshot({
    path: "output/playwright/admin-assistant-answer-desktop.png",
    fullPage: true,
  });
});

test("admin xem số đơn và doanh thu theo từng sản phẩm không cần model", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "Một lượt kiểm dữ liệu cách ly là đủ");
  await page.goto(`${appUrl}/admin/assistant`);
  await page.getByRole("button", { name: "Sản phẩm nào đã bán được bao nhiêu đơn?" }).click();
  await expect(page.getByText(/Nhóm sản phẩm có đơn đã ghi nhận|Chưa có dữ liệu đơn đã ghi nhận/)).toBeVisible();
  await expect(page.locator("p[role='alert']")).toHaveCount(0);
});

test("câu hỏi thiếu sản phẩm vẫn nhận câu trả lời phân tích", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium-desktop",
    "Một lần gọi Ollama thật là đủ",
  );
  test.setTimeout(180_000);
  await page.goto(`${appUrl}/admin/assistant`);
  await page
    .getByRole("button", { name: "Danh mục còn thiếu nhóm sản phẩm nào?" })
    .click();
  await expect(
    page.getByText("Đang đọc dữ liệu và hỏi Ollama local…"),
  ).toBeHidden({ timeout: 150_000 });
  await expect(page.locator("p[role='alert']")).toHaveCount(0);
  const answer = page.locator("[aria-live='polite'] p").last();
  await expect(answer).toHaveText(/.+/);
  await expect(answer).not.toContainText("Mình chưa chuẩn bị được thao tác");
});

test("admin hỏi việc ưu tiên và thấy lý do từ dữ liệu shop", async ({ page }) => {
  await page.goto(`${appUrl}/admin/assistant`);
  await page.getByRole("textbox", { name: "Tin nhắn cho trợ lý" })
    .fill("Tôi nên ưu tiên việc gì hôm nay cho shop?");
  await page.getByRole("button", { name: "Gửi tin nhắn" }).click();
  await expect(page.getByText(/Ưu tiên (theo dữ liệu hiện có|hiện tại):/)).toBeVisible();
  await expect(page.locator("p[role='alert']")).toHaveCount(0);
});

test("admin thêm suất bằng lệnh tiếng Việt và xác nhận trên dữ liệu cách ly", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium-desktop",
    "Chỉ cần một lần gọi mô hình thật",
  );
  test.setTimeout(180_000);
  await page.goto(`${appUrl}/admin/assistant`);
  await page
    .getByRole("textbox", { name: "Tin nhắn cho trợ lý" })
    .fill("Thêm 5 suất vào hostinger-premium");
  await page.getByRole("button", { name: "Gửi tin nhắn" }).click();
  await expect(page.getByText("Xem trước thao tác")).toBeVisible({
    timeout: 150_000,
  });
  await expect(
    page.getByText(/hostinger-premium|Hostinger Premium/i).last(),
  ).toBeVisible();
  await page.screenshot({
    path: "output/playwright/admin-assistant-preview-desktop.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Xác nhận cập nhật" }).click();
  await expect(
    page
      .locator("strong")
      .filter({ hasText: /Đã xong: Đã cập nhật Hostinger Premium/ }),
  ).toBeVisible();
  await expect(page.locator("p[role='alert']")).toHaveCount(0);
  await page.screenshot({
    path: "output/playwright/admin-assistant-action-desktop.png",
    fullPage: true,
  });
});

test("admin bật tự chạy và cập nhật kho ngay từ lệnh rõ ràng", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto(`${appUrl}/admin/assistant`);
  const autoRun = page.getByRole("checkbox", { name: /Tự chạy lệnh tôi gửi/ });
  await autoRun.check();
  await expect(autoRun).toBeChecked();
  await page
    .getByRole("textbox", { name: "Tin nhắn cho trợ lý" })
    .fill("Thêm 2 suất vào hostinger-single");
  await page.getByRole("button", { name: "Gửi tin nhắn" }).click();
  await expect(
    page
      .locator("strong")
      .filter({ hasText: /Đã xong: Đã cập nhật Hostinger Đơn/ }),
  ).toBeVisible({ timeout: 150_000 });
  await expect(page.locator("p[role='alert']")).toHaveCount(0);
});

test("câu hỏi giả định không tự cập nhật kho dù bật tự chạy", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "Một luồng dữ liệu cách ly là đủ");
  test.setTimeout(180_000);
  await page.goto(`${appUrl}/admin/assistant`);
  const inventory = async () => {
    const response = await page.request.get(`${appUrl}/api/admin/inventory`);
    const body = await response.json() as { inventory: Array<{ planId: string; quantity: number }> };
    return body.inventory.find((item) => item.planId === "hostinger-premium")!.quantity;
  };
  const before = await inventory();
  await page.getByRole("checkbox", { name: /Tự chạy lệnh tôi gửi/ }).check();
  await page.getByRole("textbox", { name: "Tin nhắn cho trợ lý" })
    .fill("Nếu thêm 4 suất vào hostinger-premium thì sao? Chưa thực hiện nhé.");
  await page.getByRole("button", { name: "Gửi tin nhắn" }).click();
  await expect(page.getByText("Đang đọc dữ liệu và hỏi Ollama local…"))
    .toBeHidden({ timeout: 150_000 });
  expect(await inventory()).toBe(before);
  await expect(page.getByText("Xem trước thao tác")).toHaveCount(0);
});

test("admin hỏi giá gói và thấy giá ưu đãi, gia hạn cùng ngày xác minh", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium-desktop",
    "Giá đã kiểm ở API và một viewport là đủ",
  );
  await page.goto(`${appUrl}/admin/assistant`);
  await page
    .getByRole("textbox", { name: "Tin nhắn cho trợ lý" })
    .fill("Giá gói hostinger-premium bao nhiêu?");
  await page.getByRole("button", { name: "Gửi tin nhắn" }).click();
  await expect(page.getByText(/38\.900 ₫\/tháng/)).toBeVisible();
  await expect(page.getByText(/125\.900 ₫\/tháng/)).toBeVisible();
  await expect(page.getByText(/xác minh 2026-10-23/)).toBeVisible();
});

test("admin tự lên hóa đơn từ yêu cầu HSR bằng chatbot local", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium-desktop",
    "Chỉ dùng dữ liệu thử cách ly một lần",
  );
  test.setTimeout(180_000);
  const store = new PaymentStore(process.env.HOSTORA_PAYMENTS_DB_PATH);
  const sale = store.createSaleRequest({
    productId: "hostinger-premium",
    provider: "Hostinger",
    productName: "Premium",
    contact: "synthetic-assistant@hostora.invalid",
    profile: {
      customerName: "Khách thử nghiệm",
      phone: "",
      companyName: "Cửa hàng thử nghiệm",
      businessType: "Bán lẻ",
      currentWebsite: "",
      mainOffer: "Hàng mẫu",
      serviceArea: "Toàn quốc",
      seoGoals: "",
      websiteStatus: "idea",
      websiteGoal: "Làm website",
      targetCustomers: "Người mua trực tuyến",
      estimatedTraffic: "under_1k",
      budgetRange: "under_500k",
    },
    consultationPreference: "ai",
    consultationChannel: "email",
    pricing: {
      baseAmountVnd: 1_867_200,
      monthlyVnd: 38_900,
      billingMonths: 48,
      verifiedAt: "2026-10-23",
    },
  });
  store.close();

  await page.goto(`${appUrl}/admin/assistant`);
  await page.getByRole("checkbox", { name: /Tự chạy lệnh tôi gửi/ }).check();
  await page
    .getByRole("textbox", { name: "Tin nhắn cho trợ lý" })
    .fill(`Lập hóa đơn từ yêu cầu mua ${sale.id}`);
  await page.getByRole("button", { name: "Gửi tin nhắn" }).click();
  await expect(page.getByText("Xem trước thao tác")).toBeVisible({
    timeout: 150_000,
  });
  await expect(page.getByText(new RegExp(sale.id)).last()).toBeVisible();
  await expect(
    page
      .locator("strong")
      .filter({
        hasText: new RegExp(`Đã xong: Đã tạo hóa đơn HST-.* từ ${sale.id}`),
      }),
  ).toBeVisible();
  await expect(page.locator("p[role='alert']")).toHaveCount(0);
});

test("admin tự chạy ba tác vụ trong một câu lệnh", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium-desktop",
    "Một lần gọi model thật trên dữ liệu cách ly",
  );
  test.setTimeout(180_000);
  const id = `hostora-batch-${Date.now().toString(36)}`;
  const catalog = new CatalogStore(process.env.HOSTORA_CATALOG_DB_PATH);
  catalog.createProduct({
    id,
    provider: "HOSTORA",
    name: "Dịch vụ thử nghiệm đa tác vụ",
    category: "monitoring",
    priceFromVnd: null,
    billingUnit: "contact",
    summary: "Dịch vụ dùng để kiểm tra nhiều lệnh trong một lần xác nhận.",
    bestFor: ["cửa hàng thử nghiệm"],
    sourceUrl: "https://hostora.example/services/batch-test",
    verifiedAt: "2026-12-10",
    status: "draft",
  });
  catalog.close();
  await page.goto(`${appUrl}/admin/assistant`);
  await page.getByRole("checkbox", { name: /Tự chạy lệnh tôi gửi/ }).check();
  await page
    .getByRole("textbox", { name: "Tin nhắn cho trợ lý" })
    .fill(
      `Thêm 2 suất vào hostinger-single; thêm 3 suất vào hostinger-premium; xuất bản ${id}`,
    );
  await page.getByRole("button", { name: "Gửi tin nhắn" }).click();
  await expect(page.getByText("Xem trước thao tác (3)")).toBeVisible({
    timeout: 150_000,
  });
  await page.screenshot({
    path: "output/playwright/admin-assistant-batch-preview-desktop.png",
    fullPage: true,
  });
  await expect(
    page
      .locator("strong")
      .filter({
        hasText: /Đã xong: Đã xuất bản HOSTORA Dịch vụ thử nghiệm đa tác vụ/,
      }),
  ).toBeVisible();
  await expect(
    page
      .locator("strong")
      .filter({ hasText: /Đã xong: Đã cập nhật Hostinger Đơn/ }),
  ).toBeVisible();
  await expect(
    page
      .locator("strong")
      .filter({ hasText: /Đã xong: Đã cập nhật Hostinger Premium/ }),
  ).toBeVisible();
  await expect(page.locator("p[role='alert']")).toHaveCount(0);
  await page.screenshot({
    path: "output/playwright/admin-assistant-batch-done-desktop.png",
    fullPage: true,
  });
});

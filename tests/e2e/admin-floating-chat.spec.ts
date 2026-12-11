import { expect, test } from "@playwright/test";
import { PaymentStore } from "@/lib/payments/store";
import { authenticateAdmin } from "./helpers/admin-session";

const appUrl = process.env.HOSTORA_E2E_BASE_URL ?? "http://127.0.0.1:3000";

test.beforeEach(async ({ context }) => {
  await authenticateAdmin(context, appUrl);
});

test("hộp chat nổi kéo được và giữ vị trí ở desktop/mobile", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "chromium-mobile")
    await page.setViewportSize({ width: 375, height: 812 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${appUrl}/admin`);
  const launcher = page.getByRole("button", {
    name: /Mở chat nhanh với trợ lý vận hành/,
  });
  await expect(launcher).toBeVisible();
  const before = await launcher.boundingBox();
  expect(before).not.toBeNull();
  await page.mouse.move(before!.x + 28, before!.y + 28);
  await page.mouse.down();
  await page.mouse.move(24, 95, { steps: 8 });
  await page.mouse.up();
  const dragged = await launcher.boundingBox();
  expect(dragged!.x).toBeLessThan(before!.x);
  expect(dragged!.y).toBeLessThan(before!.y);
  await page.reload();
  const restored = await launcher.boundingBox();
  expect(Math.abs(restored!.x - dragged!.x)).toBeLessThan(3);
  expect(Math.abs(restored!.y - dragged!.y)).toBeLessThan(3);
  await launcher.click();
  const panel = page.getByRole("region", {
    name: "Chat nhanh với trợ lý vận hành",
  });
  await expect(panel).toBeVisible();
  await page
    .getByRole("button", { name: "Đặt hộp chat ở vị trí khác" })
    .click();
  await page.getByRole("button", { name: "Dưới phải" }).click();
  const box = await panel.boundingBox();
  const viewport = page.viewportSize()!;
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
  const moveHandle = page.getByRole("button", { name: /Di chuyển hộp chat/ });
  await moveHandle.focus();
  await moveHandle.press(
    testInfo.project.name === "chromium-mobile" ? "ArrowUp" : "ArrowLeft",
  );
  await expect.poll(async () => {
    const movedWithKeyboard = await panel.boundingBox();
    return testInfo.project.name === "chromium-mobile"
      ? movedWithKeyboard!.y
      : movedWithKeyboard!.x;
  }).toBeLessThan(testInfo.project.name === "chromium-mobile" ? box!.y : box!.x);
  await page.screenshot({
    path: `output/playwright/admin-floating-chat-${testInfo.project.name}.png`,
  });
  await panel.screenshot({
    path: `output/playwright/admin-floating-chat-panel-${testInfo.project.name}.png`,
  });
  await page.getByRole("button", { name: "Thu gọn hộp chat" }).click();
  await expect(launcher).toBeVisible();
  await page.goto(`${appUrl}/admin/orders`);
  await expect(launcher).toBeVisible();
  expect(errors).toEqual([]);
});

test("chat nhanh xem trước và thực hiện lệnh kho đã xác nhận", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium-desktop",
    "Ghi dữ liệu cách ly một lần là đủ",
  );
  await page.goto(`${appUrl}/admin`);
  const beforeResponse = await page.request.get(
    `${appUrl}/api/admin/inventory`,
  );
  const before = (
    (await beforeResponse.json()) as {
      inventory: Array<{ planId: string; quantity: number }>;
    }
  ).inventory.find((item) => item.planId === "hostinger-single")!.quantity;
  await page
    .getByRole("button", { name: /Mở chat nhanh với trợ lý vận hành/ })
    .click();
  await page
    .getByRole("textbox", { name: "Tin nhắn cho trợ lý vận hành" })
    .fill("Thêm 1 suất vào hostinger-single");
  await page.getByRole("button", { name: "Gửi tin nhắn cho trợ lý" }).click();
  await expect(page.getByText("Xem trước 1 thao tác")).toBeVisible();
  const pendingResponse = await page.request.get(
    `${appUrl}/api/admin/inventory`,
  );
  const pending = (
    (await pendingResponse.json()) as {
      inventory: Array<{ planId: string; quantity: number }>;
    }
  ).inventory.find((item) => item.planId === "hostinger-single")!.quantity;
  expect(pending).toBe(before);
  await page.getByRole("button", { name: "Xác nhận thực hiện" }).click();
  await expect(page.getByText(/Đã xong:/)).toBeVisible();
  const afterResponse = await page.request.get(`${appUrl}/api/admin/inventory`);
  const after = (
    (await afterResponse.json()) as {
      inventory: Array<{ planId: string; quantity: number }>;
    }
  ).inventory.find((item) => item.planId === "hostinger-single")!.quantity;
  expect(after).toBe(before + 1);
});

test("chat nổi liệt kê sản phẩm, hết suất và yêu cầu mua còn chờ", async ({
  page,
}, testInfo) => {
  const store = new PaymentStore(process.env.HOSTORA_PAYMENTS_DB_PATH);
  const before = store.getPlanInventory("hostinger-single")!.quantity;
  const sale = store.createSaleRequest({
    productId: "hostinger-web-hosting",
    provider: "Hostinger",
    productName: "Web Hosting",
    contact: "synthetic-detail@hostora.invalid",
    profile: {
      customerName: "Khách thử nghiệm",
      phone: "",
      companyName: "Cửa hàng mẫu",
      businessType: "Bán lẻ",
      currentWebsite: "",
      mainOffer: "Hàng mẫu",
      serviceArea: "Toàn quốc",
      seoGoals: "",
      websiteStatus: "idea",
      websiteGoal: "Mở shop",
      targetCustomers: "Người mua trực tuyến",
      estimatedTraffic: "under_1k",
      budgetRange: "under_500k",
    },
    consultationPreference: "ai",
    consultationChannel: "email",
    pricing: {
      baseAmountVnd: 955_200,
      monthlyVnd: 19_900,
      billingMonths: 48,
      verifiedAt: "2026-10-23",
    },
  });
  store.setPlanInventory("hostinger-single", 0);
  store.close();
  try {
    await page.goto(`${appUrl}/admin`);
    await page
      .getByRole("button", { name: /Mở chat nhanh với trợ lý vận hành/ })
      .click();
    const panel = page.getByRole("region", {
      name: "Chat nhanh với trợ lý vận hành",
    });
    await panel
      .getByRole("textbox", { name: "Tin nhắn cho trợ lý vận hành" })
      .fill("Shop tôi đang có những sản phẩm gì?");
    await panel
      .getByRole("button", { name: "Gửi tin nhắn cho trợ lý" })
      .click();
    const log = panel.getByRole("log", { name: "Nội dung hội thoại" });
    await expect(log).toContainText("Danh mục đang hiển thị cho khách:");
    await expect(log).toContainText(
      "Hostinger Web Hosting (hostinger-web-hosting)",
    );
    await expect(log).toContainText("Hết suất (1):");
    await expect(log).toContainText(sale.id);
    await expect(log).not.toContainText("synthetic-detail@hostora.invalid");
    expect(
      await log.evaluate(
        (element) => element.scrollHeight > element.clientHeight,
      ),
    ).toBe(true);
    await panel.screenshot({
      path: `output/playwright/admin-floating-chat-detailed-answer-${testInfo.project.name}.png`,
    });
    await page.reload();
    await page
      .getByRole("button", { name: /Mở chat nhanh với trợ lý vận hành/ })
      .click();
    await expect(
      page.getByRole("log", { name: "Nội dung hội thoại" }),
    ).toContainText(sale.id);
  } finally {
    const cleanup = new PaymentStore(process.env.HOSTORA_PAYMENTS_DB_PATH);
    cleanup.setPlanInventory("hostinger-single", before);
    cleanup.close();
  }
});

test("kéo nút chat bằng cảm ứng trên điện thoại", async ({
  page,
  context,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium-mobile",
    "Chỉ cần kiểm cảm ứng ở viewport mobile",
  );
  await page.goto(`${appUrl}/admin`);
  const launcher = page.getByRole("button", {
    name: /Mở chat nhanh với trợ lý vận hành/,
  });
  const before = await launcher.boundingBox();
  expect(before).not.toBeNull();
  const client = await context.newCDPSession(page);
  const start = {
    x: before!.x + before!.width / 2,
    y: before!.y + before!.height / 2,
    id: 1,
  };
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [start],
  });
  for (let step = 1; step <= 6; step++) {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: start.x - step * 20, y: start.y - step * 30, id: 1 }],
    });
  }
  await client.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  const after = await launcher.boundingBox();
  expect(after!.x).toBeLessThan(before!.x - 70);
  expect(after!.y).toBeLessThan(before!.y - 100);
  await expect(launcher).toBeVisible();
});

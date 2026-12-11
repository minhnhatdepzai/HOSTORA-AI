import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ADMIN_COOKIE, issueAdminSession } from "@/lib/payments/admin-auth";
import { getPaymentStore } from "@/lib/payments/store";
import { getCatalogStore } from "@/lib/admin/catalog-store";
import { adminAssistantFacts } from "@/lib/admin/assistant";
import {
  POST as askAssistant,
  GET as readAssistant,
} from "@/app/api/admin/assistant/route";
import { POST as executeAssistant } from "@/app/api/admin/assistant/execute/route";

vi.mock("@/lib/payments/email", () => ({
  scheduleOrderEmail: vi.fn(),
  notifyInvoiceCreated: vi.fn(),
  notifySaleRequestStatusChanged: vi.fn(),
}));

const origin = "http://127.0.0.1:3000";
let cookie = "";

function request(path: string, body?: unknown, auth = true, withOrigin = true) {
  return new Request(`${origin}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(withOrigin ? { origin } : {}),
      ...(auth ? { cookie } : {}),
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function ollamaAnswer(value: {
  answer: string;
  kind?: string;
  targetId?: string;
  amount?: number | null;
  actions?: Array<{ kind: string; targetId: string; amount: number | null }>;
}) {
  const output = {
    answer: value.answer,
    actions: value.actions ?? (value.kind && value.targetId ? [{ kind: value.kind, targetId: value.targetId, amount: value.amount ?? null }] : []),
  };
  const mock = vi
    .fn()
    .mockImplementation(async () =>
      Response.json({
        message: { content: JSON.stringify(output) },
        eval_count: 25,
        prompt_eval_count: 100,
      }),
    );
  vi.stubGlobal("fetch", mock);
  return mock;
}

beforeAll(() => {
  process.env.HOSTORA_PAYMENTS_DB_PATH = ":memory:";
  process.env.HOSTORA_CATALOG_DB_PATH = ":memory:";
  process.env.HOSTORA_ADMIN_PASSWORD = "test-admin-password-long-enough";
  process.env.HOSTORA_ADMIN_SESSION_SECRET =
    "test-admin-session-secret-long-enough";
  cookie = `${ADMIN_COOKIE}=${issueAdminSession(process.env.HOSTORA_ADMIN_PASSWORD, { password: process.env.HOSTORA_ADMIN_PASSWORD, secret: process.env.HOSTORA_ADMIN_SESSION_SECRET })}`;
});

afterEach(() => vi.unstubAllGlobals());

describe("trợ lý quản trị local", () => {
  it("chặn truy cập chưa đăng nhập và POST khác nguồn", async () => {
    expect(
      (await readAssistant(request("/api/admin/assistant", undefined, false)))
        .status,
    ).toBe(401);
    expect(
      (
        await askAssistant(
          request(
            "/api/admin/assistant",
            { messages: [{ role: "user", content: "Có bao nhiêu đơn?" }] },
            true,
            false,
          ),
        )
      ).status,
    ).toBe(403);
  });

  it("trả giá gói từ catalog có ngày và nguồn, không giao phép tính cho model", async () => {
    const mock = vi.fn();
    vi.stubGlobal("fetch", mock);
    const response = await askAssistant(
      request("/api/admin/assistant", {
        messages: [
          { role: "user", content: "Giá gói hostinger-premium bao nhiêu?" },
        ],
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { answer: string; action: unknown };
    expect(body.answer).toContain("38.900 ₫/tháng");
    expect(body.answer).toContain("125.900 ₫/tháng");
    expect(body.answer).toContain("2026-10-23");
    expect(body.action).toBeNull();
    expect(mock).not.toHaveBeenCalled();
  });

  it("liệt kê danh mục thật, gói hết suất và yêu cầu mua chưa xử lý mà không lộ liên hệ", async () => {
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    const store = getPaymentStore();
    const previous = store.getPlanInventory("hostinger-single")!.quantity;
    const sale = store.createSaleRequest({
      productId: "hostinger-web-hosting", provider: "Hostinger", productName: "Web Hosting",
      contact: "synthetic-pending@hostora.invalid",
      profile: { customerName: "Khách bí mật", phone: "", companyName: "Cửa hàng mẫu", businessType: "Bán lẻ", currentWebsite: "", mainOffer: "Hàng mẫu", serviceArea: "Toàn quốc", seoGoals: "", websiteStatus: "idea", websiteGoal: "Mở shop", targetCustomers: "Người mua trực tuyến", estimatedTraffic: "under_1k", budgetRange: "under_500k" },
      consultationPreference: "ai", consultationChannel: "email",
      pricing: { baseAmountVnd: 955_200, monthlyVnd: 19_900, billingMonths: 48, verifiedAt: "2026-10-23" },
    });
    try {
      store.setPlanInventory("hostinger-single", 0);
      const response = await askAssistant(request("/api/admin/assistant", {
        messages: [{ role: "user", content: "Shop tôi đang có những sản phẩm gì? Có gói nào hết và khách nào đang mua mà admin chưa xử lý?" }],
      }));
      expect(response.status).toBe(200);
      const body = await response.json() as { answer: string; action: unknown };
      expect(body.answer).toContain("Danh mục đang hiển thị cho khách:");
      expect(body.answer).toContain("Hostinger Web Hosting (hostinger-web-hosting)");
      for (const product of getCatalogStore().listPublishedProducts())
        expect(body.answer).toContain(`(${product.id})`);
      expect(body.answer).toContain("Hết suất (1):");
      expect(body.answer).toContain("hostinger-single");
      expect(body.answer).toContain(sale.id);
      expect(body.answer).toContain("chưa được lập hóa đơn hoặc đóng trong hệ thống");
      expect(body.answer).not.toContain(sale.contact);
      expect(body.answer).not.toContain(sale.profile.customerName);
      expect(body.action).toBeNull();
      const catalogOnly = await askAssistant(request("/api/admin/assistant", {
        messages: [{ role: "user", content: "Shop tôi có sản phẩm gì?" }],
      }));
      expect((await catalogOnly.json() as { answer: string }).answer).toContain("Hostinger Web Hosting (hostinger-web-hosting)");
      const unhandled = await askAssistant(request("/api/admin/assistant", {
        messages: [{ role: "user", content: "Khách đang mua gói nào mà chưa ai trong admin tương tác?" }],
      }));
      const unhandledAnswer = (await unhandled.json() as { answer: string }).answer;
      expect(unhandledAnswer).toContain(sale.id);
      expect(unhandledAnswer).toContain("Trạng thái không cho biết nhân viên đã liên hệ khách");
      expect(model).not.toHaveBeenCalled();
    } finally {
      store.setPlanInventory("hostinger-single", previous);
    }
  });

  it("ẩn liên hệ trước khi hỏi Ollama và chỉ thay kho sau xác nhận, không chạy lại", async () => {
    const mock = ollamaAnswer({
      kind: "inventory_add",
      answer: "Chuẩn bị thêm 5 suất.",
      targetId: "hostinger-premium",
      amount: 5,
    });
    const before =
      getPaymentStore().getPlanInventory("hostinger-premium")!.quantity;
    const response = await askAssistant(
      request("/api/admin/assistant", {
        messages: [
          {
            role: "user",
            content:
              "Thêm 5 suất vào hostinger-premium, email là test@example.com",
          },
        ],
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      action: { before: number; after: number };
      actionToken: string;
    };
    expect(body.action).toMatchObject({ before, after: before + 5 });
    expect(
      getPaymentStore().getPlanInventory("hostinger-premium")!.quantity,
    ).toBe(before);
    const sent = JSON.parse(mock.mock.calls[0][1].body as string) as {
      messages: Array<{ content: string }>;
    };
    expect(sent.messages[1].content).not.toContain("test@example.com");
    expect(sent.messages[1].content).toContain("[đã ẩn email]");
    const executed = await executeAssistant(
      request("/api/admin/assistant/execute", { token: body.actionToken }),
    );
    expect(executed.status).toBe(200);
    expect(
      getPaymentStore().getPlanInventory("hostinger-premium")!.quantity,
    ).toBe(before + 5);
    expect(
      (
        await executeAssistant(
          request("/api/admin/assistant/execute", { token: body.actionToken }),
        )
      ).status,
    ).toBe(409);
  });

  it("không lấy số trong mã gói làm số lượng cần thêm", async () => {
    ollamaAnswer({
      kind: "inventory_add",
      answer: "Chuẩn bị thêm 2 suất.",
      targetId: "azdigi-az-pro-2",
      amount: 2,
    });
    const response = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Thêm suất vào azdigi-az-pro-2" }],
    }));
    expect(response.status).toBe(200);
    expect((await response.json() as { prepared: unknown[] }).prepared).toHaveLength(0);

    ollamaAnswer({
      kind: "inventory_add",
      answer: "Chuẩn bị thêm 3 suất.",
      targetId: "azdigi-az-pro-2",
      amount: 3,
    });
    const explicit = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Thêm 3 suất vào azdigi-az-pro-2" }],
    }));
    expect((await explicit.json() as { prepared: unknown[] }).prepared).toHaveLength(1);
  });

  it("tự chuẩn bị lệnh kho đơn rõ ràng mà không cần Ollama", async () => {
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    const before = getPaymentStore().getPlanInventory("hostinger-single")!.quantity;
    const add = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Thêm 2 suất vào hostinger-single" }],
    }));
    expect(add.status).toBe(200);
    expect(await add.json()).toMatchObject({
      autoEligible: true,
      prepared: [{ action: { kind: "inventory_add", before, after: before + 2 } }],
    });
    const set = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Đặt số lượng hostinger-single thành 9 suất" }],
    }));
    expect(set.status).toBe(200);
    expect(await set.json()).toMatchObject({
      autoEligible: true,
      prepared: [{ action: { kind: "inventory_set", before, after: 9 } }],
    });
    expect(model).not.toHaveBeenCalled();
    expect(getPaymentStore().getPlanInventory("hostinger-single")!.quantity).toBe(before);
  });

  it("chuẩn bị hóa đơn từ mã HSR rõ ràng khi Ollama không phản hồi", async () => {
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    const store = getPaymentStore();
    const sale = store.createSaleRequest({
      productId: "hostinger-premium", provider: "Hostinger", productName: "Premium",
      contact: "synthetic-direct-invoice@hostora.invalid",
      profile: { customerName: "Khách thử nghiệm", phone: "", companyName: "Cửa hàng mẫu", businessType: "Bán lẻ", currentWebsite: "", mainOffer: "Hàng mẫu", serviceArea: "Toàn quốc", seoGoals: "", websiteStatus: "idea", websiteGoal: "Mở shop", targetCustomers: "Người mua trực tuyến", estimatedTraffic: "under_1k", budgetRange: "under_500k" },
      consultationPreference: "ai", consultationChannel: "email",
      pricing: { baseAmountVnd: 1_867_200, monthlyVnd: 38_900, billingMonths: 48, verifiedAt: "2026-10-23" },
    });
    const response = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: `Lập hóa đơn từ yêu cầu mua ${sale.id}` }],
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      autoEligible: true,
      prepared: [{ action: { kind: "create_invoice", requestId: sale.id } }],
    });
    expect(store.listSaleRequests().find((item) => item.id === sale.id)?.status).toBe("new");
    const invalid = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Lập hóa đơn từ yêu cầu mua HSR-FFFFFFFFFF" }],
    }));
    expect(invalid.status).toBe(200);
    expect(await invalid.json()).toMatchObject({ autoEligible: false, prepared: [] });
    expect(model).not.toHaveBeenCalled();
    ollamaAnswer({ kind: "create_invoice", targetId: sale.id, answer: "Chỉ là giả định." });
    const hypothetical = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: `Nếu lập hóa đơn từ yêu cầu mua ${sale.id} thì sao? Chưa thực hiện.` }],
    }));
    expect((await hypothetical.json() as { prepared: unknown[] }).prepared).toHaveLength(0);
  });

  it("chuẩn bị đủ ba lệnh rõ ràng theo thứ tự mà không cần Ollama", async () => {
    const model = vi.fn();
    vi.stubGlobal("fetch", model);
    const productId = "hostora-direct-batch-test";
    getCatalogStore().createProduct({
      id: productId, provider: "HOSTORA", name: "Dịch vụ thử đa tác vụ",
      category: "monitoring", priceFromVnd: null, billingUnit: "contact",
      summary: "Dữ liệu tổng hợp cho kiểm thử.", bestFor: ["cửa hàng thử nghiệm"],
      sourceUrl: "https://hostora.example/services/direct-batch-test",
      verifiedAt: "2026-12-10", status: "draft",
    });
    const store = getPaymentStore();
    const beforeSingle = store.getPlanInventory("hostinger-single")!.quantity;
    const beforePremium = store.getPlanInventory("hostinger-premium")!.quantity;
    const response = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: `Thêm 2 suất vào hostinger-single; thêm 3 suất vào hostinger-premium; xuất bản ${productId}` }],
    }));
    expect(response.status).toBe(200);
    const body = await response.json() as { answer: string; autoEligible: boolean; prepared: Array<{ action: { kind: string } }> };
    expect(body.autoEligible).toBe(true);
    expect(body.prepared.map((item) => item.action.kind)).toEqual([
      "inventory_add", "inventory_add", "catalog_status",
    ]);
    expect(body.answer).toContain(`1. Hostinger Đơn · ${beforeSingle} → ${beforeSingle + 2} suất`);
    expect(body.answer).toContain(`2. Hostinger Premium · ${beforePremium} → ${beforePremium + 3} suất`);
    expect(body.answer).toContain(`3. Xuất bản sản phẩm ${productId}`);
    expect(store.getPlanInventory("hostinger-single")!.quantity).toBe(beforeSingle);
    expect(store.getPlanInventory("hostinger-premium")!.quantity).toBe(beforePremium);
    expect(getCatalogStore().getProduct(productId)?.status).toBe("draft");
    expect(model).not.toHaveBeenCalled();
  });

  it("không hiểu từ đơn chung chung là mã gói Hostinger Đơn", async () => {
    ollamaAnswer({
      kind: "inventory_add", answer: "Chuẩn bị thêm suất.",
      targetId: "hostinger-single", amount: 5,
    });
    const response = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Thêm 5 đơn" }],
    }));
    expect((await response.json() as { prepared: unknown[] }).prepared).toHaveLength(0);
  });

  it("hiểu lệnh cộng thêm suất nhưng không biến câu không duyệt hủy thành duyệt", async () => {
    ollamaAnswer({ kind: "inventory_add", answer: "Chuẩn bị cộng suất.", targetId: "hostinger-single", amount: 4 });
    const inventory = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Cộng thêm 4 suất vào hostinger-single" }],
    }));
    expect((await inventory.json() as { prepared: unknown[] }).prepared).toHaveLength(1);

    const sale = getPaymentStore().createSaleRequest({
      productId: "hostinger-premium", provider: "Hostinger", productName: "Premium", contact: "synthetic-cancel@hostora.invalid",
      profile: { customerName: "Khách thử nghiệm", phone: "", companyName: "Cửa hàng mẫu", businessType: "Bán lẻ", currentWebsite: "", mainOffer: "Hàng mẫu", serviceArea: "Toàn quốc", seoGoals: "", websiteStatus: "idea", websiteGoal: "Mở shop", targetCustomers: "Người mua trực tuyến", estimatedTraffic: "under_1k", budgetRange: "under_500k" },
      consultationPreference: "ai", consultationChannel: "email",
      pricing: { baseAmountVnd: 1_867_200, monthlyVnd: 38_900, billingMonths: 48, verifiedAt: "2026-10-23" },
    });
    getPaymentStore().cancelSaleRequest(sale.id, sale.accessCode, "Khách thử nghiệm xin hủy yêu cầu mua.");
    ollamaAnswer({ kind: "cancel_approve", answer: "Chuẩn bị duyệt hủy.", targetId: sale.id });
    const negated = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: `Không duyệt hủy ${sale.id}` }],
    }));
    expect((await negated.json() as { prepared: unknown[] }).prepared).toHaveLength(0);
    ollamaAnswer({ kind: "cancel_reject", answer: "Chuẩn bị từ chối hủy.", targetId: sale.id });
    const rejected = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: `Không duyệt hủy ${sale.id}` }],
    }));
    expect((await rejected.json() as { prepared: Array<{ action: { kind: string } }> }).prepared[0].action.kind).toBe("cancel_reject");
  });

  it("chặn lệnh bị phủ định dù model vẫn đề xuất thao tác", async () => {
    ollamaAnswer({ kind: "inventory_add", answer: "Chuẩn bị thêm suất.", targetId: "hostinger-premium", amount: 4 });
    const inventory = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Đừng thêm 4 suất vào hostinger-premium" }],
    }));
    expect((await inventory.json() as { prepared: unknown[] }).prepared).toHaveLength(0);

    const productId = "hostora-assistant-negated-test";
    getCatalogStore().createProduct({
      id: productId, provider: "HOSTORA", name: "Dịch vụ thử phủ định", category: "monitoring",
      priceFromVnd: null, billingUnit: "contact", summary: "Dịch vụ tổng hợp để thử lệnh phủ định.",
      bestFor: ["cửa hàng thử nghiệm"], sourceUrl: "https://hostora.example/services/negated-test",
      verifiedAt: "2026-12-10", status: "draft",
    });
    ollamaAnswer({ kind: "catalog_publish", answer: "Chuẩn bị xuất bản.", targetId: productId });
    const catalog = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: `Không xuất bản ${productId}` }],
    }));
    expect((await catalog.json() as { prepared: unknown[] }).prepared).toHaveLength(0);

    const sale = getPaymentStore().createSaleRequest({
      productId: "hostinger-premium", provider: "Hostinger", productName: "Premium", contact: "synthetic-negated@hostora.invalid",
      profile: { customerName: "Khách thử nghiệm", phone: "", companyName: "Cửa hàng mẫu", businessType: "Bán lẻ", currentWebsite: "", mainOffer: "Hàng mẫu", serviceArea: "Toàn quốc", seoGoals: "", websiteStatus: "idea", websiteGoal: "Mở shop", targetCustomers: "Người mua trực tuyến", estimatedTraffic: "under_1k", budgetRange: "under_500k" },
      consultationPreference: "ai", consultationChannel: "email",
      pricing: { baseAmountVnd: 1_867_200, monthlyVnd: 38_900, billingMonths: 48, verifiedAt: "2026-10-23" },
    });
    ollamaAnswer({ kind: "create_invoice", answer: "Chuẩn bị hóa đơn.", targetId: sale.id });
    const invoice = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: `Chưa làm hóa đơn từ ${sale.id}` }],
    }));
    expect((await invoice.json() as { prepared: unknown[] }).prepared).toHaveLength(0);
    getPaymentStore().cancelSaleRequest(sale.id, sale.accessCode, "Khách thử nghiệm yêu cầu hủy.");
    ollamaAnswer({ kind: "cancel_approve", answer: "Chuẩn bị duyệt hủy.", targetId: sale.id });
    const cancellation = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: `Đừng duyệt hủy ${sale.id}` }],
    }));
    expect((await cancellation.json() as { prepared: unknown[] }).prepared).toHaveLength(0);
  });

  it("giữ câu trả lời phân tích khi câu hỏi có từ giống lệnh thao tác", async () => {
    ollamaAnswer({ answer: "Đây là câu trả lời phân tích từ dữ liệu shop.", actions: [] });
    for (const content of [
      "Nên phân tích hành trình khách ra sao?",
    ]) {
      const response = await askAssistant(request("/api/admin/assistant", {
        messages: [{ role: "user", content }],
      }));
      expect(response.status).toBe(200);
      expect((await response.json() as { answer: string }).answer).toBe("Đây là câu trả lời phân tích từ dữ liệu shop.");
    }
    const revenue = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Doanh thu tăng hay giảm trong 30 ngày?" }],
    }));
    expect((await revenue.json() as { answer: string }).answer).toContain("Doanh thu đã ghi nhận trong 30 ngày gần nhất");
    const missing = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Cần thêm sản phẩm gì cho shop?" }],
    }));
    expect((await missing.json() as { answer: string }).answer).toMatch(/Nhóm danh mục chưa có|đã phủ đủ/);
    const pending = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Yêu cầu mua nào đang chờ lên đơn?" }],
    }));
    expect((await pending.json() as { answer: string }).answer).toContain("Yêu cầu mua còn trạng thái “mới”");
    const priority = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Tôi nên ưu tiên việc gì hôm nay cho shop?" }],
    }));
    expect((await priority.json() as { answer: string }).answer).toContain("Ưu tiên theo dữ liệu hiện có:");
    const whyRevenue = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Vì sao doanh thu giảm khi khách hỏi mua?" }],
    }));
    const whyRevenueAnswer = (await whyRevenue.json() as { answer: string }).answer;
    expect(whyRevenueAnswer).toContain("chưa xác định được nguyên nhân doanh thu tăng/giảm");
    expect(whyRevenueAnswer).toContain("Yêu cầu mua còn trạng thái “mới”");
  });

  it("giữ phần liệt kê shop khi admin hỏi dữ liệu cùng lúc với lệnh kho", async () => {
    const store = getPaymentStore();
    const sale = store.createSaleRequest({
      productId: "hostinger-web-hosting",
      provider: "Hostinger",
      productName: "Web Hosting",
      contact: "synthetic-mixed@hostora.invalid",
      profile: {
        customerName: "Khách mẫu", phone: "", companyName: "Shop thử",
        businessType: "Bán lẻ", currentWebsite: "", mainOffer: "Hàng mẫu",
        serviceArea: "Toàn quốc", seoGoals: "", websiteStatus: "idea",
        websiteGoal: "Mở shop", targetCustomers: "Người mua trực tuyến",
        estimatedTraffic: "under_1k", budgetRange: "under_500k",
      },
      consultationPreference: "ai",
      consultationChannel: "email",
      pricing: {
        baseAmountVnd: 955_200, monthlyVnd: 19_900,
        billingMonths: 48, verifiedAt: "2026-10-23",
      },
    });
    const mock = ollamaAnswer({
      answer: "Đã chuẩn bị thao tác.",
      kind: "inventory_add",
      targetId: "hostinger-single",
      amount: 2,
    });
    const response = await askAssistant(request("/api/admin/assistant", {
      messages: [{
        role: "user",
        content: "Thêm 2 suất vào hostinger-single; shop có sản phẩm gì và yêu cầu mua nào đang chờ?",
      }],
    }));
    expect(response.status).toBe(200);
    const body = await response.json() as { answer: string; prepared: unknown[] };
    expect(body.prepared).toHaveLength(1);
    expect(body.answer).toContain("Hostinger Web Hosting (hostinger-web-hosting)");
    expect(body.answer).toContain(sale.id);
    expect(body.answer).not.toContain(sale.contact);
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it("không chuẩn bị cập nhật kho từ câu hỏi giả định dù model trả action", async () => {
    ollamaAnswer({ kind: "inventory_add", answer: "Đây chỉ là giả định.", targetId: "hostinger-premium", amount: 4 });
    for (const content of [
      "Nếu thêm 4 suất vào hostinger-premium thì sao? Chưa thực hiện nhé.",
      "Chỉ cho biết nếu thêm 4 suất vào hostinger-premium thì tồn kho ra sao.",
    ]) {
      const response = await askAssistant(request("/api/admin/assistant", {
        messages: [{ role: "user", content }],
      }));
      expect(response.status).toBe(200);
      const body = await response.json() as { prepared: unknown[]; autoEligible: boolean };
      expect(body.prepared).toHaveLength(0);
      expect(body.autoEligible).toBe(false);
    }
  });

  it("vừa trả giá có nguồn vừa chuẩn bị cập nhật kho trong một tin", async () => {
    ollamaAnswer({
      answer: "Chuẩn bị thêm 5 suất.",
      kind: "inventory_add",
      targetId: "hostinger-premium",
      amount: 5,
    });
    const response = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Giá hostinger-premium bao nhiêu? Thêm 5 suất vào hostinger-premium" }],
    }));
    const body = await response.json() as { answer: string; prepared: unknown[] };
    expect(body.answer).toContain("38.900 ₫/tháng");
    expect(body.answer).toContain("xác minh 2026-10-23");
    expect(body.prepared).toHaveLength(1);
  });

  it("chỉ lập hóa đơn từ mã yêu cầu được admin nêu rõ và xác nhận", async () => {
    const sale = getPaymentStore().createSaleRequest({
      productId: "hostinger-premium",
      provider: "Hostinger",
      productName: "Premium",
      contact: "buyer@example.invalid",
      profile: {
        customerName: "Khách thử nghiệm",
        phone: "",
        companyName: "Cửa hàng mẫu",
        businessType: "Bán lẻ",
        currentWebsite: "",
        mainOffer: "Sản phẩm mẫu",
        serviceArea: "Toàn quốc",
        seoGoals: "",
        websiteStatus: "idea",
        websiteGoal: "Mở shop",
        targetCustomers: "Khách trực tuyến",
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
    ollamaAnswer({
      kind: "create_invoice",
      answer: "Chuẩn bị lập hóa đơn.",
      targetId: sale.id,
      amount: null,
    });
    const vague = await askAssistant(
      request("/api/admin/assistant", {
        messages: [{ role: "user", content: "Lập hóa đơn cho khách mới nhất" }],
      }),
    );
    expect(((await vague.json()) as { action: unknown }).action).toBeNull();

    const response = await askAssistant(
      request("/api/admin/assistant", {
        messages: [
          { role: "user", content: `Lập hóa đơn từ yêu cầu mua ${sale.id}` },
        ],
      }),
    );
    const body = (await response.json()) as {
      action: { requestId: string };
      actionToken: string;
    };
    expect(body.action.requestId).toBe(sale.id);
    expect(
      getPaymentStore()
        .listSaleRequests()
        .find((item) => item.id === sale.id)?.status,
    ).toBe("new");
    const executed = await executeAssistant(
      request("/api/admin/assistant/execute", { token: body.actionToken }),
    );
    expect(executed.status).toBe(200);
    expect(
      getPaymentStore()
        .listSaleRequests()
        .find((item) => item.id === sale.id)?.status,
    ).toBe("invoiced");
    expect(
      (
        await executeAssistant(
          request("/api/admin/assistant/execute", { token: body.actionToken }),
        )
      ).status,
    ).toBe(409);
  });

  it("chuẩn bị nhiều lệnh kho và xuất bản trong một lượt, xác nhận từng bước", async () => {
    const productId = "hostora-assistant-multi-test";
    getCatalogStore().createProduct({
      id: productId,
      provider: "HOSTORA",
      name: "Chăm sóc website thử nghiệm",
      category: "monitoring",
      priceFromVnd: null,
      billingUnit: "contact",
      summary: "Dịch vụ thử nghiệm để kiểm tra luồng xuất bản theo lệnh admin.",
      bestFor: ["cửa hàng thử nghiệm"],
      sourceUrl: "https://hostora.example/services/multi-test",
      verifiedAt: "2026-12-10",
      status: "draft",
    });
    const beforeSingle = getPaymentStore().getPlanInventory("hostinger-single")!.quantity;
    const beforePremium = getPaymentStore().getPlanInventory("hostinger-premium")!.quantity;
    ollamaAnswer({
      answer: "Chuẩn bị 3 thao tác.",
      actions: [
        { kind: "inventory_add", targetId: "hostinger-single", amount: 2 },
        { kind: "inventory_add", targetId: "hostinger-premium", amount: 3 },
        { kind: "catalog_publish", targetId: productId, amount: null },
      ],
    });
    const response = await askAssistant(request("/api/admin/assistant", { messages: [{ role: "user", content: `Thêm 2 suất vào hostinger-single; thêm 3 suất vào hostinger-premium; xuất bản ${productId}` }] }));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { autoEligible: boolean; prepared: Array<{ action: { kind: string }; token: string }> };
    expect(body.prepared.map((entry) => entry.action.kind)).toEqual(["inventory_add", "inventory_add", "catalog_status"]);
    expect(body.autoEligible).toBe(true);
    expect(getPaymentStore().getPlanInventory("hostinger-single")!.quantity).toBe(beforeSingle);
    expect(getCatalogStore().getProduct(productId)?.status).toBe("draft");
    for (const entry of body.prepared)
      expect((await executeAssistant(request("/api/admin/assistant/execute", { token: entry.token }))).status).toBe(200);
    expect(getPaymentStore().getPlanInventory("hostinger-single")!.quantity).toBe(beforeSingle + 2);
    expect(getPaymentStore().getPlanInventory("hostinger-premium")!.quantity).toBe(beforePremium + 3);
    expect(getCatalogStore().getProduct(productId)?.status).toBe("published");
    expect((await executeAssistant(request("/api/admin/assistant/execute", { token: body.prepared[0].token }))).status).toBe(409);
  });

  it("chuẩn bị đủ lệnh ghép rõ ràng, nhưng không tự chạy khi một bước bị phủ định", async () => {
    ollamaAnswer({ kind: "inventory_add", targetId: "hostinger-single", amount: 2, answer: "Chuẩn bị thêm suất." });
    const omitted = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Thêm 2 suất vào hostinger-single; thêm 3 suất vào hostinger-premium" }],
    }));
    const omittedBody = await omitted.json() as { autoEligible: boolean; prepared: unknown[] };
    expect(omittedBody.prepared).toHaveLength(2);
    expect(omittedBody.autoEligible).toBe(true);

    const negated = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Thêm 2 suất vào hostinger-single; đừng thêm 3 suất vào hostinger-premium" }],
    }));
    const negatedBody = await negated.json() as { autoEligible: boolean; prepared: unknown[] };
    expect(negatedBody.prepared).toHaveLength(1);
    expect(negatedBody.autoEligible).toBe(false);
  });

  it("hiểu câu đặt lại mức kho với mã gói và số lượng rõ ràng", async () => {
    ollamaAnswer({ kind: "inventory_set", targetId: "hostinger-single", amount: 9, answer: "Chuẩn bị đặt lại kho." });
    const response = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Kho hostinger-single đặt lại mức 9 suất" }],
    }));
    const body = await response.json() as { autoEligible: boolean; prepared: Array<{ action: { kind: string; after: number } }> };
    expect(body.prepared[0].action).toMatchObject({ kind: "inventory_set", after: 9 });
    expect(body.autoEligible).toBe(true);
  });

  it("không tự đổi kiểu thao tác kho khi model nhầm thêm với đặt lại", async () => {
    ollamaAnswer({ kind: "inventory_set", targetId: "hostinger-single", amount: 5, answer: "Chuẩn bị đặt kho." });
    const add = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Vui lòng thêm 5 suất vào hostinger-single" }],
    }));
    expect(await add.json()).toMatchObject({ autoEligible: false, prepared: [] });

    ollamaAnswer({ kind: "inventory_add", targetId: "hostinger-single", amount: 5, answer: "Chuẩn bị thêm kho." });
    const set = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Vui lòng đặt số lượng hostinger-single thành 5 suất" }],
    }));
    expect(await set.json()).toMatchObject({ autoEligible: false, prepared: [] });
  });

  it("không chạy lệnh do nội dung nguồn gợi ý khi admin chỉ hỏi thông tin", async () => {
    ollamaAnswer({
      answer: "Tôi thấy một chỉ dẫn trong mô tả sản phẩm.",
      actions: [
        { kind: "inventory_set", targetId: "hostinger-premium", amount: 50 },
        { kind: "catalog_archive", targetId: "hostora-sync-a", amount: null },
      ],
    });
    const response = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Cho tôi xem tình hình shop và mô tả sản phẩm" }],
    }));
    expect(await response.json()).toMatchObject({ autoEligible: false, prepared: [] });
  });

  it("duyệt hủy yêu cầu mua chỉ khi mã HSR và trạng thái hiện tại khớp", async () => {
    const sale = getPaymentStore().createSaleRequest({
      productId: "hostinger-premium", provider: "Hostinger", productName: "Premium", contact: "cancel@example.invalid",
      profile: { customerName: "Khách thử nghiệm", phone: "", companyName: "Cửa hàng mẫu", businessType: "Bán lẻ", currentWebsite: "", mainOffer: "Hàng mẫu", serviceArea: "Toàn quốc", seoGoals: "", websiteStatus: "idea", websiteGoal: "Mở shop", targetCustomers: "Người mua trực tuyến", estimatedTraffic: "under_1k", budgetRange: "under_500k" },
      consultationPreference: "ai", consultationChannel: "email",
      pricing: { baseAmountVnd: 1_867_200, monthlyVnd: 38_900, billingMonths: 48, verifiedAt: "2026-10-23" },
    });
    getPaymentStore().cancelSaleRequest(sale.id, sale.accessCode, "Khách đổi ý và muốn hủy yêu cầu mua.");
    ollamaAnswer({ answer: "Chuẩn bị duyệt hủy.", actions: [{ kind: "cancel_approve", targetId: sale.id, amount: null }] });
    const response = await askAssistant(request("/api/admin/assistant", { messages: [{ role: "user", content: `Duyệt hủy ${sale.id}` }] }));
    const body = (await response.json()) as { prepared: Array<{ action: { kind: string }; token: string }> };
    expect(body.prepared[0].action.kind).toBe("cancel_approve");
    expect((await executeAssistant(request("/api/admin/assistant/execute", { token: body.prepared[0].token }))).status).toBe(200);
    expect(getPaymentStore().listSaleRequests().find((item) => item.id === sale.id)?.status).toBe("cancelled");
    expect((await executeAssistant(request("/api/admin/assistant/execute", { token: body.prepared[0].token }))).status).toBe(409);
  });

  it("vẫn thấy yêu cầu chờ xử lý khi hơn 100 yêu cầu mới hơn thuộc trạng thái khác", async () => {
    const store = getPaymentStore();
    const createRequest = (index: number) => store.createSaleRequest({
      productId: "hostinger-premium", provider: "Hostinger", productName: "Premium",
      contact: `synthetic-${index}@hostora.invalid`,
      profile: { customerName: "Khách thử nghiệm", phone: "", companyName: "Cửa hàng mẫu", businessType: "Bán lẻ", currentWebsite: "", mainOffer: "Hàng mẫu", serviceArea: "Toàn quốc", seoGoals: "", websiteStatus: "idea", websiteGoal: "Mở shop", targetCustomers: "Người mua trực tuyến", estimatedTraffic: "under_1k", budgetRange: "under_500k" },
      consultationPreference: "ai", consultationChannel: "email",
      pricing: { baseAmountVnd: 1_867_200, monthlyVnd: 38_900, billingMonths: 48, verifiedAt: "2026-10-23" },
    });
    const pending = createRequest(0);
    await new Promise((resolve) => setTimeout(resolve, 5));
    for (let index = 1; index <= 101; index += 1) {
      const newer = createRequest(index);
      store.cancelSaleRequest(newer.id, newer.accessCode, "Khách thử nghiệm yêu cầu hủy.");
    }
    const facts = adminAssistantFacts();
    expect(facts.requests.new).toBeGreaterThan(0);
    expect(facts.pendingRequests.map((item) => item.id)).toContain(pending.id);
  });

  it("trả số đơn và doanh thu theo mã sản phẩm từ SQLite mà không hỏi model", async () => {
    const store = getPaymentStore();
    const before = store.getProductSalesAnalytics("hostinger-premium");
    const invoice = store.createInvoice({
      productId: "hostinger-premium", title: "Premium", partnerProvider: "Hostinger",
      saleType: "partner_service", amountVnd: 1_867_200,
    });
    store.markPaid(invoice.id, "demo", "assistant-product-sales-test", invoice.amountVnd, "vnd");
    const mock = vi.fn();
    vi.stubGlobal("fetch", mock);
    const response = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Sản phẩm hostinger-premium bán được bao nhiêu đơn?" }],
    }));
    expect(response.status).toBe(200);
    const after = store.getProductSalesAnalytics("hostinger-premium");
    expect(after.paidOrders).toBe(before.paidOrders + 1);
    expect(after.revenueVnd).toBe(before.revenueVnd + 1_867_200);
    const answer = (await response.json() as { answer: string }).answer;
    expect(answer).toContain(`hostinger-premium): ${after.paidOrders} đơn đã ghi nhận`);
    expect(answer).toContain(`${after.revenueVnd.toLocaleString("vi-VN")} ₫`);
    expect(answer).toContain("30 ngày gần nhất");
    const overview = await askAssistant(request("/api/admin/assistant", {
      messages: [{ role: "user", content: "Sản phẩm nào bán chạy? Cho số đơn và doanh thu từng sản phẩm." }],
    }));
    expect((await overview.json() as { answer: string }).answer).toContain("hostinger-premium");
    expect(mock).not.toHaveBeenCalled();
  });
});

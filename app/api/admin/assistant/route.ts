import { z } from "zod";
import { hostingCatalog } from "@/data/hosting-catalog";
import adminAssistantPrompt from "@/data/admin-assistant-prompt.json";
import { directShopAnswer } from "@/lib/admin/assistant-answers";
import { actionDescription } from "@/lib/admin/assistant-presentation";
import {
  adminAssistantFacts,
  proposedCancellationAction,
  proposedCatalogStatusAction,
  proposedInventoryAction,
  proposedInvoiceAction,
  safeAssistantMessage,
  signAssistantAction,
} from "@/lib/admin/assistant";
import { ADMIN_ASSISTANT_MODEL, OLLAMA_BASE_URL, structuredChat } from "@/lib/ollama";
import {
  ADMIN_COOKIE,
  adminSessionFromRequest,
  sameOrigin,
} from "@/lib/payments/admin-auth";
import {
  jsonError,
  noStoreJson,
  parseSmallJson,
} from "@/lib/payments/route-utils";
import type { AssistantFacts } from "@/lib/admin/assistant";

export const runtime = "nodejs";

const inputSchema = z
  .object({
    messages: z
      .array(
        z
          .object({
            role: z.enum(["user", "assistant"]),
            content: z.string().trim().min(1).max(1000),
          })
          .strict(),
      )
      .min(1)
      .max(8),
  })
  .strict();

const plannedActionSchema = z.object({
  kind: z.enum([
    "inventory_add",
    "inventory_set",
    "create_invoice",
    "catalog_publish",
    "catalog_archive",
    "catalog_draft",
    "cancel_approve",
    "cancel_reject",
  ]),
  targetId: z.string().max(100),
  amount: z.number().int().nullable(),
}).strict();

const planSchema = z
  .object({
    answer: z.string().trim().min(1).max(3200),
    actions: z.array(plannedActionSchema).max(5),
  })
  .strict();

const planJsonSchema = {
  type: "object",
  properties: {
    answer: { type: "string" },
    actions: {
      type: "array",
      maxItems: 5,
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["inventory_add", "inventory_set", "create_invoice", "catalog_publish", "catalog_archive", "catalog_draft", "cancel_approve", "cancel_reject"] },
          targetId: { type: "string" },
          amount: { type: ["integer", "null"] },
        },
        required: ["kind", "targetId", "amount"],
        additionalProperties: false,
      },
    },
  },
  required: ["answer", "actions"],
  additionalProperties: false,
};

function adminSessionToken(request: Request) {
  return (
    request.headers
      .get("cookie")
      ?.split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${ADMIN_COOKIE}=`))
      ?.slice(ADMIN_COOKIE.length + 1) ?? ""
  );
}

function explicitAmount(message: string, planId: string, amount: number) {
  const plan = hostingCatalog.find((item) => item.id === planId);
  if (!plan) return false;
  const names = [planId, `${plan.provider} ${plan.name}`, plan.name]
    .sort((left, right) => right.length - left.length);
  let command = message.toLocaleLowerCase("vi");
  for (const name of names)
    command = command.replaceAll(name.toLocaleLowerCase("vi"), " ");
  const quantities = [
    ...command.matchAll(/(?:thêm|nhập|tăng|đặt|cập nhật|sửa|set)\s+(?:số lượng\s+)?(\d[\d.,]*)/giu),
    ...command.matchAll(/(?:đặt\s+lại\s+mức|đặt\s+số\s+lượng|chỉnh\s+tồn\s+kho|cập\s+nhật\s+số\s+lượng)\s*(?:(?:thành|còn|về)\s+)?(\d[\d.,]*)/giu),
    ...command.matchAll(/(\d[\d.,]*)\s*(?:suất|gói)\b/giu),
  ];
  return quantities.some((match) => Number(match[1].replace(/[.,]/g, "")) === amount);
}

function namedPlan(message: string, planId: string) {
  const plan = hostingCatalog.find((item) => item.id === planId);
  if (!plan) return false;
  const normalized = message.toLocaleLowerCase("vi");
  if (normalized.includes(planId.toLocaleLowerCase("vi"))) return true;
  const fullName = `${plan.provider} ${plan.name}`.toLocaleLowerCase("vi");
  if (normalized.includes(fullName)) return true;
  return (
    plan.name.trim().length >= 5 && hostingCatalog.filter(
      (item) =>
        item.name.toLocaleLowerCase("vi") === plan.name.toLocaleLowerCase("vi"),
    ).length === 1 && normalized.includes(plan.name.toLocaleLowerCase("vi"))
  );
}

function directInventoryCommand(message: string) {
  const trimmed = message.trim();
  const add = /^(?:thêm|nhập thêm|cộng thêm)\s+([1-9]\d{0,4})\s+suất\s+(?:vào|cho)\s+([a-z0-9-]+)$/iu.exec(trimmed);
  if (add && hostingCatalog.some((item) => item.id === add[2]))
    return proposedInventoryAction("inventory_add", add[2], Number(add[1]));
  const set = /^(?:đặt|set)\s+(?:số lượng\s+)?([a-z0-9-]+)\s+(?:thành|còn)\s+(\d{1,5})\s+suất$/iu.exec(trimmed);
  if (set && hostingCatalog.some((item) => item.id === set[1]))
    return proposedInventoryAction("inventory_set", set[1], Number(set[2]));
  return null;
}

function directInvoiceId(message: string) {
  const trimmed = message.trim();
  const match = /^(?:(?:lập|tạo|làm|xuất)\s+hóa đơn|(?:lên|tạo)\s+đơn)\s+(?:từ\s+)?(?:yêu cầu mua\s+|yêu cầu\s+|mã\s+)?(HSR-[A-F0-9]{10})$/iu.exec(trimmed);
  return match?.[1].toUpperCase() ?? null;
}

function directClauseAction(clause: string) {
  const inventory = directInventoryCommand(clause);
  if (inventory) return inventory;
  const invoiceId = directInvoiceId(clause);
  if (invoiceId) return proposedInvoiceAction(invoiceId);
  const catalog = /^(xuất bản|đăng bán|mở bán|lưu trữ|ẩn|ngừng bán)\s+(?:sản phẩm\s+)?([a-z0-9-]+)$/iu.exec(clause.trim());
  if (catalog)
    return proposedCatalogStatusAction(
      catalog[2],
      /^(?:xuất bản|đăng bán|mở bán)$/iu.test(catalog[1]) ? "published" : "archived",
    );
  const draft = /^(?:đưa|chuyển)\s+(?:sản phẩm\s+)?([a-z0-9-]+)\s+(?:về|thành)\s+(?:bản\s+)?nháp$/iu.exec(clause.trim());
  if (draft) return proposedCatalogStatusAction(draft[1], "draft");
  const approve = /^(?:duyệt|chấp nhận|xác nhận|đồng ý)\s+(?:yêu cầu\s+)?hủy\s+(HSR-[A-F0-9]{10})$/iu.exec(clause.trim());
  if (approve) return proposedCancellationAction(approve[1].toUpperCase(), "approve");
  const reject = /^(?:từ chối|bác|không\s+duyệt|không\s+chấp nhận)\s+(?:yêu cầu\s+)?hủy\s+(HSR-[A-F0-9]{10})$/iu.exec(clause.trim());
  if (reject) return proposedCancellationAction(reject[1].toUpperCase(), "reject");
  return null;
}

function directBatchActions(message: string) {
  const clauses = message.split(/\s*(?:;|\n)\s*/u).filter(Boolean);
  if (clauses.length < 2 || clauses.length > 5) return null;
  const actions: NonNullable<ReturnType<typeof directClauseAction>>[] = [];
  const targets = new Set<string>();
  for (const clause of clauses) {
    if (isAnalysisOnlyClause(clause)) return null;
    const action = directClauseAction(clause);
    if (!action) return null;
    const target = "planId" in action ? action.planId
      : "productId" in action ? action.productId : action.requestId;
    if (targets.has(target)) return null;
    targets.add(target);
    actions.push(action);
  }
  return actions;
}

function preparedSummary(actions: readonly NonNullable<ReturnType<typeof directClauseAction>>[]) {
  return `Đã chuẩn bị ${actions.length} thao tác theo thứ tự:\n${actions.map((action, index) => `${index + 1}. ${actionDescription(action)}`).join("\n")}\nHãy kiểm tra bản xem trước rồi xác nhận.`;
}

function splitCommandClauses(message: string) {
  return message.split(/\s*(?:;|\n|,|\s+và\s+|\s+rồi\s+|\s+sau đó\s+)\s*/iu).filter(Boolean);
}

function commandClause(message: string, targetId: string, allowWholeMessage = false) {
  const clauses = splitCommandClauses(message);
  const found = clauses.filter((clause) => clause.toLocaleLowerCase("vi").includes(targetId.toLocaleLowerCase("vi")));
  return found.length === 1 ? found[0] : allowWholeMessage ? message : null;
}

function isAnalysisOnlyClause(clause: string) {
  return /(?:^|\s)(?:nếu|giả sử|ví dụ|chỉ\s+(?:cho biết|hỏi|xem|giải thích|phân tích)|đang\s+(?:cân nhắc|xem xét)|chưa\s+(?:muốn|quyết định|làm|thực hiện)|không\s+(?:làm|thực hiện)|đừng\s+(?:làm|thực hiện)|trước\s+khi|rồi\s+mới)(?:\s|$|[.,!?])/iu.test(clause);
}

function directPriceAnswer(message: string, facts: AssistantFacts) {
  if (!/(?:giá|bao nhiêu|chi phí|phí gói)/iu.test(message)) return null;
  if (!/(?:giá|chi phí|phí gói)/iu.test(message) && /(?:bán được|đã bán|số đơn|bao nhiêu đơn|đơn đã trả|doanh thu|số lượng bán)/iu.test(message)) return null;
  const normalized = message.toLocaleLowerCase("vi");
  const matchedPlans = facts.plans.filter(
    (item) =>
      normalized.includes(item.id.toLocaleLowerCase("vi")) ||
      normalized.includes(
        `${item.provider} ${item.name}`.toLocaleLowerCase("vi"),
      ) ||
      (item.name.trim().length >= 5 && hostingCatalog.filter(
        (plan) =>
          plan.name.toLocaleLowerCase("vi") ===
          item.name.toLocaleLowerCase("vi"),
      ).length === 1 &&
        normalized.includes(item.name.toLocaleLowerCase("vi"))),
  );
  const money = (value: number) => `${value.toLocaleString("vi-VN")} ₫`;
  if (matchedPlans.length === 1) {
    const item = matchedPlans[0];
    return `${item.provider} ${item.name}: giá ưu đãi ${item.promoMonthlyVnd === null ? "chưa có dữ liệu" : `${money(item.promoMonthlyVnd)}/tháng`}${item.billingMonths ? `, áp dụng kỳ hạn ${item.billingMonths} tháng` : ""}. Giá gia hạn ${item.renewalMonthlyVnd === null ? "chưa có dữ liệu" : `${money(item.renewalMonthlyVnd)}/tháng`}. Nguồn: ${item.sourceUrl} (xác minh ${item.verifiedAt}). Hãy kiểm tra lại với nhà cung cấp trước khi báo giá.`;
  }
  const matchedProducts = facts.products.filter(
    (item) =>
      normalized.includes(item.id.toLocaleLowerCase("vi")) ||
      normalized.includes(
        `${item.provider} ${item.name}`.toLocaleLowerCase("vi"),
      ),
  );
  if (matchedProducts.length !== 1) return null;
  const item = matchedProducts[0];
  const unit = {
    month: "/tháng",
    year: "/năm",
    usage: " theo mức dùng",
    contact: "",
  }[item.billingUnit];
  return `${item.provider} ${item.name}: ${item.priceFromVnd === null ? "chưa có dữ liệu giá" : `giá từ ${money(item.priceFromVnd)}${unit}`}. Trạng thái: ${item.status}. Nguồn: ${item.sourceUrl} (xác minh ${item.verifiedAt}). Hãy kiểm tra điều kiện và giá hiện tại trước khi báo khách.`;
}

export function GET(request: Request) {
  if (!adminSessionFromRequest(request))
    return jsonError("Cần đăng nhập quản trị.", 401);
  return noStoreJson({ facts: adminAssistantFacts(), model: ADMIN_ASSISTANT_MODEL });
}

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return jsonError("Nguồn yêu cầu không hợp lệ.", 403);
  if (!adminSessionFromRequest(request))
    return jsonError("Cần đăng nhập quản trị.", 401);
  let input: z.infer<typeof inputSchema>;
  try {
    input = await parseSmallJson(request, inputSchema, 9_000);
  } catch {
    return jsonError("Tin nhắn chưa hợp lệ hoặc quá dài.", 400);
  }
  if (input.messages.at(-1)?.role !== "user")
    return jsonError("Tin nhắn cuối phải do admin gửi.", 400);
  const latest = input.messages.at(-1)!.content;
  const facts = adminAssistantFacts();
  const hasCommand =
    (/(?:thêm|nhập|tăng|đặt|cập nhật|sửa|set)\s+\d[\d.,]*/iu.test(latest) &&
      facts.plans.some((plan) => namedPlan(latest, plan.id))) ||
    (/(?:lên đơn|tạo đơn|lập hóa đơn|làm hóa đơn|tạo hóa đơn|xuất hóa đơn)/iu.test(latest) &&
      /HSR-[A-F0-9]{10}/iu.test(latest)) ||
    (/(?:xuất bản|đăng bán|mở bán|lên gian hàng|lưu trữ|ngừng bán|đưa về nháp|về nháp|trạng thái nháp)/iu.test(latest) &&
      facts.products.some((product) => latest.toLocaleLowerCase("vi").includes(product.id.toLocaleLowerCase("vi")))) ||
    (/(?:duyệt|chấp nhận|xác nhận|đồng ý|từ chối|bác|không\s+duyệt|không\s+chấp nhận)\s+(?:yêu cầu\s+)?hủy/iu.test(latest) &&
      /HSR-[A-F0-9]{10}/iu.test(latest));
  const priceAnswer = directPriceAnswer(latest, facts);
  const shopAnswer = directShopAnswer(latest, facts);
  if ((priceAnswer || shopAnswer) && !hasCommand)
    return noStoreJson({
      answer: [priceAnswer, shopAnswer].filter(Boolean).join("\n\n"),
      facts,
      prepared: [],
      autoEligible: false,
      action: null,
      actionToken: null,
    });
  const directInventory = directInventoryCommand(latest);
  if (directInventory?.kind === "inventory_add" || directInventory?.kind === "inventory_set") {
    const token = signAssistantAction(directInventory, adminSessionToken(request));
    return noStoreJson({
      answer: `Đã chuẩn bị cập nhật ${directInventory.planName}: ${directInventory.before} → ${directInventory.after} suất.${shopAnswer ? `\n\n${shopAnswer}` : ""}`,
      facts,
      prepared: [{ action: directInventory, token }],
      autoEligible: true,
      action: directInventory,
      actionToken: token,
    });
  }
  const invoiceId = directInvoiceId(latest);
  if (invoiceId) {
    const action = proposedInvoiceAction(invoiceId);
    if (!action || action.kind !== "create_invoice")
      return noStoreJson({
        answer: `Yêu cầu ${invoiceId} không còn chờ lập hóa đơn hoặc chưa có giá hợp lệ. Chưa chuẩn bị thay đổi.`,
        facts,
        prepared: [],
        autoEligible: false,
        action: null,
        actionToken: null,
      });
    const token = signAssistantAction(action, adminSessionToken(request));
    return noStoreJson({
      answer: `Đã chuẩn bị hóa đơn từ yêu cầu ${invoiceId}. Hãy kiểm tra bản xem trước rồi xác nhận.${shopAnswer ? `\n\n${shopAnswer}` : ""}`,
      facts,
      prepared: [{ action, token }],
      autoEligible: true,
      action,
      actionToken: token,
    });
  }
  const directBatch = directBatchActions(latest);
  if (directBatch) {
    const prepared = directBatch.map((action) => ({
      action,
      token: signAssistantAction(action, adminSessionToken(request)),
    }));
    return noStoreJson({
      answer: `${preparedSummary(directBatch)}${shopAnswer ? `\n\n${shopAnswer}` : ""}`,
      facts,
      prepared,
      autoEligible: true,
      action: null,
      actionToken: null,
    });
  }
  let url: URL;
  try {
    url = new URL(OLLAMA_BASE_URL);
  } catch {
    return jsonError("Địa chỉ Ollama local chưa hợp lệ.", 503);
  }
  if (!(
    ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) &&
    ["http:", "https:"].includes(url.protocol)
  ))
    return jsonError("Local AI phải chạy trên máy chủ loopback.", 503);
  const modelFacts = {
    measuredAt: facts.measuredAt,
    orders: facts.orders,
    revenueVnd: facts.revenueVnd,
    revenue30DaysVnd: facts.revenue30DaysVnd,
    previous30DaysVnd: facts.previous30DaysVnd,
    paidOrders30Days: facts.paidOrders30Days,
    productSalesAllTime: facts.productSalesAllTime.map((item) => ({
      planId: item.planId,
      title: safeAssistantMessage(item.title),
      provider: safeAssistantMessage(item.provider),
      paidOrders: item.paidOrders,
      revenueVnd: item.revenueVnd,
    })),
    requests: facts.requests,
    lowStock: facts.lowStock,
    missingCategories: facts.missingCategories,
    missingRenewalCount: facts.missingRenewalCount,
    products: facts.products.map((item) => ({
      id: item.id,
      provider: safeAssistantMessage(item.provider),
      name: safeAssistantMessage(item.name),
      category: item.category,
      priceFromVnd: item.priceFromVnd,
      billingUnit: item.billingUnit,
      status: item.status,
      summary: safeAssistantMessage(item.summary),
      verifiedAt: item.verifiedAt,
    })),
    plans: facts.plans.map((item) => ({
      id: item.id,
      provider: item.provider,
      name: item.name,
      promoMonthlyVnd: item.promoMonthlyVnd,
      renewalMonthlyVnd: item.renewalMonthlyVnd,
      billingMonths: item.billingMonths,
      verifiedAt: item.verifiedAt,
      quantity: item.quantity,
    })),
    pendingRequests: facts.pendingRequests.map((item) => ({
      id: item.id,
      productId: item.productId,
      productName: safeAssistantMessage(item.productName),
      baseAmountVnd: item.baseAmountVnd,
      priceVerifiedAt: item.priceVerifiedAt,
      createdAt: item.createdAt,
    })),
    cancellationRequests: facts.cancellationRequests.map((item) => ({
      id: item.id,
      productName: safeAssistantMessage(item.productName),
      provider: safeAssistantMessage(item.provider),
      createdAt: item.createdAt,
    })),
    recentOrders: facts.recentOrders.map((item) => ({
      id: item.id,
      title: safeAssistantMessage(item.title),
      amountVnd: item.amountVnd,
      status: item.status,
      createdAt: item.createdAt,
    })),
  };
  try {
    const plan = await structuredChat(
      adminAssistantPrompt.system,
      JSON.stringify({
        facts: modelFacts,
        conversation: input.messages.map((item) => ({
          role: item.role,
          content: safeAssistantMessage(item.content),
        })),
      }),
      planSchema,
      planJsonSchema,
      "admin_assistant",
      undefined,
      ADMIN_ASSISTANT_MODEL,
      800,
    );
    const prepared: Array<{ action: NonNullable<ReturnType<typeof proposedInventoryAction>>; token: string }> = [];
    const matchedClauses: string[] = [];
    const targets = new Set<string>();
    for (const planned of plan.actions) {
      if (targets.has(planned.targetId)) continue;
      const clause = commandClause(latest, planned.targetId, plan.actions.length === 1);
      if (!clause || isAnalysisOnlyClause(clause)) continue;
      let action: ReturnType<typeof proposedInventoryAction> = null;
      const negatedInventory = /(?:không|đừng|chưa|chớ)\s+(?:(?:cộng\s+)?thêm|nhập|tăng|đặt|cập nhật|sửa|set|chỉnh)/iu.test(clause);
      const inventoryVerbMatches = planned.kind === "inventory_add"
        ? /(?:thêm|nhập|tăng)\b/iu.test(clause)
        : planned.kind === "inventory_set" && /(?:đặt|cập nhật|sửa|set|chỉnh)\b/iu.test(clause);
      if ((planned.kind === "inventory_add" || planned.kind === "inventory_set") && planned.amount !== null && inventoryVerbMatches && !negatedInventory && explicitAmount(clause, planned.targetId, planned.amount) && namedPlan(clause, planned.targetId))
        action = proposedInventoryAction(planned.kind, planned.targetId, planned.amount);
      if (planned.kind === "create_invoice" && /(?:lên đơn|tạo đơn|lập hóa đơn|làm hóa đơn|tạo hóa đơn|xuất hóa đơn)/iu.test(clause) && !/(?:không|đừng|chưa|chớ)\s+(?:lên đơn|tạo đơn|lập hóa đơn|làm hóa đơn|tạo hóa đơn|xuất hóa đơn)/iu.test(clause) && clause.toUpperCase().includes(planned.targetId))
        action = proposedInvoiceAction(planned.targetId);
      const negatedPublish = /(?:không|đừng|chưa|chớ)\s+(?:xuất bản|đăng bán|mở bán|cho|hiển thị)/iu.test(clause);
      const negatedArchive = /(?:không|đừng|chưa|chớ)\s+(?:lưu trữ|ẩn|ngừng bán|đưa)/iu.test(clause);
      const negatedDraft = /(?:không|đừng|chưa|chớ)\s+(?:đưa|chuyển|để)/iu.test(clause);
      if (clause.toLocaleLowerCase("vi").includes(planned.targetId.toLocaleLowerCase("vi")) && ((planned.kind === "catalog_publish" && /(?:xuất bản|đăng bán|mở bán|hiển thị|lên gian hàng)/iu.test(clause) && !negatedPublish) || (planned.kind === "catalog_archive" && /(?:lưu trữ|ẩn|ngừng bán)/iu.test(clause) && !negatedArchive) || (planned.kind === "catalog_draft" && /(?:bản nháp|về nháp|thành nháp|trạng thái nháp)/iu.test(clause) && !negatedDraft)))
        action = proposedCatalogStatusAction(planned.targetId, planned.kind === "catalog_publish" ? "published" : planned.kind === "catalog_archive" ? "archived" : "draft");
      if (clause.toUpperCase().includes(planned.targetId) && ((planned.kind === "cancel_approve" && /(?:duyệt|chấp nhận|xác nhận|đồng ý)\s+(?:yêu cầu\s+)?hủy/iu.test(clause) && !/(?:không|đừng|chưa|chớ)\s+(?:duyệt|chấp nhận|xác nhận|đồng ý)\s+(?:yêu cầu\s+)?hủy/iu.test(clause)) || (planned.kind === "cancel_reject" && /(?:từ chối|bác|không\s+duyệt|không\s+chấp nhận)\s+(?:yêu cầu\s+)?hủy/iu.test(clause))))
        action = proposedCancellationAction(planned.targetId, planned.kind === "cancel_approve" ? "approve" : "reject");
      if (action) {
        targets.add(planned.targetId);
        prepared.push({ action, token: signAssistantAction(action, adminSessionToken(request)) });
        matchedClauses.push(clause);
      }
    }
    const requestedActionClauses = splitCommandClauses(latest).filter((clause) =>
      !isAnalysisOnlyClause(clause) &&
      /(?:thêm|nhập|tăng|đặt|cập nhật|sửa|set)\s+(?:số lượng\s+)?\d|(?:đặt\s+lại\s+mức|đặt\s+số\s+lượng|chỉnh\s+tồn\s+kho|cập\s+nhật\s+số\s+lượng)\s*(?:(?:thành|còn|về)\s+)?\d|(?:lên đơn|tạo đơn|lập hóa đơn|làm hóa đơn|xuất hóa đơn|xuất bản|đăng bán|mở bán|lên gian hàng|lưu trữ|ngừng bán|đưa về nháp|về nháp|trạng thái nháp|ẩn\s+)|(?:duyệt|chấp nhận|xác nhận|đồng ý|từ chối|bác|không\s+duyệt|không\s+chấp nhận)\s+(?:yêu cầu\s+)?hủy/iu.test(clause),
    );
    const unprepared = Math.max(plan.actions.length, requestedActionClauses.length) - prepared.length;
    const autoEligible = prepared.length > 0 && unprepared === 0 &&
      requestedActionClauses.length === prepared.length &&
      requestedActionClauses.every((clause, index) => clause === matchedClauses[index]);
    const figures = /(?:doanh thu|số đơn|bao nhiêu đơn)/iu.test(latest)
      ? `Doanh thu 30 ngày: ${facts.revenue30DaysVnd.toLocaleString("vi-VN")} ₫; ${facts.paidOrders30Days} đơn đã trả; ${facts.requests.new} yêu cầu chờ báo giá.\n`
      : "";
    const answer = prepared.length
      ? `${figures}${priceAnswer ? `${priceAnswer}\n` : ""}${preparedSummary(prepared.map((item) => item.action))}${unprepared ? ` ${unprepared} thao tác chưa đủ điều kiện, hãy nêu lại riêng.` : ""}`
      : plan.actions.length || hasCommand
        ? "Mình chưa chuẩn bị được thao tác. Hãy nêu rõ mã gói/sản phẩm hoặc mã HSR, số lượng (nếu đổi kho) và hành động cần làm."
        : plan.answer;
    return noStoreJson({
      answer: shopAnswer ? `${answer}\n\n${shopAnswer}` : answer,
      facts,
      prepared,
      autoEligible,
      action: prepared.length === 1 ? prepared[0].action : null,
      actionToken: prepared.length === 1 ? prepared[0].token : null,
    });
  } catch {
    return jsonError(
      "Ollama local chưa trả lời được. Số liệu quản trị vẫn có thể xem ở bảng bên cạnh.",
      503,
    );
  }
}

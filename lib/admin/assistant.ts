import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { hostingCatalog } from "@/data/hosting-catalog";
import { getCatalogStore } from "@/lib/admin/catalog-store";
import { adminConfigFromEnv } from "@/lib/payments/admin-auth";
import { getPaymentStore } from "@/lib/payments/store";
import { redactContactInfo } from "@/lib/privacy";

export type AssistantAction =
  | {
      kind: "inventory_add" | "inventory_set";
      planId: string;
      planName: string;
      amount: number;
      before: number;
      after: number;
      id: string;
    }
  | {
      kind: "create_invoice";
      requestId: string;
      productName: string;
      amountVnd: number;
      priceVerifiedAt: string | null;
      id: string;
    }
  | {
      kind: "catalog_status";
      productId: string;
      productName: string;
      beforeStatus: "draft" | "published" | "archived";
      afterStatus: "draft" | "published" | "archived";
      updatedAt: string;
      id: string;
    }
  | {
      kind: "cancel_approve" | "cancel_reject";
      requestId: string;
      productName: string;
      id: string;
    };

export type AssistantFacts = ReturnType<typeof adminAssistantFacts>;

export function adminAssistantFacts() {
  const store = getPaymentStore();
  const products = getCatalogStore().listAdminProducts();
  const inventory = store.listPlanInventory();
  const inventoryById = new Map(inventory.map((item) => [item.planId, item]));
  const requests = store.listSaleRequestsPage({ page: 1, pageSize: 1 });
  const pendingPage = store.listSaleRequestsPage({ status: "new", page: 1, pageSize: 20 });
  const cancellationPage = store.listSaleRequestsPage({ status: "cancel_requested", page: 1, pageSize: 20 });
  const invoices = store.listInvoicesPage({ page: 1, pageSize: 10 });
  const analytics = store.getRevenueAnalytics();
  const missingCategories = [
    "hosting",
    "wordpress",
    "vps",
    "cloud",
    "domain",
    "email",
    "ssl",
    "automation",
    "workspace",
    "backup",
    "monitoring",
    "security",
  ].filter(
    (category) =>
      !products.some(
        (product) =>
          product.category === category && product.status === "published",
      ),
  );
  const lowStock = inventory.filter((item) => item.status !== "available");
  const zero = (value: number | null) => value ?? 0;
  return {
    measuredAt: new Date().toISOString(),
    orders: {
      all: zero(invoices.counts.all),
      awaitingPayment: zero(invoices.counts.awaitingPayment),
      paid: zero(invoices.counts.paid),
      refunds: zero(invoices.counts.refunds),
      cancelled: zero(invoices.counts.cancelled),
    },
    revenueVnd: zero(invoices.financials.recognizedRevenueVnd),
    revenue30DaysVnd: zero(analytics.current30Days.revenueVnd),
    paidOrders30Days: zero(analytics.current30Days.paidOrders),
    previous30DaysVnd: zero(analytics.previous30Days.revenueVnd),
    productSalesAllTime: analytics.productMix.map((item) => ({
      planId: item.planId,
      title: item.title,
      provider: item.provider,
      paidOrders: item.paidOrders,
      revenueVnd: item.revenueVnd,
    })),
    requests: {
      all: zero(requests.counts.all),
      new: zero(requests.counts.new),
      cancelRequested: zero(requests.counts.cancelRequested),
      invoiced: zero(requests.counts.invoiced),
      declined: zero(requests.counts.declined),
      cancelled: zero(requests.counts.cancelled),
    },
    products: products.map((item) => ({
      id: item.id,
      provider: item.provider,
      name: item.name,
      category: item.category,
      priceFromVnd: item.priceFromVnd,
      billingUnit: item.billingUnit,
      status: item.status,
      summary: item.summary,
      verifiedAt: item.verifiedAt,
      sourceUrl: item.sourceUrl,
    })),
    plans: hostingCatalog.map((item) => ({
      id: item.id,
      provider: item.provider,
      name: item.name,
      promoMonthlyVnd: item.promoMonthlyVnd,
      renewalMonthlyVnd: item.renewalMonthlyVnd,
      billingMonths: item.billingMonths,
      verifiedAt: item.verifiedAt,
      sourceUrl: item.sourceUrl,
      quantity: inventoryById.get(item.id)?.quantity ?? null,
    })),
    pendingRequests: pendingPage.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        productName: item.productName,
        provider: item.provider,
        baseAmountVnd: item.baseAmountVnd,
        priceVerifiedAt: item.priceVerifiedAt,
        createdAt: item.createdAt,
      })),
    cancellationRequests: cancellationPage.items.map((item) => ({
        id: item.id,
        productName: item.productName,
        provider: item.provider,
        createdAt: item.createdAt,
      })),
    recentOrders: invoices.items.map((item) => ({
      id: item.id,
      title: item.title,
      amountVnd: item.amountVnd,
      status: item.status,
      createdAt: item.createdAt,
    })),
    lowStock: lowStock.map((item) => ({
      planId: item.planId,
      planName: item.planName,
      quantity: item.quantity,
      threshold: item.lowStockThreshold,
    })),
    missingCategories,
    missingRenewalCount: hostingCatalog.filter(
      (item) => item.renewalMonthlyVnd === null,
    ).length,
  };
}

export function safeAssistantMessage(input: string) {
  // No contact fields, secret-like text, or customer profile is passed to Ollama.
  return redactContactInfo(input)
    .replace(
      /(?:tên khách|khách tên|customer name)\s*[:=]?\s*[^,.\n]{2,80}/giu,
      "[đã ẩn tên khách]",
    )
    .slice(0, 1000);
}

type TokenPayload = AssistantAction & { exp: number; session: string };

function sessionDigest(session: string) {
  return createHmac("sha256", adminConfigFromEnv().secret)
    .update(session)
    .digest("base64url");
}

export function signAssistantAction(action: AssistantAction, session: string) {
  const payload: TokenPayload = {
    ...action,
    exp: Date.now() + 5 * 60_000,
    session: sessionDigest(session),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", adminConfigFromEnv().secret)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${signature}`;
}

export function verifyAssistantAction(
  token: string,
  session: string,
): AssistantAction | null {
  if (!token || token.length > 3000 || !session) return null;
  const [encoded, signature, extra] = token.split(".");
  if (!encoded || !signature || extra) return null;
  const expected = createHmac("sha256", adminConfigFromEnv().secret)
    .update(encoded)
    .digest("base64url");
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (
    actualBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(actualBuffer, expectedBuffer)
  )
    return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as TokenPayload;
    if (
      parsed.exp < Date.now() ||
      parsed.exp > Date.now() + 5 * 60_000 ||
      parsed.session !== sessionDigest(session)
    )
      return null;
    if (!/^[a-f0-9-]{36}$/.test(parsed.id)) return null;
    if (
      parsed.kind === "create_invoice" &&
      /^HSR-[A-F0-9]{10}$/.test(parsed.requestId)
    )
      return {
        kind: parsed.kind,
        requestId: parsed.requestId,
        productName: parsed.productName,
        amountVnd: parsed.amountVnd,
        priceVerifiedAt: parsed.priceVerifiedAt,
        id: parsed.id,
      };
    if (
      parsed.kind === "catalog_status" &&
      typeof parsed.productId === "string" &&
      ["draft", "published", "archived"].includes(parsed.beforeStatus) &&
      ["draft", "published", "archived"].includes(parsed.afterStatus) &&
      typeof parsed.updatedAt === "string"
    )
      return {
        kind: parsed.kind,
        productId: parsed.productId,
        productName: parsed.productName,
        beforeStatus: parsed.beforeStatus,
        afterStatus: parsed.afterStatus,
        updatedAt: parsed.updatedAt,
        id: parsed.id,
      };
    if (
      (parsed.kind === "cancel_approve" || parsed.kind === "cancel_reject") &&
      /^HSR-[A-F0-9]{10}$/.test(parsed.requestId)
    )
      return {
        kind: parsed.kind,
        requestId: parsed.requestId,
        productName: parsed.productName,
        id: parsed.id,
      };
    if (
      (parsed.kind === "inventory_add" || parsed.kind === "inventory_set") &&
      typeof parsed.planId === "string" &&
      Number.isInteger(parsed.amount) &&
      Number.isInteger(parsed.before) &&
      Number.isInteger(parsed.after)
    )
      return {
        kind: parsed.kind,
        planId: parsed.planId,
        planName: parsed.planName,
        amount: parsed.amount,
        before: parsed.before,
        after: parsed.after,
        id: parsed.id,
      };
  } catch {
    /* invalid token */
  }
  return null;
}

export function proposedInventoryAction(
  kind: "inventory_add" | "inventory_set",
  planId: string,
  amount: number,
): AssistantAction | null {
  const item = getPaymentStore().getPlanInventory(planId);
  if (
    !item ||
    !Number.isSafeInteger(amount) ||
    amount < 0 ||
    amount > 10_000 ||
    (kind === "inventory_add" && amount === 0)
  )
    return null;
  const after = kind === "inventory_add" ? item.quantity + amount : amount;
  if (after > 100_000 || after === item.quantity) return null;
  return {
    kind,
    planId,
    planName: `${item.provider} ${item.planName}`,
    amount,
    before: item.quantity,
    after,
    id: randomUUID(),
  };
}

export function proposedInvoiceAction(
  requestId: string,
): AssistantAction | null {
  const item = getPaymentStore()
    .listSaleRequests()
    .find((request) => request.id === requestId && request.status === "new");
  if (!item || item.baseAmountVnd === null || item.baseAmountVnd < 5_000)
    return null;
  return {
    kind: "create_invoice",
    requestId,
    productName: `${item.provider} ${item.productName}`,
    amountVnd: item.baseAmountVnd,
    priceVerifiedAt: item.priceVerifiedAt,
    id: randomUUID(),
  };
}

export function proposedCatalogStatusAction(
  productId: string,
  status: "draft" | "published" | "archived",
): AssistantAction | null {
  const product = getCatalogStore().getProduct(productId);
  if (!product || product.status === status) return null;
  return {
    kind: "catalog_status",
    productId,
    productName: `${product.provider} ${product.name}`,
    beforeStatus: product.status,
    afterStatus: status,
    updatedAt: product.updatedAt,
    id: randomUUID(),
  };
}

export function proposedCancellationAction(
  requestId: string,
  decision: "approve" | "reject",
): AssistantAction | null {
  const request = getPaymentStore()
    .listSaleRequests()
    .find((item) => item.id === requestId && item.status === "cancel_requested");
  if (!request) return null;
  return {
    kind: decision === "approve" ? "cancel_approve" : "cancel_reject",
    requestId,
    productName: `${request.provider} ${request.productName}`,
    id: randomUUID(),
  };
}

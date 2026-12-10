import { z } from "zod";
import { verifyAssistantAction } from "@/lib/admin/assistant";
import { getCatalogStore } from "@/lib/admin/catalog-store";
import {
  ADMIN_COOKIE,
  adminSessionFromRequest,
  sameOrigin,
} from "@/lib/payments/admin-auth";
import { notifyInvoiceCreated, notifySaleRequestStatusChanged, scheduleOrderEmail } from "@/lib/payments/email";
import {
  jsonError,
  noStoreJson,
  parseSmallJson,
} from "@/lib/payments/route-utils";
import { getPaymentStore } from "@/lib/payments/store";
import { asAdminActor } from "@/lib/admin/activity";
import { adminIdentityFromRequest } from "@/lib/payments/admin-auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return jsonError("Nguồn yêu cầu không hợp lệ.", 403);
  if (!adminSessionFromRequest(request))
    return jsonError("Cần đăng nhập quản trị.", 401);
  const actor = adminIdentityFromRequest(request)!;
  let token: string;
  try {
    token = (
      await parseSmallJson(
        request,
        z.object({ token: z.string().min(10).max(3000) }).strict(),
        4_000,
      )
    ).token;
  } catch {
    return jsonError("Xác nhận chưa hợp lệ.", 400);
  }
  const session =
    request.headers
      .get("cookie")
      ?.split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${ADMIN_COOKIE}=`))
      ?.slice(ADMIN_COOKIE.length + 1) ?? "";
  const action = verifyAssistantAction(token, session);
  if (!action)
    return jsonError(
      "Thao tác đã hết hạn hoặc không hợp lệ. Hãy hỏi lại trợ lý.",
      409,
    );
  const store = getPaymentStore();
  try {
    if (action.kind === "inventory_add" || action.kind === "inventory_set") {
      const inventory = asAdminActor(actor, () => store.applyAssistantInventoryAction({
        id: action.id,
        planId: action.planId,
        mode: action.kind === "inventory_set" ? "set" : "adjust",
        amount: action.amount,
        expectedQuantity: action.before,
      }));
      return noStoreJson({
        message: `Đã cập nhật ${action.planName}: ${action.before} → ${inventory.quantity} suất.`,
        inventory,
      });
    }
    if (action.kind === "catalog_status") {
      const catalog = getCatalogStore();
      const current = catalog.getProduct(action.productId);
      if (!current || current.status !== action.beforeStatus || current.updatedAt !== action.updatedAt || `${current.provider} ${current.name}` !== action.productName)
        return jsonError("Sản phẩm đã thay đổi. Hãy hỏi lại trợ lý.", 409);
      const product = asAdminActor(actor, () => catalog.updateProduct(action.productId, { status: action.afterStatus }));
      const label = { published: "xuất bản", archived: "lưu trữ", draft: "đưa về nháp" }[product.status];
      return noStoreJson({ message: `Đã ${label} ${product.provider} ${product.name}.`, productId: product.id, status: product.status });
    }
    if (action.kind === "cancel_approve" || action.kind === "cancel_reject") {
      const current = store.listSaleRequests().find((item) => item.id === action.requestId);
      if (!current || current.status !== "cancel_requested" || `${current.provider} ${current.productName}` !== action.productName)
        return jsonError("Yêu cầu hủy đã thay đổi. Hãy hỏi lại trợ lý.", 409);
      const decision = action.kind === "cancel_approve" ? "approve" : "reject";
      const saleRequest = asAdminActor(actor, () => store.resolveSaleRequestCancel(action.requestId, decision, "Admin xác nhận qua trợ lý quản trị."));
      scheduleOrderEmail(() => notifySaleRequestStatusChanged(saleRequest));
      return noStoreJson({ message: `${decision === "approve" ? "Đã duyệt" : "Đã từ chối"} yêu cầu hủy ${action.requestId}.`, requestId: action.requestId, status: saleRequest.status });
    }
    if (action.kind !== "create_invoice") return jsonError("Loại thao tác không hợp lệ.", 400);
    const current = store
      .listSaleRequests()
      .find((item) => item.id === action.requestId);
    if (
      !current ||
      current.status !== "new" ||
      current.baseAmountVnd !== action.amountVnd ||
      `${current.provider} ${current.productName}` !== action.productName ||
      current.priceVerifiedAt !== action.priceVerifiedAt
    )
      return jsonError(
        "Yêu cầu mua hoặc giá đã thay đổi. Hãy hỏi lại trợ lý.",
        409,
      );
    const invoice = asAdminActor(actor, () => store.createInvoiceForSaleRequest(action.requestId, {
      createdBy: "admin",
    }));
    scheduleOrderEmail(() => notifyInvoiceCreated(invoice));
    return noStoreJson({
      message: `Đã tạo hóa đơn ${invoice.id} từ ${action.requestId}.`,
      invoiceId: invoice.id,
      amountVnd: invoice.amountVnd,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Không thể thực hiện thao tác.";
    return jsonError(message, 409);
  }
}

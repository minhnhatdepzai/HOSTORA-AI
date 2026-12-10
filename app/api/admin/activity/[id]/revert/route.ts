import { z } from "zod";
import { getCatalogStore } from "@/lib/admin/catalog-store";
import { getAdminStaffStore } from "@/lib/admin/staff-store";
import { adminIdentityFromRequest, sameOrigin } from "@/lib/payments/admin-auth";
import { getPaymentStore } from "@/lib/payments/store";
import { getCustomerStore } from "@/lib/customer/store";
import { notifyInvoiceStatusChanged, notifySaleRequestStatusChanged, scheduleOrderEmail } from "@/lib/payments/email";
import { jsonError, noStoreJson, parseSmallJson } from "@/lib/payments/route-utils";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  if (!sameOrigin(request)) return jsonError("Nguồn yêu cầu không hợp lệ.", 403);
  const actor = adminIdentityFromRequest(request);
  if (!actor) return jsonError("Cần đăng nhập quản trị.", 401);
  try {
    const { id } = await context.params;
    if (!/^[a-f0-9-]{36}$/.test(id)) return jsonError("Mã thao tác không hợp lệ.", 400);
    const input = await parseSmallJson(request, z.object({ source: z.enum(["catalog", "payments"]) }).strict(), 500);
    if (input.source === "catalog") {
      const product = getCatalogStore().revertAdminOperation(id, actor);
      return noStoreJson({ message: "Đã hoàn tác thay đổi danh mục.", product });
    }
    const store = getPaymentStore();
    const kind = store.getAdminOperationKind(id);
    if (kind === "inventory_update") {
      const inventory = store.revertInventoryOperation(id, actor);
      return noStoreJson({ message: "Đã hoàn tác thay đổi tồn kho.", inventory });
    }
    if (kind === "invoice_create") {
      const invoice = store.revertInvoiceCreation(id, actor);
      scheduleOrderEmail(() => notifyInvoiceStatusChanged(invoice));
      return noStoreJson({ message: "Đã hủy hóa đơn chưa thanh toán và khôi phục yêu cầu mua nếu còn phù hợp. Email đính chính đã được lên lịch.", invoiceId: invoice.id });
    }
    if (kind === "sale_cancel_decision") {
      const saleRequest = store.revertSaleCancelDecision(id, actor);
      scheduleOrderEmail(() => notifySaleRequestStatusChanged(saleRequest));
      return noStoreJson({ message: "Đã đưa yêu cầu hủy về trạng thái chờ xử lý và lên lịch email đính chính.", requestId: saleRequest.id });
    }
    if (kind === "invoice_cancel_decision") {
      const invoice = store.revertInvoiceCancelDecision(id, actor);
      scheduleOrderEmail(() => notifyInvoiceStatusChanged(invoice));
      return noStoreJson({ message: "Đã hoàn tác quyết định hủy hóa đơn và lên lịch email đính chính.", invoiceId: invoice.id });
    }
    if (kind === "support_status") {
      const supportCase = getCustomerStore().revertSupportStatus(id, actor);
      return noStoreJson({ message: "Đã hoàn tác trạng thái yêu cầu hỗ trợ.", supportCase });
    }
    if (kind === "staff_create" || kind === "staff_status") {
      const staff = getAdminStaffStore().revertAdminOperation(id, actor);
      return noStoreJson({ message: "Đã hoàn tác thay đổi tài khoản nhân viên.", staff });
    }
    return jsonError("Thao tác này không thể hoàn tác tự động.", 409);
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Không hoàn tác được thao tác.", 409);
  }
}

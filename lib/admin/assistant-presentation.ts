import type { AssistantAction } from "@/lib/admin/assistant";
import { formatVnd } from "@/lib/utils";

export function actionDescription(action: AssistantAction) {
  if (action.kind === "create_invoice")
    return `Yêu cầu ${action.requestId} · ${action.productName} · giá gốc ${formatVnd(action.amountVnd)}${action.priceVerifiedAt ? ` · xác minh ${action.priceVerifiedAt}` : ""}. Ưu đãi hợp lệ có thể làm thay đổi số tiền cuối cùng.`;
  if (action.kind === "catalog_status") {
    const status = {
      published: "Xuất bản",
      archived: "Lưu trữ",
      draft: "Đưa về nháp",
    }[action.afterStatus];
    return `${status} sản phẩm ${action.productId} · ${action.productName}.`;
  }
  if (action.kind === "cancel_approve" || action.kind === "cancel_reject")
    return `${action.kind === "cancel_approve" ? "Duyệt" : "Từ chối"} yêu cầu hủy ${action.requestId} · ${action.productName}. Hệ thống sẽ lên lịch email báo trạng thái cho khách.`;
  if ("planName" in action)
    return `${action.planName} · ${action.before} → ${action.after} suất${action.kind === "inventory_add" ? ` (thêm ${action.amount})` : " (đặt số lượng)"}.`;
  return "Thao tác không hợp lệ.";
}

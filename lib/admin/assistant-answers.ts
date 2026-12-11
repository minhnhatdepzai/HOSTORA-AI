import type { AssistantFacts } from "@/lib/admin/assistant";
import { safeAssistantMessage } from "@/lib/admin/assistant";
import { getPaymentStore } from "@/lib/payments/store";

const categoryLabels: Record<
  AssistantFacts["products"][number]["category"],
  string
> = {
  hosting: "Hosting",
  wordpress: "WordPress",
  vps: "VPS",
  cloud: "Cloud",
  domain: "Tên miền",
  email: "Email",
  ssl: "SSL",
  automation: "Tự động hóa",
  workspace: "Bộ công cụ làm việc",
  backup: "Sao lưu",
  monitoring: "Giám sát",
  security: "Bảo mật",
};

function normalizeQuestion(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/giu, "d")
    .toLocaleLowerCase("vi");
}

function money(value: number) {
  return `${value.toLocaleString("vi-VN")} ₫`;
}

function productPrice(product: AssistantFacts["products"][number]) {
  if (product.priceFromVnd === null) return "giá chưa có dữ liệu";
  const unit = {
    month: "/tháng",
    year: "/năm",
    usage: " theo mức dùng",
    contact: "",
  }[product.billingUnit];
  return `từ ${money(product.priceFromVnd)}${unit}`;
}

function catalogSection(facts: AssistantFacts) {
  const published = facts.products.filter(
    (product) => product.status === "published",
  );
  const hidden = facts.products.length - published.length;
  if (!published.length)
    return `Danh mục hiện không có sản phẩm nào đang hiển thị cho khách.${hidden ? ` Có ${hidden} sản phẩm ở trạng thái nháp hoặc lưu trữ.` : ""}`;
  const groups = new Map<string, typeof published>();
  for (const product of published) {
    const category = categoryLabels[product.category];
    groups.set(category, [...(groups.get(category) ?? []), product]);
  }
  const lines = [
    `Danh mục đang hiển thị cho khách: ${published.length} sản phẩm thuộc ${groups.size} nhóm.${hidden ? ` Ngoài ra có ${hidden} sản phẩm nháp/lưu trữ.` : ""}`,
  ];
  for (const [category, products] of groups) {
    lines.push(`${category} (${products.length}):`);
    for (const product of products)
      lines.push(
        `- ${safeAssistantMessage(product.provider)} ${safeAssistantMessage(product.name)} (${product.id}) · ${productPrice(product)} · kiểm ${product.verifiedAt}.`,
      );
  }
  lines.push(
    "Giá là mức tham khảo tại ngày kiểm tra ghi trên từng sản phẩm; cần đối chiếu lại trước khi báo khách.",
  );
  return lines.join("\n");
}

function stockSection(facts: AssistantFacts, showAll: boolean) {
  const stocked = facts.plans.filter((plan) => plan.quantity !== null);
  const unknown = facts.plans.length - stocked.length;
  const soldOut = facts.lowStock.filter((plan) => plan.quantity === 0);
  const low = facts.lowStock.filter((plan) => plan.quantity > 0);
  const lines = [
    `Tồn kho gói hosting (${stocked.length} mã có số liệu${unknown ? `, ${unknown} mã chưa có dữ liệu` : ""}; đây là các gói tồn kho riêng, không phải số sản phẩm trong danh mục):`,
    soldOut.length
      ? `Hết suất (${soldOut.length}): ${soldOut.map((item) => `${safeAssistantMessage(item.planName)} (${item.planId})`).join("; ")}.`
      : "Hết suất: không có gói nào.",
    low.length
      ? `Sắp hết (${low.length}): ${low.map((item) => `${safeAssistantMessage(item.planName)} (${item.planId}) còn ${item.quantity} suất, ngưỡng ${item.threshold}`).join("; ")}.`
      : "Sắp hết: không có gói nào.",
  ];
  if (showAll) {
    lines.push("Số suất từng gói:");
    for (const plan of facts.plans)
      lines.push(
        `- ${plan.provider} ${plan.name} (${plan.id}): ${plan.quantity === null ? "chưa có dữ liệu kho" : `${plan.quantity} suất`}.`,
      );
  }
  return lines.join("\n");
}

function requestSection(facts: AssistantFacts) {
  const count = facts.requests.new;
  if (!count)
    return "Yêu cầu mua trạng thái mới: không có yêu cầu nào đang chờ xử lý trong hệ thống.";
  const lines = [
    `Yêu cầu mua còn trạng thái “mới”: ${count}. ${facts.pendingRequests.length < count ? `Dưới đây là ${facts.pendingRequests.length} yêu cầu mới nhất:` : "Danh sách:"}`,
  ];
  const date = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  for (const item of facts.pendingRequests)
    lines.push(
      `- ${item.id}: ${safeAssistantMessage(item.productName)} (${item.productId}), gửi ${date.format(new Date(item.createdAt))}.`,
    );
  lines.push(
    "Các yêu cầu này chưa được lập hóa đơn hoặc đóng trong hệ thống. Trạng thái không cho biết nhân viên đã liên hệ khách qua điện thoại/email bên ngoài hay chưa. Xem mục Đơn hàng & hoàn tiền để xử lý.",
  );
  return lines.join("\n");
}

function cancellationSection(facts: AssistantFacts) {
  if (!facts.requests.cancelRequested)
    return "Yêu cầu hủy mua chờ duyệt: không có.";
  return `Yêu cầu hủy mua chờ duyệt: ${facts.requests.cancelRequested}.${facts.cancellationRequests.length ? ` Mã: ${facts.cancellationRequests.map((item) => `${item.id} (${safeAssistantMessage(item.productName)})`).join("; ")}.` : ""}`;
}

function missingCategorySection(facts: AssistantFacts) {
  const published = facts.products.filter(
    (product) => product.status === "published",
  );
  const missing = facts.missingCategories.map(
    (category) =>
      categoryLabels[category as keyof typeof categoryLabels] ?? category,
  );
  if (!missing.length)
    return `Danh mục hiện có ${published.length} sản phẩm đang hiển thị và đã phủ đủ ${Object.keys(categoryLabels).length} nhóm theo danh sách nhóm của shop. Chưa có bằng chứng từ dữ liệu này để kết luận cần thêm sản phẩm cụ thể.`;
  return `Nhóm danh mục chưa có sản phẩm đang hiển thị (${missing.length}): ${missing.join(", ")}. Đây là khoảng trống danh mục, chưa phải bằng chứng khách có nhu cầu; đối chiếu yêu cầu mua và nguồn giá trước khi thêm sản phẩm.`;
}

function dataQualitySection(facts: AssistantFacts) {
  const noPrice = facts.products.filter(
    (item) => item.status === "published" && item.priceFromVnd === null,
  ).length;
  return `Dữ liệu cần bổ sung: ${noPrice} sản phẩm đang hiển thị chưa có giá từ; ${facts.missingRenewalCount} gói hosting chưa có giá gia hạn đã xác minh.`;
}

function revenueSection(facts: AssistantFacts) {
  const delta = facts.revenue30DaysVnd - facts.previous30DaysVnd;
  const comparison =
    delta === 0
      ? "bằng kỳ trước"
      : `${delta > 0 ? "tăng" : "giảm"} ${money(Math.abs(delta))} so với 30 ngày trước`;
  return [
    `Doanh thu đã ghi nhận trong 30 ngày gần nhất: ${money(facts.revenue30DaysVnd)} từ ${facts.paidOrders30Days} đơn đã thanh toán.`,
    `30 ngày liền trước: ${money(facts.previous30DaysVnd)}; ${comparison}.`,
    `Lũy kế đã ghi nhận: ${money(facts.revenueVnd)}. Hiện có ${facts.orders.awaitingPayment} hóa đơn chờ thanh toán và ${facts.requests.new} yêu cầu mua còn trạng thái mới; các khoản chờ chưa tính vào doanh thu đã ghi nhận.`,
    "Các số liệu này chưa xác định được nguyên nhân doanh thu tăng/giảm. Cần đối chiếu từng đơn đã thanh toán và bước xử lý yêu cầu mua trước khi quyết định tăng kho hoặc mở thêm sản phẩm.",
  ].join("\n");
}

function productSalesSection(question: string, facts: AssistantFacts) {
  const ids = new Set(question.match(/[a-z0-9]+(?:-[a-z0-9]+)*/gu) ?? []);
  const exact = facts.products.find((product) => ids.has(product.id))
    ?? facts.plans.find((plan) => ids.has(plan.id));
  if (exact) {
    const sales = getPaymentStore().getProductSalesAnalytics(exact.id);
    return `${safeAssistantMessage(exact.provider)} ${safeAssistantMessage(exact.name)} (${exact.id}): ${sales.paidOrders} đơn đã ghi nhận, doanh thu lũy kế ${money(sales.revenueVnd)}. Trong 30 ngày gần nhất theo ngày tạo hóa đơn: ${sales.paidOrders30Days} đơn, ${money(sales.revenue30DaysVnd)}. Yêu cầu mua mới và hóa đơn chưa thanh toán không tính vào đây; hóa đơn đã hoàn tiền cũng không tính.`;
  }
  if (!facts.productSalesAllTime.length)
    return "Chưa có dữ liệu đơn đã ghi nhận thanh toán theo sản phẩm trong hệ thống. Điều này không chứng minh khách không quan tâm; hãy xem thêm yêu cầu mua mới.";
  return [
    `Nhóm sản phẩm có đơn đã ghi nhận (hiển thị tối đa ${facts.productSalesAllTime.length} nhóm theo số đơn lũy kế):`,
    ...facts.productSalesAllTime.map((item) =>
      `- ${safeAssistantMessage(item.provider)} ${safeAssistantMessage(item.title)}${item.planId ? ` (${item.planId})` : " (chưa có mã sản phẩm)"}: ${item.paidOrders} đơn, ${money(item.revenueVnd)}.`),
    "Đây là số liệu lũy kế từ các đơn đã ghi nhận, không phải doanh số 30 ngày và không nhất thiết là toàn bộ danh mục. Yêu cầu mua mới, hóa đơn chưa trả và đơn đã hoàn tiền không tính vào đây.",
  ].join("\n");
}

function prioritySection(facts: AssistantFacts) {
  const items: string[] = [];
  if (facts.requests.new)
    items.push(`Kiểm tra ${facts.requests.new} yêu cầu mua còn mới và xử lý theo thời điểm gửi; xác minh lịch sử liên hệ trước khi nhắn khách.`);
  if (facts.requests.cancelRequested)
    items.push(`Xem ${facts.requests.cancelRequested} yêu cầu hủy mua chờ duyệt, đối chiếu trạng thái đơn trước khi quyết định.`);
  const soldOut = facts.lowStock.filter((item) => item.quantity === 0);
  const low = facts.lowStock.filter((item) => item.quantity > 0);
  if (soldOut.length || low.length)
    items.push(`Xác minh khả năng cung ứng cho ${soldOut.length} gói hết suất và ${low.length} gói sắp hết trước khi nhận thêm đơn.`);
  if (facts.orders.awaitingPayment)
    items.push(`Đối chiếu ${facts.orders.awaitingPayment} hóa đơn chờ thanh toán; chưa cộng các khoản này vào doanh thu.`);
  const missingPrices = facts.products.filter(
    (product) => product.status === "published" && product.priceFromVnd === null,
  ).length;
  if (missingPrices || facts.missingRenewalCount)
    items.push(`Kiểm nguồn giá cho ${missingPrices} sản phẩm chưa có giá từ và ${facts.missingRenewalCount} gói chưa có giá gia hạn xác minh.`);
  if (!items.length)
    return "Ưu tiên hiện tại: chưa thấy yêu cầu mua/hủy mới, gói thiếu suất, hóa đơn chờ hay khoảng trống giá trong dữ liệu đang có. Tiếp tục theo dõi và đối chiếu nguồn giá định kỳ.";
  return `Ưu tiên theo dữ liệu hiện có:\n${items.map((item, index) => `${index + 1}. ${item}`).join("\n")}`;
}

export function directShopAnswer(
  question: string,
  facts: AssistantFacts,
): string | null {
  const normalized = normalizeQuestion(question);
  const salesQuestion =
    /ban chay|ban duoc|da ban|doanh thu|so don|ban nhieu|ban bao nhieu/iu.test(
      normalized,
    );
  const productSalesQuestion =
    /ban chay|ban duoc|da ban|ban nhieu|ban bao nhieu|doanh so|so luong ban|(?:san pham|goi|ma goi).*(?:bao nhieu don|so don|doanh thu)|(?:so don|doanh thu).*(?:san pham|goi)/iu.test(normalized);
  const missingProductQuestion =
    /(?:can|nen|muon|thieu|bo sung|them moi).*san pham|san pham.*(?:thieu|can them|nen them)/iu.test(
      normalized,
    );
  const explicitCurrentCatalog =
    /\b(?:co|dang ban|hien co|liet ke|danh sach)\b.*\bsan pham\b/iu.test(
      normalized,
    );
  const catalogQuestion =
    /san pham|dich vu|danh muc|mat hang|cac goi/iu.test(normalized) &&
    /\b(?:co|nhung|gi|nao|hien co|dang ban|dang hien thi|danh sach|liet ke|tat ca|gom nhung)\b/iu.test(
      normalized,
    ) &&
    (!salesQuestion || explicitCurrentCatalog) &&
    (!missingProductQuestion || explicitCurrentCatalog);
  const revenueQuestion =
    /doanh thu|so don|bao nhieu don/iu.test(normalized) &&
    /30 ngay|thang nay|gan day|shop|cua hang|tong|tang|giam|vi sao|tai sao|khach.*hoi mua/iu.test(normalized) &&
    !/\b(?:ma goi|ma san pham|hsr-[a-f0-9]+)\b/iu.test(normalized);
  const stockQuestion =
    /ton kho|het hang|het suat|sap het|con bao nhieu suat|goi nao het/iu.test(
      normalized,
    );
  const pendingQuestion =
    /yeu cau mua|khach.*(dang mua|cho xu ly|chua xu ly)|don.*(cho xu ly|chua xu ly|cho len don)|chua ai.*(tuong tac|xu ly)|admin.*chua.*(tuong tac|xu ly)/iu.test(
      normalized,
    );
  const overviewQuestion =
    /tinh hinh.*(shop|cua hang)|shop nhu the nao|phan tich.*(shop|cua hang|van de)|(?:shop|cua hang|hom nay).*(?:can xu ly|co van de|can chu y|can cai thien|can uu tien)|^(?:can|nen|toi nen).*(?:cai thien|uu tien|xu ly|tang gi)|uu tien.*(?:viec|van de|hom nay)/iu.test(
      normalized,
    );
  if (
    !catalogQuestion &&
    !stockQuestion &&
    !pendingQuestion &&
    !overviewQuestion &&
    !missingProductQuestion &&
    !revenueQuestion &&
    !productSalesQuestion
  )
    return null;

  const parts: string[] = [];
  if (catalogQuestion) parts.push(catalogSection(facts));
  if (missingProductQuestion) parts.push(missingCategorySection(facts));
  if (revenueQuestion) parts.push(revenueSection(facts));
  if (productSalesQuestion) parts.push(productSalesSection(normalized, facts));
  if (overviewQuestion && !catalogQuestion)
    parts.push(
      `Tình hình shop tại ${new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" }).format(new Date(facts.measuredAt))}: ${facts.products.filter((item) => item.status === "published").length} sản phẩm đang hiển thị, ${facts.requests.new} yêu cầu mua mới, ${facts.requests.cancelRequested} yêu cầu hủy chờ duyệt, ${facts.orders.awaitingPayment} hóa đơn chờ thanh toán.`,
    );
  if (overviewQuestion) parts.push(prioritySection(facts));
  if (catalogQuestion || stockQuestion || overviewQuestion)
    parts.push(stockSection(facts, stockQuestion && !catalogQuestion));
  if (catalogQuestion || pendingQuestion || overviewQuestion || (revenueQuestion && /khach|yeu cau|cho xu ly/iu.test(normalized)))
    parts.push(requestSection(facts));
  if (overviewQuestion || pendingQuestion)
    parts.push(cancellationSection(facts));
  if (overviewQuestion) parts.push(dataQualitySection(facts));
  return parts.join("\n\n");
}

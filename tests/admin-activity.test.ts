import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asAdminActor } from "@/lib/admin/activity";
import { CatalogStore } from "@/lib/admin/catalog-store";
import { AdminStaffStore } from "@/lib/admin/staff-store";
import { PaymentStore } from "@/lib/payments/store";
import { CustomerStore } from "@/lib/customer/store";
import { adminIdentityFromRequest, issueAdminStaffSession, verifyAdminSession } from "@/lib/payments/admin-auth";
import type { AdminIdentity } from "@/lib/payments/admin-auth";

const owner: AdminIdentity = { id: "owner", username: "owner", displayName: "Chủ cửa hàng", role: "owner" };
const operator: AdminIdentity = { id: "employee-test", username: "nhanvien", displayName: "Nhân viên thử", role: "operator" };
const folder = mkdtempSync(path.join(tmpdir(), "hostora-activity-"));
const paymentFile = path.join(folder, "payments.sqlite");
const catalogFile = path.join(folder, "catalog.sqlite");
let payments: PaymentStore;
let catalog: CatalogStore;
let staffStore: AdminStaffStore;
let customers: CustomerStore;

beforeAll(() => {
  process.env.HOSTORA_PAYMENTS_DB_PATH = paymentFile;
  process.env.HOSTORA_ADMIN_SESSION_SECRET = "test-admin-activity-session-secret-long-enough";
  payments = new PaymentStore(paymentFile);
  catalog = new CatalogStore(catalogFile, []);
  staffStore = new AdminStaffStore(paymentFile);
  customers = new CustomerStore(paymentFile);
});

afterAll(() => {
  payments.close(); catalog.close(); staffStore.close(); customers.close();
  rmSync(folder, { recursive: true, force: true });
});

describe("nhật ký và hoàn tác quản trị", () => {
  it("ghi người thao tác và hoàn tác kho một lần, chặn trạng thái đã đổi", () => {
    const before = payments.getPlanInventory("hostinger-single")!;
    asAdminActor(operator, () => payments.setPlanInventory("hostinger-single", before.quantity + 2));
    const entry = payments.listAdminOperations()[0];
    expect(entry).toMatchObject({ kind: "inventory_update", actorId: operator.id, reversible: true });
    expect(() => payments.revertInventoryOperation(entry.id, { ...operator, id: "someone-else" })).toThrow(/chỉ có thể/);
    expect(payments.revertInventoryOperation(entry.id, owner).quantity).toBe(before.quantity);
    expect(() => payments.revertInventoryOperation(entry.id, owner)).toThrow(/không thể hoàn tác/);

    asAdminActor(operator, () => payments.setPlanInventory("hostinger-single", before.quantity + 3));
    const stale = payments.listAdminOperations()[0];
    asAdminActor(owner, () => payments.setPlanInventory("hostinger-single", before.quantity + 4));
    expect(() => payments.revertInventoryOperation(stale.id, owner)).toThrow(/đã thay đổi/);
  });

  it("hoàn tác sửa danh mục và từ chối hoàn tác nếu có sửa tiếp", () => {
    const created = asAdminActor(owner, () => catalog.createProduct({
      id: "hostora-activity-test", provider: "HOSTORA", name: "Dịch vụ thử nhật ký",
      category: "monitoring", priceFromVnd: null, billingUnit: "contact",
      summary: "Dịch vụ giả lập để kiểm tra nhật ký hoàn tác.", bestFor: ["cửa hàng thử nghiệm"],
      sourceUrl: "https://hostora.example/activity", verifiedAt: "2026-12-10", status: "draft",
    }));
    expect(catalog.listAdminOperations()[0].kind).toBe("catalog_create");
    asAdminActor(operator, () => catalog.updateProduct(created.id, { status: "published" }));
    const update = catalog.listAdminOperations()[0];
    expect(() => catalog.revertAdminOperation(update.id, { ...operator, id: "other" })).toThrow(/chỉ có thể/);
    expect(catalog.revertAdminOperation(update.id, owner).status).toBe("draft");
    asAdminActor(operator, () => catalog.updateProduct(created.id, { status: "published" }));
    const stale = catalog.listAdminOperations()[0];
    asAdminActor(owner, () => catalog.updateProduct(created.id, { summary: "Nội dung mới để ngăn hoàn tác sai trạng thái." }));
    expect(() => catalog.revertAdminOperation(stale.id, owner)).toThrow(/đã thay đổi/);
  });

  it("hoàn tác hóa đơn chưa trả và từ chối sau khi khách mở cổng thanh toán", () => {
    const first = asAdminActor(operator, () => payments.createInvoice({ title: "Đơn thử hoàn tác", amountVnd: 50000 }));
    const entry = payments.listAdminOperations().find((item) => item.targetId === first.id)!;
    expect(entry.kind).toBe("invoice_create");
    expect(payments.revertInvoiceCreation(entry.id, owner).status).toBe("cancelled");
    const second = asAdminActor(operator, () => payments.createInvoice({ title: "Đơn thử cổng thanh toán", amountVnd: 50000 }));
    const other = payments.listAdminOperations().find((item) => item.targetId === second.id)!;
    payments.beginPayment(second.id, "demo");
    expect(() => payments.revertInvoiceCreation(other.id, owner)).toThrow(/thanh toán/);
  });

  it("tài khoản nhân viên có phiên riêng và bị vô hiệu hóa khi tắt", () => {
    const { staff, temporaryPassword } = asAdminActor(owner, () => staffStore.create("operator.activity", "Nhân viên nhật ký"));
    expect(temporaryPassword).toHaveLength(32);
    expect(staffStore.authenticate(staff.username, temporaryPassword)?.id).toBe(staff.id);
    const config = { password: "owner-password-long-enough", secret: process.env.HOSTORA_ADMIN_SESSION_SECRET! };
    const token = issueAdminStaffSession(staff, config)!;
    expect(verifyAdminSession(token, config)).toBe(true);
    const request = new Request("http://127.0.0.1:3000/admin", { headers: { cookie: `hostora_admin_session=${token}` } });
    expect(adminIdentityFromRequest(request)?.username).toBe(staff.username);
    asAdminActor(owner, () => staffStore.setActive(staff.id, false));
    expect(verifyAdminSession(token, config)).toBe(false);
    const statusEntry = payments.listAdminOperations().find((item) => item.kind === "staff_status")!;
    expect(staffStore.revertAdminOperation(statusEntry.id, owner).active).toBe(true);
    expect(verifyAdminSession(token, config)).toBe(false);
  });

  it("hoàn tác trạng thái hỗ trợ và quyết định hủy yêu cầu mua", () => {
    const account = customers.createCustomer({ name: "Khách thử", email: "support-synthetic@hostora.invalid", passwordHash: "synthetic-hash" });
    const support = customers.createSupportCase(account.id, {
      subject: "Cần hỗ trợ thử nghiệm", category: "website", message: "Vui lòng kiểm tra dịch vụ thử.",
    });
    asAdminActor(operator, () => customers.updateSupportCaseStatus(support.id, "in_progress"));
    const supportEntry = payments.listAdminOperations().find((item) => item.targetId === support.id)!;
    expect(customers.revertSupportStatus(supportEntry.id, owner)?.status).toBe("new");

    const sale = payments.createSaleRequest({
      productId: "hostinger-premium", provider: "Hostinger", productName: "Premium",
      contact: "buyer-synthetic@hostora.invalid",
      profile: {
        customerName: "Khách thử nghiệm", phone: "", companyName: "Cửa hàng mẫu", businessType: "Bán lẻ",
        currentWebsite: "", mainOffer: "Hàng mẫu", serviceArea: "Toàn quốc", seoGoals: "",
        websiteStatus: "idea", websiteGoal: "Mở cửa hàng", targetCustomers: "Người mua trực tuyến",
        estimatedTraffic: "under_1k", budgetRange: "under_500k",
      },
      consultationPreference: "ai", consultationChannel: "email",
      pricing: { baseAmountVnd: 1_867_200, monthlyVnd: 38_900, billingMonths: 48, verifiedAt: "2026-10-23" },
    });
    payments.cancelSaleRequest(sale.id, sale.accessCode, "Khách thử yêu cầu hủy đơn.");
    asAdminActor(operator, () => payments.resolveSaleRequestCancel(sale.id, "approve", "Đồng ý hủy theo yêu cầu."));
    const cancelEntry = payments.listAdminOperations().find((item) => item.targetId === sale.id)!;
    expect(payments.revertSaleCancelDecision(cancelEntry.id, owner).status).toBe("cancel_requested");
  });
});

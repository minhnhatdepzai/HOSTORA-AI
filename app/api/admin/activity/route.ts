import { getCatalogStore } from "@/lib/admin/catalog-store";
import { adminIdentityFromRequest } from "@/lib/payments/admin-auth";
import { getPaymentStore } from "@/lib/payments/store";
import { jsonError, noStoreJson } from "@/lib/payments/route-utils";

export const runtime = "nodejs";

export function GET(request: Request) {
  const actor = adminIdentityFromRequest(request);
  if (!actor) return jsonError("Cần đăng nhập quản trị.", 401);
  const operations = [
    ...getCatalogStore().listAdminOperations(100),
    ...getPaymentStore().listAdminOperations(100),
  ].sort((left, right) => right.createdAt.localeCompare(left.createdAt)).slice(0, 100);
  return noStoreJson({ actor, operations });
}

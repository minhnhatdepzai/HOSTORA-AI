import { z } from "zod";
import { asAdminActor } from "@/lib/admin/activity";
import { getAdminStaffStore } from "@/lib/admin/staff-store";
import { adminIdentityFromRequest, sameOrigin } from "@/lib/payments/admin-auth";
import { jsonError, noStoreJson, parseSmallJson } from "@/lib/payments/route-utils";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  if (!sameOrigin(request)) return jsonError("Nguồn yêu cầu không hợp lệ.", 403);
  const actor = adminIdentityFromRequest(request);
  if (!actor) return jsonError("Cần đăng nhập quản trị.", 401);
  if (actor.role !== "owner") return jsonError("Chỉ chủ cửa hàng quản lý được tài khoản nhân viên.", 403);
  try {
    const { id } = await context.params;
    const input = await parseSmallJson(request, z.discriminatedUnion("action", [
      z.object({ action: z.literal("set_active"), active: z.boolean() }).strict(),
      z.object({ action: z.literal("reset_password") }).strict(),
    ]), 2_000);
    const result = asAdminActor(actor, () => input.action === "set_active"
      ? { staff: getAdminStaffStore().setActive(id, input.active) }
      : getAdminStaffStore().resetPassword(id));
    return noStoreJson(result);
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Không cập nhật được tài khoản.", 400);
  }
}

import { z } from "zod";
import { asAdminActor } from "@/lib/admin/activity";
import { getAdminStaffStore } from "@/lib/admin/staff-store";
import { adminIdentityFromRequest, sameOrigin } from "@/lib/payments/admin-auth";
import { jsonError, noStoreJson, parseSmallJson } from "@/lib/payments/route-utils";

export const runtime = "nodejs";

export function GET(request: Request) {
  const actor = adminIdentityFromRequest(request);
  if (!actor) return jsonError("Cần đăng nhập quản trị.", 401);
  if (actor.role !== "owner") return jsonError("Chỉ chủ cửa hàng xem được tài khoản nhân viên.", 403);
  return noStoreJson({ staff: getAdminStaffStore().list() });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return jsonError("Nguồn yêu cầu không hợp lệ.", 403);
  const actor = adminIdentityFromRequest(request);
  if (!actor) return jsonError("Cần đăng nhập quản trị.", 401);
  if (actor.role !== "owner") return jsonError("Chỉ chủ cửa hàng tạo được tài khoản nhân viên.", 403);
  try {
    const input = await parseSmallJson(request, z.object({
      username: z.string().trim().min(3).max(32),
      displayName: z.string().trim().min(2).max(80),
    }).strict(), 2_000);
    return noStoreJson(asAdminActor(actor, () => getAdminStaffStore().create(input.username, input.displayName)), 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Không tạo được tài khoản.";
    return jsonError(message.includes("UNIQUE") ? "Tên đăng nhập đã tồn tại." : message, message.includes("UNIQUE") ? 409 : 400);
  }
}

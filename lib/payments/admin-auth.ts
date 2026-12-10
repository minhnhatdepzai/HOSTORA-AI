import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getAdminStaffStore, type AdminStaff } from "@/lib/admin/staff-store";

export const ADMIN_COOKIE = "hostora_admin_session";
const SESSION_MS = 8 * 60 * 60 * 1000;

export function adminSessionCookie(token: string, secure: boolean) {
  return `${ADMIN_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${secure ? "; Secure" : ""}`;
}

export function clearedAdminSessionCookie(secure: boolean) {
  return `${ADMIN_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure ? "; Secure" : ""}`;
}

export function safeAdminNextPath(value: string | null | undefined) {
  if (!value || !value.startsWith("/admin") || value.startsWith("//")) return "/admin";
  return value;
}

export type AdminConfig = { password: string; secret: string };
export type AdminIdentity = { id: string; username: string; displayName: string; role: "owner" | "operator" };

export function adminConfigFromEnv(): AdminConfig {
  const smtpDerivedSecret = process.env.HOSTORA_SMTP_PASSWORD
    ? createHash("sha256").update(`hostora-admin-session:${process.env.HOSTORA_SMTP_PASSWORD}`).digest("hex")
    : "";
  return {
    password: process.env.HOSTORA_ADMIN_PASSWORD ?? "",
    secret: process.env.HOSTORA_ADMIN_SESSION_SECRET ?? smtpDerivedSecret,
  };
}

function validConfig(config: AdminConfig) {
  return config.password.length >= 16 && config.secret.length >= 32;
}

function validSessionSecret(config: AdminConfig) {
  return config.secret.length >= 32;
}

function signature(value: string, secret: string) {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

function equal(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function issueAdminSession(inputPassword: string, config: AdminConfig, now = Date.now()): string | null {
  if (!validConfig(config) || !equal(inputPassword, config.password)) return null;
  const payload = Buffer.from(JSON.stringify({ exp: now + SESSION_MS, nonce: randomBytes(16).toString("hex") })).toString("base64url");
  return `${payload}.${signature(payload, config.secret)}`;
}

export function issueAdminEmailSession(config: AdminConfig, now = Date.now()): string | null {
  if (!validSessionSecret(config)) return null;
  const payload = Buffer.from(JSON.stringify({ exp: now + SESSION_MS, nonce: randomBytes(16).toString("hex"), method: "email" })).toString("base64url");
  return `${payload}.${signature(payload, config.secret)}`;
}

export function issueAdminStaffSession(staff: AdminStaff, config: AdminConfig, now = Date.now()): string | null {
  if (!validSessionSecret(config) || !staff.active) return null;
  const payload = Buffer.from(JSON.stringify({
    exp: now + SESSION_MS, nonce: randomBytes(16).toString("hex"),
    staffId: staff.id, version: staff.sessionVersion,
  })).toString("base64url");
  return `${payload}.${signature(payload, config.secret)}`;
}

function sessionIdentity(token: string, config: AdminConfig, now = Date.now()): AdminIdentity | null {
  if (!validSessionSecret(config) || !token || token.length > 512) return null;
  const [payload, mac, extra] = token.split(".");
  if (!payload || !mac || extra || !equal(mac, signature(payload, config.secret))) return null;
  try {
    const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      exp?: unknown; nonce?: unknown; staffId?: unknown; version?: unknown;
    };
    if (typeof value.exp !== "number" || value.exp <= now || value.exp > now + SESSION_MS || typeof value.nonce !== "string") return null;
    if (value.staffId === undefined) return { id: "owner", username: "owner", displayName: "Chủ cửa hàng", role: "owner" };
    if (typeof value.staffId !== "string" || typeof value.version !== "number") return null;
    const staff = getAdminStaffStore().get(value.staffId);
    if (!staff?.active || staff.sessionVersion !== value.version) return null;
    return { id: staff.id, username: staff.username, displayName: staff.displayName, role: staff.role };
  } catch {
    return null;
  }
}

export function verifyAdminSession(token: string, config: AdminConfig, now = Date.now()): boolean {
  return sessionIdentity(token, config, now) !== null;
}

export function adminIdentityFromRequest(request: Request): AdminIdentity | null {
  const cookie = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${ADMIN_COOKIE}=`));
  const token = cookie?.slice(ADMIN_COOKIE.length + 1) ?? "";
  return sessionIdentity(token, adminConfigFromEnv());
}

export function adminSessionFromRequest(request: Request): boolean {
  return adminIdentityFromRequest(request) !== null;
}

export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const requestUrl = new URL(request.url);
    if (
      parsed.origin === requestUrl.origin &&
      !parsed.username &&
      !parsed.password
    )
      return true;
    const host = request.headers.get("host") ?? requestUrl.host;
    const trustedProxy =
      process.env.HOSTORA_TRUST_CLOUDFLARE_PROXY === "true" ||
      process.env.HOSTORA_TRUST_PROXY === "true";
    const protocol = trustedProxy
      ? request.headers.get("x-forwarded-proto") ??
        requestUrl.protocol.replace(":", "")
      : requestUrl.protocol.replace(":", "");
    if (
      parsed.host === host &&
      parsed.protocol === `${protocol}:` &&
      !parsed.username &&
      !parsed.password
    )
      return true;
    const canonical = process.env.HOSTORA_PUBLIC_BASE_URL
      ? new URL(process.env.HOSTORA_PUBLIC_BASE_URL)
      : null;
    return Boolean(
      canonical &&
        parsed.origin === canonical.origin &&
        !parsed.username &&
        !parsed.password,
    );
  } catch {
    return false;
  }
}

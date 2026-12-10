import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ensureAdminOperations, getAdminOperation, markAdminOperationReverted, recordAdminOperation } from "@/lib/admin/activity";
import type { AdminIdentity } from "@/lib/payments/admin-auth";

export type AdminStaff = {
  id: string;
  username: string;
  displayName: string;
  role: "operator";
  active: boolean;
  sessionVersion: number;
  createdAt: string;
};

type StaffRow = {
  id: string; username: string; display_name: string; role: "operator";
  password_hash: string; password_salt: string; active: number;
  session_version: number; created_at: string;
};

function publicStaff(row: StaffRow): AdminStaff {
  return {
    id: row.id, username: row.username, displayName: row.display_name,
    role: row.role, active: row.active === 1,
    sessionVersion: row.session_version, createdAt: row.created_at,
  };
}

export class AdminStaffStore {
  private readonly db: DatabaseSync;

  constructor(filename = process.env.HOSTORA_PAYMENTS_DB_PATH ?? path.join(process.cwd(), "data", "runtime", "payments.sqlite")) {
    if (filename !== ":memory:") mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(filename);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
    this.db.exec(`CREATE TABLE IF NOT EXISTS admin_staff (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role = 'operator'),
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      session_version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    )`);
    ensureAdminOperations(this.db);
  }

  close() { this.db.close(); }

  list(): AdminStaff[] {
    return (this.db.prepare("SELECT * FROM admin_staff ORDER BY created_at DESC").all() as StaffRow[]).map(publicStaff);
  }

  get(id: string): AdminStaff | null {
    const row = this.db.prepare("SELECT * FROM admin_staff WHERE id = ?").get(id) as StaffRow | undefined;
    return row ? publicStaff(row) : null;
  }

  create(username: string, displayName: string): { staff: AdminStaff; temporaryPassword: string } {
    const name = username.trim().toLowerCase();
    const label = displayName.trim();
    if (!/^[a-z][a-z0-9._-]{2,31}$/.test(name) || name === "owner" || label.length < 2 || label.length > 80)
      throw new Error("Tên đăng nhập hoặc tên hiển thị chưa hợp lệ.");
    const temporaryPassword = randomBytes(24).toString("base64url");
    const salt = randomBytes(16).toString("hex");
    const hash = scryptSync(temporaryPassword, salt, 64).toString("hex");
    const id = randomUUID();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("INSERT INTO admin_staff (id, username, display_name, role, password_hash, password_salt, active, session_version, created_at) VALUES (?, ?, ?, 'operator', ?, ?, 1, 1, ?)")
        .run(id, name, label, hash, salt, new Date().toISOString());
      recordAdminOperation(this.db, { kind: "staff_create", targetId: id, summary: `Tạo tài khoản nhân viên ${name}`, reversible: true });
      this.db.exec("COMMIT");
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
    return { staff: this.get(id)!, temporaryPassword };
  }

  authenticate(username: string, password: string): AdminStaff | null {
    const row = this.db.prepare("SELECT * FROM admin_staff WHERE username = ? AND active = 1")
      .get(username.trim().toLowerCase()) as StaffRow | undefined;
    if (!row || password.length > 200) return null;
    const actual = scryptSync(password, row.password_salt, 64);
    const expected = Buffer.from(row.password_hash, "hex");
    return expected.length === actual.length && timingSafeEqual(actual, expected) ? publicStaff(row) : null;
  }

  setActive(id: string, active: boolean): AdminStaff {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const before = this.get(id);
      if (!before) throw new Error("Không tìm thấy nhân viên.");
      this.db.prepare("UPDATE admin_staff SET active = ?, session_version = session_version + 1 WHERE id = ?")
        .run(active ? 1 : 0, id);
      const after = this.get(id)!;
      recordAdminOperation(this.db, { kind: "staff_status", targetId: id, summary: `${active ? "Bật" : "Tắt"} tài khoản ${before.username}`, before: { active: before.active, version: before.sessionVersion }, after: { active: after.active, version: after.sessionVersion }, reversible: true });
      this.db.exec("COMMIT");
      return after;
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  resetPassword(id: string): { staff: AdminStaff; temporaryPassword: string } {
    if (!this.get(id)) throw new Error("Không tìm thấy nhân viên.");
    const temporaryPassword = randomBytes(24).toString("base64url");
    const salt = randomBytes(16).toString("hex");
    const hash = scryptSync(temporaryPassword, salt, 64).toString("hex");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("UPDATE admin_staff SET password_hash = ?, password_salt = ?, session_version = session_version + 1 WHERE id = ?")
        .run(hash, salt, id);
      recordAdminOperation(this.db, { kind: "staff_password_reset", targetId: id, summary: `Đặt lại mật khẩu nhân viên ${this.get(id)!.username}`, reversible: false, reason: "Mật khẩu cũ đã bị vô hiệu hóa để bảo vệ tài khoản." });
      this.db.exec("COMMIT");
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
    return { staff: this.get(id)!, temporaryPassword };
  }

  revertAdminOperation(id: string, actor: AdminIdentity): AdminStaff {
    if (actor.role !== "owner") throw new Error("Chỉ chủ cửa hàng hoàn tác tài khoản nhân viên.");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const operation = getAdminOperation(this.db, id);
      if (!operation || operation.reverted_at || !["staff_create", "staff_status"].includes(operation.kind))
        throw new Error("Thao tác không thể hoàn tác.");
      const current = this.get(operation.target_id);
      if (!current) throw new Error("Không tìm thấy tài khoản nhân viên.");
      if (operation.kind === "staff_create") {
        if (current.sessionVersion !== 1) throw new Error("Tài khoản đã thay đổi sau khi tạo.");
        this.db.prepare("UPDATE admin_staff SET active = 0, session_version = session_version + 1 WHERE id = ?")
          .run(current.id);
      } else {
        const before = operation.before_json ? JSON.parse(operation.before_json) as { active: boolean; version: number } : null;
        const after = operation.after_json ? JSON.parse(operation.after_json) as { version: number } : null;
        if (!before || !after || current.sessionVersion !== after.version)
          throw new Error("Tài khoản đã thay đổi sau thao tác này.");
        this.db.prepare("UPDATE admin_staff SET active = ?, session_version = session_version + 1 WHERE id = ?")
          .run(before.active ? 1 : 0, current.id);
      }
      markAdminOperationReverted(this.db, id, actor);
      this.db.exec("COMMIT");
      return this.get(current.id)!;
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
}

let defaultStore: AdminStaffStore | undefined;
export function getAdminStaffStore() {
  return (defaultStore ??= new AdminStaffStore());
}

import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { AdminIdentity } from "@/lib/payments/admin-auth";

const actorScope = new AsyncLocalStorage<AdminIdentity>();

export function asAdminActor<T>(actor: AdminIdentity, action: () => T): T {
  return actorScope.run(actor, action);
}

export function currentAdminActor(): AdminIdentity | null {
  return actorScope.getStore() ?? null;
}

export function nextActivityTimestamp(previous?: string | null): string {
  const current = Date.now();
  const last = previous ? Date.parse(previous) : 0;
  return new Date(Math.max(current, Number.isFinite(last) ? last + 1 : current)).toISOString();
}

export type AdminOperation = {
  id: string;
  source: "catalog" | "payments";
  kind: string;
  targetId: string;
  summary: string;
  actorId: string;
  actorName: string;
  createdAt: string;
  reversible: boolean;
  reason: string | null;
  revertedAt: string | null;
  revertedBy: string | null;
};

export type OperationRow = {
  id: string; kind: string; target_id: string; summary: string;
  actor_id: string; actor_name: string; before_json: string | null;
  after_json: string | null; reversible: number; reason: string | null;
  created_at: string; reverted_at: string | null; reverted_by: string | null;
};

export function ensureAdminOperations(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS admin_operations (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    target_id TEXT NOT NULL,
    summary TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    before_json TEXT,
    after_json TEXT,
    reversible INTEGER NOT NULL,
    reason TEXT,
    created_at TEXT NOT NULL,
    reverted_at TEXT,
    reverted_by TEXT
  );
  CREATE INDEX IF NOT EXISTS admin_operations_created ON admin_operations(created_at DESC);`);
}

export function recordAdminOperation(db: DatabaseSync, input: {
  kind: string; targetId: string; summary: string;
  before?: unknown; after?: unknown; reversible: boolean; reason?: string;
}): string | null {
  const actor = currentAdminActor();
  if (!actor) return null;
  const id = randomUUID();
  db.prepare(`INSERT INTO admin_operations
    (id, kind, target_id, summary, actor_id, actor_name, before_json, after_json, reversible, reason, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, input.kind, input.targetId, input.summary.slice(0, 240), actor.id,
      actor.displayName, input.before === undefined ? null : JSON.stringify(input.before),
      input.after === undefined ? null : JSON.stringify(input.after), input.reversible ? 1 : 0,
      input.reason ?? null, new Date().toISOString());
  return id;
}

export function listAdminOperations(db: DatabaseSync, source: AdminOperation["source"], limit = 100): AdminOperation[] {
  const rows = db.prepare("SELECT * FROM admin_operations ORDER BY created_at DESC LIMIT ?")
    .all(Math.max(1, Math.min(limit, 200))) as OperationRow[];
  return rows.map((row) => ({
    id: row.id, source, kind: row.kind, targetId: row.target_id,
    summary: row.summary, actorId: row.actor_id, actorName: row.actor_name,
    createdAt: row.created_at, reversible: row.reversible === 1,
    reason: row.reason, revertedAt: row.reverted_at, revertedBy: row.reverted_by,
  }));
}

export function getAdminOperation(db: DatabaseSync, id: string): OperationRow | null {
  return db.prepare("SELECT * FROM admin_operations WHERE id = ?").get(id) as OperationRow | undefined ?? null;
}

export function markAdminOperationReverted(db: DatabaseSync, id: string, actor: AdminIdentity) {
  const result = db.prepare("UPDATE admin_operations SET reverted_at = ?, reverted_by = ? WHERE id = ? AND reverted_at IS NULL")
    .run(new Date().toISOString(), actor.displayName, id);
  if (!result.changes) throw new Error("Thao tác đã được hoàn tác.");
}

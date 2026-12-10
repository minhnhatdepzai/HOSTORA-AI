import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ensureAdminOperations, getAdminOperation, markAdminOperationReverted, nextActivityTimestamp, recordAdminOperation } from "@/lib/admin/activity";
import type { AdminIdentity } from "@/lib/payments/admin-auth";
import type {
  CustomerAccount,
  AdminAiConversation,
  AiConversation,
  AiConversationMessage,
  AiEscalationReason,
  CustomerAiSource,
  CustomerChatMessage,
  CustomerChatThreadSummary,
  CustomerStudioPreferences,
  AdminCustomerSupportCase,
  CustomerOrderSummary,
  CustomerPurchaseRequestSummary,
  CustomerSession,
  CustomerSupportCase,
  CustomerVoucher,
} from "@/lib/customer/types";

type CustomerRow = {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  failed_logins: number;
  locked_until: string | null;
  created_at: string;
  updated_at: string;
};

const SESSION_MS = 14 * 24 * 60 * 60 * 1000;
const RESET_MS = 30 * 60 * 1000;

const tokenHash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const normalizedEmail = (email: string) => email.trim().toLowerCase();

export type RateLimitResult = {
  allowed: boolean;
  attempts: number;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
};

function toCustomer(row: CustomerRow): CustomerAccount {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class CustomerStore {
  private readonly db: DatabaseSync;

  constructor(
    filename = path.join(process.cwd(), "data", "runtime", "payments.sqlite"),
  ) {
    if (filename !== ":memory:")
      mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(filename);
    this.db.exec(
      "PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;",
    );
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS customer_accounts (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        failed_logins INTEGER NOT NULL DEFAULT 0,
        locked_until TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS customer_sessions (
        token_hash TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS customer_sessions_customer ON customer_sessions(customer_id, expires_at);
      CREATE TABLE IF NOT EXISTS customer_password_resets (
        token_hash TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS customer_resets_customer ON customer_password_resets(customer_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS customer_auth_limits (
        limit_key TEXT PRIMARY KEY,
        attempts INTEGER NOT NULL,
        window_started_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS customer_support_cases (
        id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL REFERENCES customer_accounts(id),
        subject TEXT NOT NULL,
        category TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'new',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS customer_support_customer ON customer_support_cases(customer_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS customer_ai_memory (
        customer_id TEXT PRIMARY KEY REFERENCES customer_accounts(id) ON DELETE CASCADE,
        memory_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS customer_chat_messages (
        id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
        content TEXT NOT NULL,
        sources_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS customer_chat_customer_conversation ON customer_chat_messages(customer_id, conversation_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS ai_conversations (
        id TEXT PRIMARY KEY,
        customer_id TEXT REFERENCES customer_accounts(id) ON DELETE SET NULL,
        access_token_hash TEXT,
        status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'escalated', 'answered', 'resolved')),
        escalation_reason TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS ai_conversations_status ON ai_conversations(status, updated_at DESC);
      CREATE TABLE IF NOT EXISTS ai_conversation_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'admin')),
        content TEXT NOT NULL,
        sources_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS ai_conversation_messages_thread ON ai_conversation_messages(conversation_id, created_at ASC);
      CREATE TABLE IF NOT EXISTS customer_ai_sources (
        id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('pdf', 'docx', 'text', 'web', 'image')),
        source_url TEXT,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS customer_ai_sources_customer ON customer_ai_sources(customer_id, updated_at DESC);
      CREATE TABLE IF NOT EXISTS customer_studio_preferences (
        customer_id TEXT PRIMARY KEY REFERENCES customer_accounts(id) ON DELETE CASCADE,
        style TEXT,
        color TEXT,
        writing_tone TEXT NOT NULL DEFAULT 'direct',
        revision_hints_json TEXT NOT NULL DEFAULT '[]',
        needs_work_reasons_json TEXT NOT NULL DEFAULT '[]',
        updated_at TEXT NOT NULL
      );
    `);
    ensureAdminOperations(this.db);
  }

  close() {
    this.db.close();
  }

  countAccounts() {
    const row = this.db
      .prepare("SELECT COUNT(*) AS count FROM customer_accounts")
      .get() as { count: number };
    return row.count;
  }

  consumeRateLimitDetailed(
    key: string,
    limit: number,
    windowMs: number,
  ): RateLimitResult {
    const safeKey = createHash("sha256").update(key).digest("hex");
    const now = Date.now();
    const row = this.db
      .prepare(
        "SELECT attempts, window_started_at FROM customer_auth_limits WHERE limit_key = ?",
      )
      .get(safeKey) as
      { attempts: number; window_started_at: string } | undefined;
    if (!row || now - new Date(row.window_started_at).valueOf() >= windowMs) {
      this.db
        .prepare(
          "INSERT INTO customer_auth_limits (limit_key, attempts, window_started_at) VALUES (?, 1, ?) ON CONFLICT(limit_key) DO UPDATE SET attempts = 1, window_started_at = excluded.window_started_at",
        )
        .run(safeKey, new Date(now).toISOString());
      return {
        allowed: true,
        attempts: 1,
        limit,
        remaining: Math.max(0, limit - 1),
        resetAt: now + windowMs,
        retryAfterSeconds: Math.ceil(windowMs / 1000),
      };
    }
    const resetAt = new Date(row.window_started_at).valueOf() + windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
    if (row.attempts >= limit)
      return {
        allowed: false,
        attempts: row.attempts,
        limit,
        remaining: 0,
        resetAt,
        retryAfterSeconds,
      };
    this.db
      .prepare(
        "UPDATE customer_auth_limits SET attempts = attempts + 1 WHERE limit_key = ?",
      )
      .run(safeKey);
    const attempts = row.attempts + 1;
    return {
      allowed: true,
      attempts,
      limit,
      remaining: Math.max(0, limit - attempts),
      resetAt,
      retryAfterSeconds,
    };
  }

  consumeRateLimit(key: string, limit: number, windowMs: number) {
    return this.consumeRateLimitDetailed(key, limit, windowMs).allowed;
  }

  getAiMemory(customerId: string): unknown | null {
    const row = this.db
      .prepare(
        "SELECT memory_json FROM customer_ai_memory WHERE customer_id = ?",
      )
      .get(customerId) as { memory_json: string } | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.memory_json) as unknown;
    } catch {
      return null;
    }
  }

  saveAiMemory(customerId: string, memory: unknown) {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO customer_ai_memory (customer_id, memory_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(customer_id) DO UPDATE SET memory_json = excluded.memory_json, updated_at = excluded.updated_at`,
      )
      .run(customerId, JSON.stringify(memory), now);
  }

  latestConversationId(customerId: string) {
    const row = this.db
      .prepare(
        `SELECT conversation_id FROM customer_chat_messages
         WHERE customer_id = ? ORDER BY created_at DESC LIMIT 1`,
      )
      .get(customerId) as { conversation_id: string } | undefined;
    return row?.conversation_id ?? null;
  }

  appendChatMessage(input: {
    id?: string;
    customerId: string;
    conversationId: string;
    role: CustomerChatMessage["role"];
    content: string;
    sources?: unknown[];
  }) {
    const id = input.id ?? randomUUID();
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT OR IGNORE INTO customer_chat_messages
         (id, customer_id, conversation_id, role, content, sources_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.customerId,
        input.conversationId,
        input.role,
        input.content.slice(0, 8_000),
        JSON.stringify(input.sources ?? []),
        createdAt,
      );
    return id;
  }

  listChatMessages(
    customerId: string,
    conversationId: string,
    limit = 100,
  ): CustomerChatMessage[] {
    const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)));
    const rows = this.db
      .prepare(
        `SELECT id, conversation_id, role, content, sources_json, created_at
         FROM customer_chat_messages
         WHERE customer_id = ? AND conversation_id = ?
         ORDER BY created_at DESC LIMIT ?`,
      )
      .all(customerId, conversationId, safeLimit) as Array<{
      id: string;
      conversation_id: string;
      role: CustomerChatMessage["role"];
      content: string;
      sources_json: string;
      created_at: string;
    }>;
    return rows.reverse().map((row) => {
      let sources: unknown[] = [];
      try {
        const parsed = JSON.parse(row.sources_json) as unknown;
        if (Array.isArray(parsed)) sources = parsed.slice(0, 20);
      } catch {}
      return {
        id: row.id,
        conversationId: row.conversation_id,
        role: row.role,
        content: row.content,
        sources,
        createdAt: row.created_at,
      };
    });
  }

  listChatSummaries(customerId: string, limit = 30): CustomerChatThreadSummary[] {
    const safeLimit = Math.min(50, Math.max(1, Math.floor(limit)));
    const rows = this.db
      .prepare(
        `SELECT messages.conversation_id,
                COUNT(*) AS message_count,
                MAX(messages.created_at) AS latest_message_at,
                COALESCE(conversation.status, 'active') AS support_status,
                COALESCE((
                  SELECT first_user.content
                  FROM customer_chat_messages first_user
                  WHERE first_user.customer_id = messages.customer_id
                    AND first_user.conversation_id = messages.conversation_id
                    AND first_user.role = 'user'
                  ORDER BY first_user.created_at ASC, first_user.rowid ASC
                  LIMIT 1
                ), 'Cuộc trò chuyện HOSTORA') AS title,
                COALESCE((
                  SELECT latest.content
                  FROM customer_chat_messages latest
                  WHERE latest.customer_id = messages.customer_id
                    AND latest.conversation_id = messages.conversation_id
                  ORDER BY latest.created_at DESC, latest.rowid DESC
                  LIMIT 1
                ), '') AS latest_preview
         FROM customer_chat_messages messages
         LEFT JOIN ai_conversations conversation
           ON conversation.id = messages.conversation_id
         WHERE messages.customer_id = ?
         GROUP BY messages.conversation_id
         ORDER BY latest_message_at DESC
         LIMIT ?`,
      )
      .all(customerId, safeLimit) as Array<{
      conversation_id: string;
      message_count: number;
      latest_message_at: string;
      support_status: CustomerChatThreadSummary["supportStatus"];
      title: string;
      latest_preview: string;
    }>;
    return rows.map((row) => ({
      conversationId: row.conversation_id,
      title: row.title.slice(0, 100),
      messageCount: Number(row.message_count),
      latestMessageAt: row.latest_message_at,
      latestPreview: row.latest_preview.slice(0, 180),
      supportStatus: row.support_status,
    }));
  }

  deleteAiConversation(customerId: string, conversationId: string) {
    const owned = this.db
      .prepare(
        "SELECT 1 AS found FROM ai_conversations WHERE id = ? AND customer_id = ?",
      )
      .get(conversationId, customerId) as { found: number } | undefined;
    if (!owned) return false;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(
          "DELETE FROM customer_chat_messages WHERE customer_id = ? AND conversation_id = ?",
        )
        .run(customerId, conversationId);
      this.db
        .prepare(
          "DELETE FROM ai_conversations WHERE id = ? AND customer_id = ?",
        )
        .run(conversationId, customerId);
      this.db.exec("COMMIT");
      return true;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  clearAiHistory(customerId: string, clearMemory = false) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare("DELETE FROM customer_chat_messages WHERE customer_id = ?")
        .run(customerId);
      this.db
        .prepare("DELETE FROM ai_conversations WHERE customer_id = ?")
        .run(customerId);
      if (clearMemory) {
        this.db
          .prepare("DELETE FROM customer_ai_memory WHERE customer_id = ?")
          .run(customerId);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  openAiConversation(input: {
    conversationId: string;
    customerId?: string | null;
  }) {
    const existing = this.db
      .prepare("SELECT customer_id FROM ai_conversations WHERE id = ?")
      .get(input.conversationId) as { customer_id: string | null } | undefined;
    if (existing) {
      return {
        conversation: this.getAiConversation(input.conversationId),
        accessToken: null as string | null,
      };
    }
    const now = new Date().toISOString();
    const accessToken = input.customerId
      ? null
      : randomBytes(24).toString("base64url");
    this.db
      .prepare(
        `INSERT INTO ai_conversations
         (id, customer_id, access_token_hash, status, created_at, updated_at)
         VALUES (?, ?, ?, 'active', ?, ?)`,
      )
      .run(
        input.conversationId,
        input.customerId ?? null,
        accessToken ? tokenHash(accessToken) : null,
        now,
        now,
      );
    return {
      conversation: this.getAiConversation(input.conversationId),
      accessToken,
    };
  }

  appendAiConversationMessage(input: {
    id?: string;
    conversationId: string;
    role: AiConversationMessage["role"];
    content: string;
    sources?: unknown[];
  }) {
    const id = input.id ?? randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT OR IGNORE INTO ai_conversation_messages
         (id, conversation_id, role, content, sources_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.conversationId,
        input.role,
        input.content.slice(0, 8_000),
        JSON.stringify(input.sources ?? []),
        now,
      );
    this.db
      .prepare(
        input.role === "user"
          ? `UPDATE ai_conversations
             SET updated_at = ?,
                 status = CASE WHEN status IN ('answered', 'resolved') THEN 'active' ELSE status END,
                 escalation_reason = CASE WHEN status IN ('answered', 'resolved') THEN NULL ELSE escalation_reason END
             WHERE id = ?`
          : "UPDATE ai_conversations SET updated_at = ? WHERE id = ?",
      )
      .run(now, input.conversationId);
    return id;
  }

  private aiConversationMessages(conversationId: string) {
    return (
      this.db
        .prepare(
          `SELECT id, conversation_id, role, content, sources_json, created_at
           FROM ai_conversation_messages WHERE conversation_id = ?
           ORDER BY created_at ASC, rowid ASC`,
        )
        .all(conversationId) as Array<{
        id: string;
        conversation_id: string;
        role: AiConversationMessage["role"];
        content: string;
        sources_json: string;
        created_at: string;
      }>
    ).map((row) => {
      let sources: unknown[] = [];
      try {
        const parsed = JSON.parse(row.sources_json) as unknown;
        if (Array.isArray(parsed)) sources = parsed.slice(0, 20);
      } catch {}
      return {
        id: row.id,
        conversationId: row.conversation_id,
        role: row.role,
        content: row.content,
        sources,
        createdAt: row.created_at,
      };
    });
  }

  private getAiConversation(conversationId: string): AiConversation | null {
    const row = this.db
      .prepare(
        `SELECT id, customer_id, status, escalation_reason, created_at, updated_at
         FROM ai_conversations WHERE id = ?`,
      )
      .get(conversationId) as
      | {
          id: string;
          customer_id: string | null;
          status: AiConversation["status"];
          escalation_reason: AiEscalationReason | null;
          created_at: string;
          updated_at: string;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      customerId: row.customer_id,
      status: row.status,
      escalationReason: row.escalation_reason,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      messages: this.aiConversationMessages(row.id),
    };
  }

  getAiConversationForViewer(input: {
    conversationId: string;
    customerId?: string | null;
    accessToken?: string | null;
  }) {
    const row = this.db
      .prepare(
        "SELECT customer_id, access_token_hash FROM ai_conversations WHERE id = ?",
      )
      .get(input.conversationId) as
      | { customer_id: string | null; access_token_hash: string | null }
      | undefined;
    if (!row) return null;
    if (row.customer_id) {
      if (!input.customerId || input.customerId !== row.customer_id)
        return null;
    } else {
      if (
        !input.accessToken ||
        !row.access_token_hash ||
        tokenHash(input.accessToken) !== row.access_token_hash
      )
        return null;
    }
    return this.getAiConversation(input.conversationId);
  }

  escalateAiConversation(conversationId: string, reason: AiEscalationReason) {
    this.db
      .prepare(
        `UPDATE ai_conversations
         SET status = 'escalated', escalation_reason = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(reason, new Date().toISOString(), conversationId);
    return this.getAiConversation(conversationId);
  }

  listAllAiConversations(): AdminAiConversation[] {
    const rows = this.db
      .prepare(
        `SELECT c.id, c.customer_id, c.status, c.escalation_reason,
                c.created_at, c.updated_at, a.name, a.email
         FROM ai_conversations c
         LEFT JOIN customer_accounts a ON a.id = c.customer_id
         ORDER BY CASE c.status WHEN 'escalated' THEN 0 WHEN 'answered' THEN 1 WHEN 'active' THEN 2 ELSE 3 END,
                  c.updated_at DESC`,
      )
      .all() as Array<{
      id: string;
      customer_id: string | null;
      status: AiConversation["status"];
      escalation_reason: AiEscalationReason | null;
      created_at: string;
      updated_at: string;
      name: string | null;
      email: string | null;
    }>;
    return rows.map((row) => ({
      id: row.id,
      customerId: row.customer_id,
      status: row.status,
      escalationReason: row.escalation_reason,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      customerName: row.name ?? "Khách chưa đăng nhập",
      customerEmail: row.email,
      isDemonstration: row.email?.endsWith("@demo.hostora.invalid") ?? false,
      messages: this.aiConversationMessages(row.id),
    }));
  }

  listAiConversationsPage(
    input: {
      query?: string;
      page?: number;
      pageSize?: number;
    } = {},
  ) {
    const query = input.query?.trim().slice(0, 200) ?? "";
    const pageSize = Math.min(25, Math.max(1, input.pageSize ?? 10));
    const requestedPage = Math.max(1, input.page ?? 1);
    const escapedQuery = query.replace(/[\\%_]/g, "\\$&");
    const pattern = `%${escapedQuery}%`;
    const where = query
      ? `WHERE c.id LIKE ? ESCAPE '\\'
          OR COALESCE(a.name, '') LIKE ? ESCAPE '\\'
          OR COALESCE(a.email, '') LIKE ? ESCAPE '\\'
          OR EXISTS (
            SELECT 1 FROM ai_conversation_messages m
            WHERE m.conversation_id = c.id
              AND m.content LIKE ? ESCAPE '\\'
          )`
      : "";
    const params = query ? [pattern, pattern, pattern, pattern] : [];
    const totals = this.db
      .prepare(
        `SELECT COUNT(*) AS all_count,
                SUM(CASE WHEN status = 'escalated' THEN 1 ELSE 0 END) AS escalated_count
         FROM ai_conversations`,
      )
      .get() as { all_count: number; escalated_count: number | null };
    const filtered = this.db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM ai_conversations c
         LEFT JOIN customer_accounts a ON a.id = c.customer_id
         ${where}`,
      )
      .get(...params) as { count: number };
    const total = Number(filtered.count);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const rows = this.db
      .prepare(
        `SELECT c.id, c.customer_id, c.status, c.escalation_reason,
                c.created_at, c.updated_at, a.name, a.email
         FROM ai_conversations c
         LEFT JOIN customer_accounts a ON a.id = c.customer_id
         ${where}
         ORDER BY CASE c.status WHEN 'escalated' THEN 0 WHEN 'answered' THEN 1 WHEN 'active' THEN 2 ELSE 3 END,
                  c.updated_at DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, pageSize, (page - 1) * pageSize) as Array<{
      id: string;
      customer_id: string | null;
      status: AiConversation["status"];
      escalation_reason: AiEscalationReason | null;
      created_at: string;
      updated_at: string;
      name: string | null;
      email: string | null;
    }>;
    const conversations = rows.map((row) => ({
      id: row.id,
      customerId: row.customer_id,
      status: row.status,
      escalationReason: row.escalation_reason,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      customerName: row.name ?? "Khách chưa đăng nhập",
      customerEmail: row.email,
      isDemonstration: row.email?.endsWith("@demo.hostora.invalid") ?? false,
      messages: this.aiConversationMessages(row.id),
    }));
    return {
      conversations,
      pagination: {
        page,
        pageSize,
        total,
        totalPages,
        allTotal: Number(totals.all_count),
        escalatedTotal: Number(totals.escalated_count ?? 0),
      },
    };
  }

  replyToAiConversation(conversationId: string, content: string) {
    const conversation = this.getAiConversation(conversationId);
    if (!conversation) return null;
    this.db.exec("BEGIN IMMEDIATE");
    try {
    const messageId = this.appendAiConversationMessage({
      conversationId,
      role: "admin",
      content: content.trim(),
    });
    if (conversation.customerId)
      this.appendChatMessage({
        id: messageId,
        customerId: conversation.customerId,
        conversationId,
        role: "assistant",
        content: content.trim(),
      });
    this.db
      .prepare(
        "UPDATE ai_conversations SET status = 'answered', updated_at = ? WHERE id = ?",
      )
      .run(new Date().toISOString(), conversationId);
    recordAdminOperation(this.db, { kind: "ai_reply", targetId: conversationId, summary: `Trả lời cuộc trò chuyện ${conversationId}`, reversible: false, reason: "Tin nhắn đã hiển thị cho khách; không thể thu hồi bằng hoàn tác." });
    this.db.exec("COMMIT");
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
    return (
      this.listAllAiConversations().find(
        (item) => item.id === conversationId,
      ) ?? null
    );
  }

  createAiSource(
    customerId: string,
    input: {
      title: string;
      kind: CustomerAiSource["kind"];
      sourceUrl?: string | null;
      content: string;
    },
  ): CustomerAiSource {
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO customer_ai_sources
         (id, customer_id, title, kind, source_url, content, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        customerId,
        input.title.trim().slice(0, 160),
        input.kind,
        input.sourceUrl ?? null,
        input.content.slice(0, 80_000),
        now,
        now,
      );
    return {
      id,
      title: input.title.trim().slice(0, 160),
      kind: input.kind,
      sourceUrl: input.sourceUrl ?? null,
      content: input.content.slice(0, 80_000),
      createdAt: now,
      updatedAt: now,
    };
  }

  listAiSources(customerId: string): CustomerAiSource[] {
    return (
      this.db
        .prepare(
          `SELECT id, title, kind, source_url, content, created_at, updated_at
           FROM customer_ai_sources WHERE customer_id = ?
           ORDER BY updated_at DESC LIMIT 30`,
        )
        .all(customerId) as Array<{
        id: string;
        title: string;
        kind: CustomerAiSource["kind"];
        source_url: string | null;
        content: string;
        created_at: string;
        updated_at: string;
      }>
    ).map((row) => ({
      id: row.id,
      title: row.title,
      kind: row.kind,
      sourceUrl: row.source_url,
      content: row.content,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  deleteAiSource(customerId: string, id: string) {
    return (
      this.db
        .prepare(
          "DELETE FROM customer_ai_sources WHERE customer_id = ? AND id = ?",
        )
        .run(customerId, id).changes > 0
    );
  }

  getStudioPreferences(customerId: string): CustomerStudioPreferences {
    const row = this.db
      .prepare(
        `SELECT style, color, writing_tone, revision_hints_json,
                needs_work_reasons_json, updated_at
         FROM customer_studio_preferences WHERE customer_id = ?`,
      )
      .get(customerId) as
      | {
          style: CustomerStudioPreferences["style"];
          color: string | null;
          writing_tone: CustomerStudioPreferences["writingTone"];
          revision_hints_json: string;
          needs_work_reasons_json: string;
          updated_at: string;
        }
      | undefined;
    if (!row)
      return {
        style: null,
        color: null,
        writingTone: "direct",
        revisionHints: [],
        needsWorkReasons: [],
        updatedAt: null,
      };
    const array = <T>(value: string): T[] => {
      try {
        const parsed = JSON.parse(value) as unknown;
        return Array.isArray(parsed) ? (parsed as T[]) : [];
      } catch {
        return [];
      }
    };
    return {
      style: row.style,
      color: row.color,
      writingTone: row.writing_tone,
      revisionHints: array<string>(row.revision_hints_json).slice(-8),
      needsWorkReasons: array<
        CustomerStudioPreferences["needsWorkReasons"][number]
      >(row.needs_work_reasons_json).slice(-8),
      updatedAt: row.updated_at,
    };
  }

  saveStudioPreferences(
    customerId: string,
    input: Partial<
      Pick<CustomerStudioPreferences, "style" | "color" | "writingTone">
    > & {
      revisionHint?: string;
      needsWorkReason?: CustomerStudioPreferences["needsWorkReasons"][number];
    },
  ) {
    const current = this.getStudioPreferences(customerId);
    const revisionHints = input.revisionHint
      ? [
          ...current.revisionHints,
          input.revisionHint.trim().slice(0, 300),
        ].slice(-8)
      : current.revisionHints;
    const needsWorkReasons = input.needsWorkReason
      ? [...current.needsWorkReasons, input.needsWorkReason].slice(-8)
      : current.needsWorkReasons;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO customer_studio_preferences
         (customer_id, style, color, writing_tone, revision_hints_json, needs_work_reasons_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(customer_id) DO UPDATE SET
           style = excluded.style,
           color = excluded.color,
           writing_tone = excluded.writing_tone,
           revision_hints_json = excluded.revision_hints_json,
           needs_work_reasons_json = excluded.needs_work_reasons_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        customerId,
        input.style ?? current.style,
        input.color ?? current.color,
        input.writingTone ?? current.writingTone,
        JSON.stringify(revisionHints),
        JSON.stringify(needsWorkReasons),
        now,
      );
    return this.getStudioPreferences(customerId);
  }

  createCustomer(input: {
    name: string;
    email: string;
    passwordHash: string;
  }): CustomerAccount {
    const now = new Date().toISOString();
    const id = randomUUID();
    this.db
      .prepare(
        "INSERT INTO customer_accounts (id, email, name, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(
        id,
        normalizedEmail(input.email),
        input.name.trim(),
        input.passwordHash,
        now,
        now,
      );
    return this.getCustomer(id)!;
  }

  getCustomer(id: string): CustomerAccount | null {
    const row = this.db
      .prepare("SELECT * FROM customer_accounts WHERE id = ?")
      .get(id) as CustomerRow | undefined;
    return row ? toCustomer(row) : null;
  }

  getCustomerWithPassword(email: string): CustomerRow | null {
    const row = this.db
      .prepare("SELECT * FROM customer_accounts WHERE email = ?")
      .get(normalizedEmail(email)) as CustomerRow | undefined;
    return row ?? null;
  }

  recordLoginFailure(customerId: string) {
    const current = this.db
      .prepare("SELECT failed_logins FROM customer_accounts WHERE id = ?")
      .get(customerId) as { failed_logins: number } | undefined;
    if (!current) return;
    const next = current.failed_logins + 1;
    const lockedUntil =
      next >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
    this.db
      .prepare(
        "UPDATE customer_accounts SET failed_logins = ?, locked_until = ?, updated_at = ? WHERE id = ?",
      )
      .run(
        next >= 5 ? 0 : next,
        lockedUntil,
        new Date().toISOString(),
        customerId,
      );
  }

  clearLoginFailures(customerId: string) {
    this.db
      .prepare(
        "UPDATE customer_accounts SET failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?",
      )
      .run(new Date().toISOString(), customerId);
  }

  createSession(customerId: string): CustomerSession {
    const token = randomBytes(32).toString("base64url");
    const now = new Date();
    const expiresAt = new Date(now.valueOf() + SESSION_MS).toISOString();
    this.db
      .prepare(
        "INSERT INTO customer_sessions (token_hash, customer_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
      )
      .run(tokenHash(token), customerId, expiresAt, now.toISOString());
    return { customer: this.getCustomer(customerId)!, token, expiresAt };
  }

  findSession(token: string): CustomerAccount | null {
    if (!token || token.length > 256) return null;
    const row = this.db
      .prepare(
        `SELECT a.* FROM customer_sessions s
         JOIN customer_accounts a ON a.id = s.customer_id
         WHERE s.token_hash = ? AND s.expires_at > ?`,
      )
      .get(tokenHash(token), new Date().toISOString()) as
      CustomerRow | undefined;
    return row ? toCustomer(row) : null;
  }

  deleteSession(token: string) {
    if (!token || token.length > 256) return;
    this.db
      .prepare("DELETE FROM customer_sessions WHERE token_hash = ?")
      .run(tokenHash(token));
  }

  createPasswordReset(customerId: string) {
    const token = randomBytes(32).toString("base64url");
    const now = new Date();
    const expiresAt = new Date(now.valueOf() + RESET_MS).toISOString();
    this.db
      .prepare(
        "UPDATE customer_password_resets SET used_at = ? WHERE customer_id = ? AND used_at IS NULL",
      )
      .run(now.toISOString(), customerId);
    this.db
      .prepare(
        "INSERT INTO customer_password_resets (token_hash, customer_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
      )
      .run(tokenHash(token), customerId, expiresAt, now.toISOString());
    return { token, expiresAt };
  }

  resetPassword(token: string, passwordHash: string) {
    if (!token || token.length > 256) return null;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db
        .prepare(
          "SELECT customer_id FROM customer_password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?",
        )
        .get(tokenHash(token), new Date().toISOString()) as
        { customer_id: string } | undefined;
      if (!row) {
        this.db.exec("ROLLBACK");
        return null;
      }
      const now = new Date().toISOString();
      this.db
        .prepare(
          "UPDATE customer_accounts SET password_hash = ?, failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?",
        )
        .run(passwordHash, now, row.customer_id);
      this.db
        .prepare(
          "UPDATE customer_password_resets SET used_at = ? WHERE token_hash = ?",
        )
        .run(now, tokenHash(token));
      this.db
        .prepare("DELETE FROM customer_sessions WHERE customer_id = ?")
        .run(row.customer_id);
      this.db.exec("COMMIT");
      return this.getCustomer(row.customer_id);
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  listVouchers(email: string): CustomerVoucher[] {
    try {
      const rows = this.db
        .prepare(
          `SELECT v.code, v.amount_vnd, v.min_order_vnd, v.status,
                  v.expires_at, v.issued_invoice_id, v.redeemed_invoice_id
           FROM vouchers v
           JOIN invoices i ON i.id = v.issued_invoice_id
           WHERE lower(i.customer_email) = ?
           ORDER BY CASE v.status WHEN 'active' THEN 0 WHEN 'redeemed' THEN 1 ELSE 2 END,
                    v.expires_at ASC`,
        )
        .all(normalizedEmail(email)) as Array<{
        code: string;
        amount_vnd: number;
        min_order_vnd: number;
        status: CustomerVoucher["status"];
        expires_at: string;
        issued_invoice_id: string;
        redeemed_invoice_id: string | null;
      }>;
      return rows.map((row) => ({
        code: row.code,
        amountVnd: row.amount_vnd,
        minOrderVnd: row.min_order_vnd,
        status: row.status,
        expiresAt: row.expires_at,
        issuedInvoiceId: row.issued_invoice_id,
        redeemedInvoiceId: row.redeemed_invoice_id,
      }));
    } catch {
      return [];
    }
  }

  listOrders(email: string): CustomerOrderSummary[] {
    try {
      return (
        this.db
          .prepare(
            `SELECT id, title, amount_vnd, status, updated_at
             FROM invoices
             WHERE lower(customer_email) = ?
             ORDER BY updated_at DESC
             LIMIT 50`,
          )
          .all(normalizedEmail(email)) as Array<{
          id: string;
          title: string;
          amount_vnd: number;
          status: CustomerOrderSummary["status"];
          updated_at: string;
        }>
      ).map((row) => ({
        id: row.id,
        title: row.title,
        amountVnd: row.amount_vnd,
        status: row.status,
        updatedAt: row.updated_at,
      }));
    } catch {
      return [];
    }
  }

  listPurchaseRequests(email: string): CustomerPurchaseRequestSummary[] {
    try {
      const rows = this.db
        .prepare(
          `SELECT id, product_name, provider, status, invoice_id, created_at, profile_json
           FROM sale_requests
           WHERE lower(contact) = ?
           ORDER BY created_at DESC
           LIMIT 20`,
        )
        .all(normalizedEmail(email)) as Array<{
        id: string;
        product_name: string;
        provider: string;
        status: CustomerPurchaseRequestSummary["status"];
        invoice_id: string | null;
        created_at: string;
        profile_json: string;
      }>;
      return rows.map((row) => {
        let profile: Record<string, unknown> = {};
        try {
          const parsed = JSON.parse(row.profile_json) as unknown;
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
            profile = parsed as Record<string, unknown>;
        } catch {}
        const field = (name: string) =>
          typeof profile[name] === "string"
            ? (profile[name] as string).slice(0, 500)
            : "";
        return {
          id: row.id,
          productName: row.product_name,
          provider: row.provider,
          status: row.status,
          invoiceId: row.invoice_id,
          createdAt: row.created_at,
          profile: {
            companyName: field("companyName"),
            businessType: field("businessType"),
            currentWebsite: field("currentWebsite"),
            mainOffer: field("mainOffer"),
            serviceArea: field("serviceArea"),
            seoGoals: field("seoGoals"),
            websiteStatus: field("websiteStatus"),
            websiteGoal: field("websiteGoal"),
            targetCustomers: field("targetCustomers"),
            estimatedTraffic: field("estimatedTraffic"),
            budgetRange: field("budgetRange"),
          },
        };
      });
    } catch {
      return [];
    }
  }

  chatSummary(customerId: string) {
    const row = this.db
      .prepare(
        `SELECT conversation_id, COUNT(*) AS message_count,
                MAX(created_at) AS latest_message_at
         FROM customer_chat_messages
         WHERE customer_id = ?
         GROUP BY conversation_id
         ORDER BY latest_message_at DESC LIMIT 1`,
      )
      .get(customerId) as
      | {
          conversation_id: string;
          message_count: number;
          latest_message_at: string;
        }
      | undefined;
    if (!row)
      return {
        conversationId: null,
        messageCount: 0,
        latestMessageAt: null,
        latestPreview: null,
      };
    const latest = this.db
      .prepare(
        `SELECT content FROM customer_chat_messages
         WHERE customer_id = ? AND conversation_id = ?
         ORDER BY created_at DESC LIMIT 1`,
      )
      .get(customerId, row.conversation_id) as { content: string } | undefined;
    return {
      conversationId: row.conversation_id,
      messageCount: Number(row.message_count),
      latestMessageAt: row.latest_message_at,
      latestPreview: latest?.content.slice(0, 180) ?? null,
    };
  }

  bestActiveVoucher(email: string) {
    return (
      this.listVouchers(email).find(
        (voucher) =>
          voucher.status === "active" &&
          new Date(voucher.expiresAt).valueOf() > Date.now(),
      ) ?? null
    );
  }

  createSupportCase(
    customerId: string,
    input: {
      subject: string;
      category: CustomerSupportCase["category"];
      message: string;
    },
  ): CustomerSupportCase {
    const id = `HTR-${randomBytes(5).toString("hex").toUpperCase()}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        "INSERT INTO customer_support_cases (id, customer_id, subject, category, message, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'new', ?, ?)",
      )
      .run(
        id,
        customerId,
        input.subject.trim(),
        input.category,
        input.message.trim(),
        now,
        now,
      );
    return {
      id,
      subject: input.subject.trim(),
      category: input.category,
      message: input.message.trim(),
      status: "new",
      createdAt: now,
    };
  }

  listSupportCases(customerId: string): CustomerSupportCase[] {
    return (
      this.db
        .prepare(
          "SELECT id, subject, category, message, status, created_at FROM customer_support_cases WHERE customer_id = ? ORDER BY created_at DESC",
        )
        .all(customerId) as Array<{
        id: string;
        subject: string;
        category: CustomerSupportCase["category"];
        message: string;
        status: CustomerSupportCase["status"];
        created_at: string;
      }>
    ).map((row) => ({
      id: row.id,
      subject: row.subject,
      category: row.category,
      message: row.message,
      status: row.status,
      createdAt: row.created_at,
    }));
  }

  listAllSupportCases(): AdminCustomerSupportCase[] {
    return (
      this.db
        .prepare(
          `SELECT s.id, s.subject, s.category, s.message, s.status,
                  s.created_at, s.updated_at, a.name, a.email
           FROM customer_support_cases s
           JOIN customer_accounts a ON a.id = s.customer_id
           ORDER BY CASE s.status WHEN 'new' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
                    s.updated_at DESC`,
        )
        .all() as Array<{
        id: string;
        subject: string;
        category: CustomerSupportCase["category"];
        message: string;
        status: CustomerSupportCase["status"];
        created_at: string;
        updated_at: string;
        name: string;
        email: string;
      }>
    ).map((row) => ({
      id: row.id,
      subject: row.subject,
      category: row.category,
      message: row.message,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      customerName: row.name,
      customerEmail: row.email,
    }));
  }

  updateSupportCaseStatus(
    id: string,
    status: CustomerSupportCase["status"],
  ): AdminCustomerSupportCase | null {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const before = this.db.prepare("SELECT status, updated_at FROM customer_support_cases WHERE id = ?").get(id) as { status: string; updated_at: string } | undefined;
      if (!before) { this.db.exec("COMMIT"); return null; }
      const now = nextActivityTimestamp(before.updated_at);
      this.db.prepare("UPDATE customer_support_cases SET status = ?, updated_at = ? WHERE id = ?").run(status, now, id);
      recordAdminOperation(this.db, { kind: "support_status", targetId: id, summary: `Đổi trạng thái hỗ trợ ${id}: ${before.status} → ${status}`, before, after: { status, updated_at: now }, reversible: true });
      this.db.exec("COMMIT");
      return this.listAllSupportCases().find((item) => item.id === id) ?? null;
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }

  revertSupportStatus(id: string, actor: AdminIdentity) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const operation = getAdminOperation(this.db, id);
      if (!operation || operation.kind !== "support_status" || operation.reverted_at)
        throw new Error("Thao tác không thể hoàn tác.");
      if (actor.role !== "owner" && operation.actor_id !== actor.id)
        throw new Error("Bạn chỉ có thể hoàn tác thao tác của mình.");
      const before = operation.before_json ? JSON.parse(operation.before_json) as { status: string } : null;
      const after = operation.after_json ? JSON.parse(operation.after_json) as { status: string; updated_at: string } : null;
      const current = this.db.prepare("SELECT status, updated_at FROM customer_support_cases WHERE id = ?").get(operation.target_id) as { status: string; updated_at: string } | undefined;
      if (!before || !after || !current || current.status !== after.status || current.updated_at !== after.updated_at)
        throw new Error("Yêu cầu hỗ trợ đã thay đổi sau thao tác này.");
      this.db.prepare("UPDATE customer_support_cases SET status = ?, updated_at = ? WHERE id = ?")
        .run(before.status, nextActivityTimestamp(current.updated_at), operation.target_id);
      markAdminOperationReverted(this.db, id, actor);
      this.db.exec("COMMIT");
      return this.listAllSupportCases().find((item) => item.id === operation.target_id) ?? null;
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
}

let defaultStore: CustomerStore | undefined;
export function getCustomerStore() {
  return (defaultStore ??= new CustomerStore(
    process.env.HOSTORA_PAYMENTS_DB_PATH,
  ));
}

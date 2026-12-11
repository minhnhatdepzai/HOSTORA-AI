"use client";

import {
  ArrowUp,
  Bot,
  Check,
  ExternalLink,
  Grip,
  MessageCircle,
  RotateCcw,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type {
  PointerEvent as ReactPointerEvent,
  KeyboardEvent as ReactKeyboardEvent,
} from "react";
import type { AssistantAction } from "@/lib/admin/assistant";
import { actionDescription } from "@/lib/admin/assistant-presentation";

type Position = { x: number; y: number };
type Positions = { closed: Position | null; open: Position | null };
type Prepared = {
  action: AssistantAction;
  token: string;
  status?: "done" | "failed";
  result?: string;
};
type Message = {
  role: "user" | "assistant";
  content: string;
  prepared?: Prepared[];
};
type Drag = {
  mode: keyof Positions;
  pointerId: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  moved: boolean;
};

const positionKey = "hostora:admin-floating-chat-position";
const historyKey = "hostora:admin-floating-chat-history";
const gap = 12;
const launcherSize = 56;
const panelWidth = 380;
const panelHeight = 560;

function size(mode: keyof Positions) {
  return mode === "closed"
    ? { width: launcherSize, height: launcherSize }
    : {
        width: Math.min(panelWidth, window.innerWidth - gap * 2),
        height: Math.min(panelHeight, window.innerHeight - gap * 2),
      };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function inViewport(position: Position, mode: keyof Positions): Position {
  const { width, height } = size(mode);
  return {
    x: clamp(position.x, gap, window.innerWidth - width - gap),
    y: clamp(position.y, gap, window.innerHeight - height - gap),
  };
}

function defaultClosed(): Position {
  return inViewport(
    {
      x: window.innerWidth - launcherSize - 20,
      y: window.innerHeight - launcherSize - 20,
    },
    "closed",
  );
}

function savedPosition(value: unknown, mode: keyof Positions): Position | null {
  if (!value || typeof value !== "object") return null;
  const maybe = value as { x?: unknown; y?: unknown };
  if (
    typeof maybe.x !== "number" ||
    typeof maybe.y !== "number" ||
    !Number.isFinite(maybe.x) ||
    !Number.isFinite(maybe.y)
  )
    return null;
  return inViewport({ x: maybe.x, y: maybe.y }, mode);
}

export function AdminFloatingChat() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [positions, setPositions] = useState<Positions>({
    closed: null,
    open: null,
  });
  const [positionsReady, setPositionsReady] = useState(false);
  const [placementOpen, setPlacementOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [historyReady, setHistoryReady] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [error, setError] = useState("");
  const drag = useRef<Drag | null>(null);
  const lastDragAt = useRef(0);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      let stored: Partial<Record<keyof Positions, unknown>> = {};
      try {
        stored = JSON.parse(
          localStorage.getItem(positionKey) ?? "{}",
        ) as typeof stored;
      } catch {
        /* invalid local preference */
      }
      setPositions({
        closed: savedPosition(stored.closed, "closed") ?? defaultClosed(),
        open: savedPosition(stored.open, "open"),
      });
      setPositionsReady(true);
      let restored: Message[] = [];
      try {
        const saved = JSON.parse(
          localStorage.getItem(historyKey) ?? "[]",
        ) as unknown;
        if (Array.isArray(saved))
          restored = saved
            .filter((item): item is Message =>
              Boolean(
                item &&
                typeof item === "object" &&
                "role" in item &&
                "content" in item &&
                (item.role === "user" || item.role === "assistant") &&
                typeof item.content === "string",
              ),
            )
            .slice(-20)
            .map((item) => ({
              role: item.role,
              content: item.content.slice(0, item.role === "assistant" ? 10_000 : 1000),
            }));
      } catch {
        /* invalid local history */
      }
      setMessages(restored);
      setHistoryReady(true);
    }, 0);
    const onResize = () =>
      setPositions((current) => ({
        closed: current.closed
          ? inViewport(current.closed, "closed")
          : defaultClosed(),
        open: current.open ? inViewport(current.open, "open") : null,
      }));
    window.addEventListener("resize", onResize);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  useEffect(() => {
    if (!positionsReady) return;
    try {
      localStorage.setItem(positionKey, JSON.stringify(positions));
    } catch {
      /* storage unavailable */
    }
  }, [positions, positionsReady]);

  useEffect(() => {
    if (!historyReady) return;
    try {
      localStorage.setItem(
        historyKey,
        JSON.stringify(
          messages.slice(-20).map(({ role, content }) => ({ role, content })),
        ),
      );
    } catch {
      /* storage unavailable */
    }
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [messages, historyReady]);

  function setPosition(mode: keyof Positions, position: Position) {
    setPositions((current) => ({
      ...current,
      [mode]: inViewport(position, mode),
    }));
  }

  function showPanel() {
    if (performance.now() - lastDragAt.current < 250) return;
    const closed = positions.closed ?? defaultClosed();
    const dimensions = size("open");
    setPositions((current) => ({
      ...current,
      open:
        current.open ??
        inViewport(
          {
            x: closed.x + launcherSize - dimensions.width,
            y: closed.y + launcherSize - dimensions.height,
          },
          "open",
        ),
    }));
    setOpen(true);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }

  function hidePanel() {
    const panel = positions.open;
    if (panel) {
      const dimensions = size("open");
      setPosition("closed", {
        x: panel.x + dimensions.width - launcherSize,
        y: panel.y + dimensions.height - launcherSize,
      });
    }
    setPlacementOpen(false);
    setOpen(false);
  }

  function onPointerDown(
    event: ReactPointerEvent<HTMLElement>,
    mode: keyof Positions,
  ) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const element = event.currentTarget;
    const bounds =
      element.closest("[data-chat-shell]")?.getBoundingClientRect() ??
      element.getBoundingClientRect();
    drag.current = {
      mode,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      startX: bounds.left,
      startY: bounds.top,
      moved: false,
    };
    element.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) current.moved = true;
    if (!current.moved) return;
    event.preventDefault();
    setPosition(current.mode, {
      x: current.startX + dx,
      y: current.startY + dy,
    });
  }

  function onPointerUp(event: ReactPointerEvent<HTMLElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    if (drag.current.moved) lastDragAt.current = performance.now();
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function onMoveKey(
    event: ReactKeyboardEvent<HTMLElement>,
    mode: keyof Positions,
  ) {
    const delta = event.shiftKey ? 80 : 24;
    const offsets: Record<string, Position> = {
      ArrowLeft: { x: -delta, y: 0 },
      ArrowRight: { x: delta, y: 0 },
      ArrowUp: { x: 0, y: -delta },
      ArrowDown: { x: 0, y: delta },
    };
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    const bounds = event.currentTarget
      .closest("[data-chat-shell]")
      ?.getBoundingClientRect();
    const current = bounds
      ? { x: bounds.left, y: bounds.top }
      : positions[mode] ?? (mode === "closed"
        ? defaultClosed()
        : inViewport({ x: gap, y: gap }, "open"));
    setPosition(mode, { x: current.x + offset.x, y: current.y + offset.y });
  }

  function place(
    where: "top-left" | "top-right" | "center" | "bottom-left" | "bottom-right",
  ) {
    const { width, height } = size("open");
    const x = where.includes("left")
      ? gap
      : where.includes("right")
        ? window.innerWidth - width - gap
        : (window.innerWidth - width) / 2;
    const y = where.includes("top")
      ? gap
      : where.includes("bottom")
        ? window.innerHeight - height - gap
        : (window.innerHeight - height) / 2;
    setPosition("open", { x, y });
    setPlacementOpen(false);
  }

  async function send(text = draft) {
    const content = text.trim();
    if (!content || busy || executing || content.length > 1000) return;
    const next = [...messages, { role: "user" as const, content }].slice(-20);
    setMessages(next);
    setDraft("");
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          messages: next
            .slice(-8)
            .map(({ role, content: value }) => ({
              role,
              content: value.slice(0, 1000),
            })),
        }),
      });
      const body = (await response.json()) as {
        answer?: string;
        prepared?: Prepared[];
        error?: string;
      };
      if (!response.ok)
        throw new Error(body.error ?? "Trợ lý chưa trả lời được.");
      setMessages((current) =>
        [
          ...current,
          {
            role: "assistant" as const,
            content: body.answer ?? "Chưa có câu trả lời.",
            prepared: body.prepared,
          },
        ].slice(-20),
      );
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Trợ lý chưa trả lời được.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function execute(index: number, batch: Prepared[]) {
    if (busy || executing) return;
    setExecuting(true);
    setError("");
    const results: string[] = [];
    for (const [step, item] of batch.entries()) {
      if (item.status) continue;
      let status: "done" | "failed" = "failed";
      let result = "Không thực hiện được thao tác.";
      try {
        const response = await fetch("/api/admin/assistant/execute", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token: item.token }),
        });
        const body = (await response.json()) as {
          message?: string;
          error?: string;
        };
        if (!response.ok) throw new Error(body.error ?? result);
        status = "done";
        result = body.message ?? "Đã thực hiện.";
      } catch (caught) {
        result = caught instanceof Error ? caught.message : result;
      }
      results.push(`${step + 1}. ${result}`);
      setMessages((current) =>
        current.map((message, messageIndex) =>
          messageIndex === index
            ? {
                ...message,
                prepared: message.prepared?.map((entry, entryIndex) =>
                  entryIndex === step ? { ...entry, status, result } : entry,
                ),
              }
            : message,
        ),
      );
      if (status === "failed") {
        results.push(
          "Đã dừng các bước còn lại. Kiểm tra trạng thái rồi gửi lại lệnh cần xử lý.",
        );
        break;
      }
    }
    setMessages((current) =>
      [
        ...current,
        { role: "assistant" as const, content: results.join("\n") },
      ].slice(-20),
    );
    setExecuting(false);
  }

  if (pathname === "/admin/login" || !pathname.startsWith("/admin"))
    return null;
  const mode = open ? "open" : "closed";
  const position = positions[mode];
  const style = position
    ? open
      ? {
          left: `clamp(${gap}px, ${position.x}px, max(${gap}px, calc(100dvw - ${panelWidth + gap}px)))`,
          top: `clamp(${gap}px, ${position.y}px, max(${gap}px, calc(100dvh - ${panelHeight + gap}px)))`,
        }
      : { left: position.x, top: position.y }
    : { right: 20, bottom: 20 };

  return (
    <div data-chat-shell className="fixed z-[80]" style={style}>
      {!open ? (
        <button
          type="button"
          onClick={showPanel}
          onPointerDown={(event) => onPointerDown(event, "closed")}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={(event) => onMoveKey(event, "closed")}
          aria-label="Mở chat nhanh với trợ lý vận hành; kéo hoặc dùng phím mũi tên để di chuyển"
          title="Trợ lý vận hành · kéo để di chuyển"
          className="grid size-14 touch-none cursor-grab place-items-center rounded-2xl border border-[#2b4c52] bg-ink text-mint shadow-[0_12px_32px_rgba(19,43,56,.24)] transition-colors hover:bg-[#214552] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue active:cursor-grabbing"
        >
          <MessageCircle size={25} aria-hidden="true" />
        </button>
      ) : (
        <section
          aria-label="Chat nhanh với trợ lý vận hành"
          onKeyDown={(event) => {
            if (event.key === "Escape") hidePanel();
          }}
          className="flex h-[min(560px,calc(100dvh-24px))] w-[min(380px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-[#cbdad7] bg-white text-ink shadow-[0_20px_55px_rgba(19,43,56,.23)]"
        >
          <header className="flex shrink-0 items-center gap-2 bg-ink px-3 py-2 text-white">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/10 text-mint">
              <Bot size={18} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-sm font-bold">Trợ lý vận hành</h2>
              <p className="text-[11px] text-slate-200">
                AI local · chat nhanh
              </p>
            </div>
            <button
              type="button"
              onPointerDown={(event) => onPointerDown(event, "open")}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onKeyDown={(event) => onMoveKey(event, "open")}
              aria-label="Di chuyển hộp chat; kéo hoặc dùng phím mũi tên"
              title="Kéo để di chuyển"
              className="grid size-10 touch-none cursor-grab place-items-center rounded-lg text-slate-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-mint active:cursor-grabbing"
            >
              <Grip size={18} aria-hidden="true" />
            </button>
            <Link
              href="/admin/assistant"
              aria-label="Mở trang trợ lý đầy đủ"
              title="Mở trang đầy đủ"
              className="grid size-10 place-items-center rounded-lg text-slate-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-mint"
            >
              <ExternalLink size={17} aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={hidePanel}
              aria-label="Thu gọn hộp chat"
              className="grid size-10 cursor-pointer place-items-center rounded-lg text-slate-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-mint"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <div className="relative shrink-0 border-b border-slate-100 bg-[#f8faf8] px-3 py-2">
            <button
              type="button"
              onClick={() => setPlacementOpen((value) => !value)}
              aria-expanded={placementOpen}
              aria-controls="admin-chat-placement"
              className="min-h-9 cursor-pointer text-xs font-semibold text-slate-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-blue"
            >
              Đặt hộp chat ở vị trí khác
            </button>
            {placementOpen ? (
              <div
                id="admin-chat-placement"
                className="absolute left-3 top-10 z-10 grid w-[220px] gap-1 rounded-xl border border-slate-200 bg-white p-2 shadow-lg"
                aria-label="Chọn vị trí hộp chat"
              >
                {(
                  [
                    ["top-left", "Trên trái"],
                    ["top-right", "Trên phải"],
                    ["center", "Giữa màn hình"],
                    ["bottom-left", "Dưới trái"],
                    ["bottom-right", "Dưới phải"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => place(value)}
                    className="min-h-10 cursor-pointer rounded-lg px-3 text-left text-sm text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue"
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <div
            ref={logRef}
            role="log"
            aria-label="Nội dung hội thoại"
            aria-live="polite"
            className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4"
          >
            {messages.length === 0 ? (
              <div className="space-y-3 pt-2">
                <p className="text-sm font-semibold">
                  Bạn muốn kiểm tra hay xử lý gì?
                </p>
                <p className="text-xs leading-5 text-slate-600">
                  Hỏi số liệu shop hoặc gửi lệnh rõ mã. Thay đổi sẽ được xem
                  trước trước khi thực hiện.
                </p>
                <div className="grid gap-2">
                  {[
                    "Doanh thu 30 ngày qua thế nào?",
                    "Shop đang thiếu nhóm sản phẩm nào?",
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void send(prompt)}
                      className="min-h-11 cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:border-blue hover:bg-blue/5 focus-visible:outline-2 focus-visible:outline-blue"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {messages.map((message, index) => (
              <div
                key={`${index}-${message.role}`}
                className={
                  message.role === "user"
                    ? "flex justify-end"
                    : "flex justify-start"
                }
              >
                <div
                  className={
                    message.role === "user"
                      ? "max-w-[88%] rounded-2xl rounded-br-sm bg-ink px-3 py-2 text-sm leading-5 text-white"
                      : "max-w-[95%] text-sm leading-6 text-slate-800"
                  }
                >
                  <p className="whitespace-pre-wrap break-words">
                    {message.content}
                  </p>
                  {message.prepared?.length ? (
                    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-950">
                      <p className="text-xs font-bold">
                        Xem trước {message.prepared.length} thao tác
                      </p>
                      <ol className="mt-2 list-decimal space-y-2 pl-4 text-xs leading-5">
                        {message.prepared.map((entry) => (
                          <li key={entry.action.id}>
                            {actionDescription(entry.action)}
                            {entry.status ? (
                              <strong className="block">
                                {entry.status === "done"
                                  ? "Đã xong"
                                  : "Chưa thực hiện"}
                                : {entry.result}
                              </strong>
                            ) : null}
                          </li>
                        ))}
                      </ol>
                      {message.prepared.some((entry) => !entry.status) ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busy || executing}
                            onClick={() =>
                              void execute(index, message.prepared!)
                            }
                            className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg bg-blue px-3 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Check size={15} aria-hidden="true" />{" "}
                            {executing ? "Đang xử lý…" : "Xác nhận thực hiện"}
                          </button>
                          <button
                            type="button"
                            disabled={executing}
                            onClick={() =>
                              setMessages((current) =>
                                current.map((item, itemIndex) =>
                                  itemIndex === index
                                    ? { ...item, prepared: undefined }
                                    : item,
                                ),
                              )
                            }
                            className="min-h-11 cursor-pointer rounded-lg px-2 text-xs font-semibold text-slate-700 hover:bg-amber-100 disabled:opacity-50"
                          >
                            Bỏ qua
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
            {busy ? (
              <p role="status" className="text-xs text-slate-600">
                Đang hỏi Ollama local…
              </p>
            ) : null}
          </div>
          {error ? (
            <p
              role="alert"
              className="mx-3 mb-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800"
            >
              {error}
            </p>
          ) : null}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
            className="shrink-0 border-t border-slate-100 bg-[#fbfcfa] p-3"
          >
            <label htmlFor="admin-floating-chat-input" className="sr-only">
              Tin nhắn cho trợ lý vận hành
            </label>
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                id="admin-floating-chat-input"
                rows={2}
                maxLength={1000}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void send();
                  }
                }}
                placeholder="Nhắn cho trợ lý vận hành…"
                className="min-h-12 max-h-28 min-w-0 flex-1 resize-y rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-blue"
              />
              <button
                type="submit"
                disabled={!draft.trim() || busy || executing}
                aria-label="Gửi tin nhắn cho trợ lý"
                className="grid size-12 shrink-0 cursor-pointer place-items-center rounded-xl bg-blue text-white hover:bg-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ArrowUp size={19} aria-hidden="true" />
              </button>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <p className="text-[11px] leading-4 text-slate-500">
                Không nhập thông tin cá nhân của khách.
              </p>
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setError("");
                }}
                className="inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-ink focus-visible:outline-2 focus-visible:outline-blue"
              >
                <RotateCcw size={12} aria-hidden="true" /> Xóa chat
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}

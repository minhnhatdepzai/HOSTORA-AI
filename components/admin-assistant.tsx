"use client";

import {
  ArrowLeft,
  ArrowUp,
  Bot,
  Check,
  CircleAlert,
  ClipboardList,
  PackagePlus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AssistantAction, AssistantFacts } from "@/lib/admin/assistant";
import { formatVnd } from "@/lib/utils";

type Message = {
  role: "user" | "assistant";
  content: string;
  prepared?: Array<{
    action: AssistantAction;
    token: string;
    status?: "done" | "failed";
    result?: string;
  }>;
};

const historyKey = "hostora:admin-assistant-history";
const prompts = [
  "Doanh thu và số đơn 30 ngày qua thế nào?",
  "Hôm nay cần cải thiện gì trong shop?",
  "Danh mục còn thiếu nhóm sản phẩm nào?",
  "Yêu cầu mua nào đang chờ lên đơn?",
];

function actionDescription(action: AssistantAction) {
  if (action.kind === "create_invoice")
    return `Yêu cầu ${action.requestId} · ${action.productName} · giá gốc ${formatVnd(action.amountVnd)}${action.priceVerifiedAt ? ` · xác minh ${action.priceVerifiedAt}` : ""}. Ưu đãi hợp lệ có thể làm thay đổi số tiền cuối cùng.`;
  if (action.kind === "catalog_status") {
    const status = { published: "Xuất bản", archived: "Lưu trữ", draft: "Đưa về nháp" }[action.afterStatus];
    return `${status} sản phẩm ${action.productId} · ${action.productName}.`;
  }
  if (action.kind === "cancel_approve" || action.kind === "cancel_reject")
    return `${action.kind === "cancel_approve" ? "Duyệt" : "Từ chối"} yêu cầu hủy ${action.requestId} · ${action.productName}. Hệ thống sẽ lên lịch email báo trạng thái cho khách.`;
  if ("planName" in action)
    return `${action.planName} · ${action.before} → ${action.after} suất${action.kind === "inventory_add" ? ` (thêm ${action.amount})` : " (đặt số lượng)"}.`;
  return "Thao tác không hợp lệ.";
}

export function AdminAssistant() {
  const [facts, setFacts] = useState<AssistantFacts | null>(null);
  const [model, setModel] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [autoRun, setAutoRun] = useState(false);
  const [executing, setExecuting] = useState<number | null>(null);
  const [executingStep, setExecutingStep] = useState<number | null>(null);
  const [error, setError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const historyLoaded = useRef(false);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/admin/assistant", { cache: "no-store" });
    if (!response.ok) throw new Error("Không tải được số liệu quản trị.");
    const body = (await response.json()) as {
      facts: AssistantFacts;
      model: string;
    };
    setFacts(body.facts);
    setModel(body.model);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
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
              content: item.content.slice(0, 2000),
            }));
      } catch {
        /* corrupted local history is ignored */
      }
      historyLoaded.current = true;
      setMessages(restored);
      void refresh().catch((caught) =>
        setError(
          caught instanceof Error ? caught.message : "Không tải được dữ liệu.",
        ),
      );
    }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  useEffect(() => {
    if (!historyLoaded.current) return;
    localStorage.setItem(
      historyKey,
      JSON.stringify(
        messages.slice(-20).map(({ role, content }) => ({ role, content })),
      ),
    );
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  async function send(text = draft) {
    const content = text.trim();
    if (!content || busy || executing !== null || content.length > 1000) return;
    const next: Message[] = [
      ...messages,
      { role: "user" as const, content },
    ].slice(-20);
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
        facts?: AssistantFacts;
        prepared?: Message["prepared"];
        autoEligible?: boolean;
        error?: string;
      };
      if (!response.ok)
        throw new Error(body.error ?? "Trợ lý chưa trả lời được.");
      if (body.facts) setFacts(body.facts);
      setMessages((current) =>
        [
          ...current,
          {
            role: "assistant" as const,
            content: body.answer ?? "Chưa có câu trả lời.",
            ...(body.prepared?.length ? { prepared: body.prepared } : {}),
          },
        ].slice(-20),
      );
      if (autoRun && body.autoEligible && body.prepared?.length)
        await executeBatch(body.prepared, Math.min(next.length, 19));
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Trợ lý chưa trả lời được.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function executeBatch(batch: NonNullable<Message["prepared"]>, index: number) {
    if (executing !== null) return;
    if (!batch.some((item) => !item.status)) return;
    setExecuting(index);
    setError("");
    const results: string[] = [];
    for (const [actionIndex, item] of batch.entries()) {
      if (item.status) continue;
      setExecutingStep(actionIndex + 1);
      let status: "done" | "failed" = "failed";
      let result = "Không thực hiện được thao tác.";
      try {
        const response = await fetch("/api/admin/assistant/execute", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token: item.token }),
        });
        const body = (await response.json()) as { message?: string; error?: string };
        if (!response.ok) throw new Error(body.error ?? result);
        status = "done";
        result = body.message ?? "Đã thực hiện.";
      } catch (caught) {
        result = caught instanceof Error ? caught.message : result;
      }
      results.push(`${actionIndex + 1}. ${result}`);
      setMessages((current) => current.map((message, messageIndex) => messageIndex === index ? {
        ...message,
        prepared: message.prepared?.map((entry, entryIndex) => entryIndex === actionIndex ? { ...entry, status, result } : entry),
      } : message));
      if (status === "failed") {
        results.push("Đã dừng các bước còn lại. Hãy kiểm tra trạng thái hiện tại rồi gửi lại lệnh cần xử lý.");
        break;
      }
    }
    setMessages((current) => [...current, { role: "assistant" as const, content: results.join("\n") }].slice(-20));
    void refresh().catch(() => setError("Đã xử lý lệnh nhưng chưa làm mới được số liệu. Hãy tải lại trang."));
    setExecuting(null);
    setExecutingStep(null);
  }

  async function execute(index: number) {
    const batch = messages[index]?.prepared;
    if (batch) await executeBatch(batch, index);
  }

  function dismiss(index: number) {
    setMessages((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index
          ? { ...item, prepared: undefined }
          : item,
      ),
    );
  }

  return (
    <div className="min-h-screen bg-[#f6f7f4] text-[#132b38]">
      <header className="border-b border-[#d7e2de] bg-white">
        <div className="mx-auto flex max-w-[1500px] items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <Link
              href="/admin"
              aria-label="Về trung tâm quản trị"
              className="grid size-11 place-items-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue"
            >
              <ArrowLeft size={19} />
            </Link>
            <div>
              <p className="text-[11px] font-black tracking-[.14em] text-blue uppercase">
                HOSTORA / QUẢN TRỊ
              </p>
              <h1 className="text-xl font-black tracking-tight sm:text-2xl">
                Trợ lý vận hành
              </h1>
            </div>
          </div>
          <div className="hidden items-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 sm:flex">
            Dữ liệu nội bộ · AI local
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1500px] gap-5 px-4 py-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:px-8 lg:py-8">
        <section
          aria-label="Hội thoại với trợ lý"
          className="flex min-h-[680px] min-w-0 flex-col overflow-hidden rounded-2xl border border-[#d7e2de] bg-white shadow-sm lg:h-[calc(100vh-11rem)] lg:min-h-[610px]"
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-ink text-mint">
                <Bot size={20} />
              </span>
              <div>
                <h2 className="text-sm font-black">
                  Hỏi và ra lệnh bằng tiếng Việt
                </h2>
                <p className="text-xs text-slate-500">
                  {model ? `Mô hình: ${model}` : "Đang tải cấu hình…"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                localStorage.removeItem(historyKey);
              }}
              aria-label="Xóa lịch sử hội thoại trên trình duyệt"
              title="Xóa lịch sử"
              className="grid size-11 place-items-center rounded-xl text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue"
            >
              <Trash2 size={17} />
            </button>
          </div>
          <div className="border-b border-slate-100 bg-[#fbfcfa] px-5 py-3">
            <label className="flex cursor-pointer items-start gap-3 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={autoRun}
                onChange={(event) => setAutoRun(event.target.checked)}
                disabled={busy || executing !== null}
                className="mt-1 size-4 accent-blue"
              />
              <span>
                <strong className="block text-sm text-ink">Tự chạy lệnh tôi gửi</strong>
                <span className="mt-0.5 block text-xs leading-5 text-slate-600">
                  {autoRun
                    ? "Đang bật: lệnh rõ mã, số lượng và đủ mọi bước sẽ chạy ngay. Lệnh hóa đơn hoặc hủy có thể gửi email cho khách."
                    : "Bật để tự thực hiện lệnh rõ ràng sau khi gửi. Mặc định xem trước và xác nhận. Hóa đơn hoặc hủy có thể gửi email cho khách."}
                </span>
              </span>
            </label>
          </div>

          <div
            className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-6 sm:px-6"
            aria-live="polite"
          >
            {messages.length === 0 ? (
              <div className="mx-auto max-w-xl py-5">
                <p className="text-xs font-black tracking-[.14em] text-blue uppercase">
                  Bắt đầu từ dữ liệu thật
                </p>
                <h2 className="mt-2 text-2xl font-black tracking-tight">
                  Hôm nay bạn muốn kiểm tra hay xử lý gì?
                </h2>
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  Hỏi về doanh thu, đơn hàng, giá và danh mục. Bạn có thể thêm
                  suất, lập hóa đơn, duyệt yêu cầu hủy hoặc đổi trạng thái sản
                  phẩm. Trợ lý sẽ cho xem trước các thay đổi để bạn xác nhận.
                </p>
                <div className="mt-6 grid gap-2 sm:grid-cols-2">
                  {prompts.map((prompt) => (
                    <button
                      type="button"
                      key={prompt}
                      onClick={() => void send(prompt)}
                      className="min-h-12 rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-semibold hover:border-blue hover:bg-blue/5 focus-visible:outline-2 focus-visible:outline-blue"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {messages.map((item, index) => (
              <div
                key={`${index}-${item.role}`}
                className={`flex ${item.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[90%] text-sm leading-6 sm:max-w-[78%] ${item.role === "user" ? "rounded-2xl rounded-br-sm bg-ink px-4 py-3 text-white" : "text-slate-800"}`}
                >
                  <p className="whitespace-pre-wrap break-words">
                    {item.content}
                  </p>
                  {item.prepared?.length ? (
                    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950">
                      <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wide">
                        <ClipboardList size={16} /> Xem trước thao tác ({item.prepared.length})
                      </div>
                      <ol className="mt-3 divide-y divide-amber-200 border-y border-amber-200">
                        {item.prepared.map((entry, actionIndex) => <li key={entry.action.id} className="flex gap-3 py-3 text-sm leading-6"><span className="font-black">{actionIndex + 1}.</span><span className="min-w-0 flex-1 break-words">{actionDescription(entry.action)}{entry.status ? <strong className={`mt-1 block text-xs ${entry.status === "done" ? "text-emerald-800" : "text-red-700"}`}>{entry.status === "done" ? "Đã xong" : "Chưa thực hiện"}: {entry.result}</strong> : null}</span></li>)}
                      </ol>
                      {item.prepared.length > 1 && item.prepared.some((entry) => !entry.status) ? <p className="mt-3 text-xs leading-5 text-amber-900">Các bước chạy lần lượt. Bước đã xong vẫn được giữ nếu bước sau gặp lỗi.</p> : null}
                      {executing === index && executingStep !== null ? <p role="status" className="mt-3 text-xs font-bold text-amber-950">Đang thực hiện bước {executingStep}/{item.prepared.length}…</p> : null}
                      {item.prepared.some((entry) => !entry.status) ? <div className="mt-4 flex flex-wrap gap-2">
                        <button type="button" disabled={executing !== null} onClick={() => void execute(index)} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue px-4 py-2 text-sm font-bold text-white disabled:opacity-50"><Check size={16} /> {executing === index ? "Đang thực hiện…" : item.prepared.length > 1 ? `Xác nhận ${item.prepared.length} thao tác` : item.prepared[0].action.kind === "create_invoice" ? "Xác nhận lập hóa đơn" : "Xác nhận cập nhật"}</button>
                        <button type="button" disabled={executing !== null} onClick={() => dismiss(index)} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold text-slate-700 hover:bg-amber-100"><X size={16} /> Bỏ qua</button>
                      </div> : null}
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
            {busy ? (
              <div className="flex items-center gap-2 text-sm text-slate-500">
                <RefreshCw
                  size={16}
                  className="animate-spin motion-reduce:animate-none"
                />{" "}
                Đang đọc dữ liệu và hỏi Ollama local…
              </div>
            ) : null}
            <div ref={bottomRef} />
          </div>

          {error ? (
            <p
              role="alert"
              className="mx-4 mb-3 flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 sm:mx-6"
            >
              <CircleAlert size={16} className="mt-0.5 shrink-0" /> {error}
            </p>
          ) : null}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
            className="border-t border-slate-100 bg-[#fbfcfa] p-4 sm:p-5"
          >
            <label
              htmlFor="admin-assistant-input"
              className="block text-xs font-bold text-slate-600"
            >
              Tin nhắn cho trợ lý
            </label>
            <div className="mt-2 flex items-end gap-2">
              <textarea
                id="admin-assistant-input"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void send();
                  }
                }}
                maxLength={1000}
                rows={2}
                placeholder="Ví dụ: Thêm 5 suất vào hostinger-premium"
                className="min-h-14 max-h-40 flex-1 resize-y rounded-xl border border-slate-300 bg-white px-4 py-3 text-base outline-none focus:border-blue focus:ring-2 focus:ring-blue/20"
              />
              <button
                type="submit"
                disabled={!draft.trim() || busy || executing !== null}
                aria-label="Gửi tin nhắn"
                className="grid size-12 shrink-0 place-items-center rounded-xl bg-blue text-white hover:bg-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
              >
                <ArrowUp size={20} />
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Có thể nêu nhiều việc, ngăn bằng dấu chấm phẩy; tối đa 5 thao tác
              mỗi lượt. Dùng mã HSR-… cho đơn. Không nhập thông tin cá nhân của khách.
            </p>
          </form>
        </section>

        <aside
          aria-label="Số liệu và gợi ý thao tác"
          className="space-y-4 lg:max-h-[calc(100vh-11rem)] lg:overflow-y-auto"
        >
          <div className="rounded-2xl border border-[#d7e2de] bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-black">Tình hình shop</h2>
              <button
                type="button"
                onClick={() =>
                  void refresh().catch(() =>
                    setError("Không làm mới được số liệu."),
                  )
                }
                aria-label="Làm mới số liệu"
                className="grid size-10 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <RefreshCw size={16} />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Số liệu từ kho nội bộ, cập nhật khi tải trang.
            </p>
            <dl className="mt-5 divide-y divide-slate-100">
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-sm text-slate-600">Doanh thu 30 ngày</dt>
                <dd className="text-right font-black text-blue">
                  {facts ? formatVnd(facts.revenue30DaysVnd) : "—"}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-sm text-slate-600">Đơn đã trả 30 ngày</dt>
                <dd className="font-black">{facts?.paidOrders30Days ?? "—"}</dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-sm text-slate-600">Yêu cầu chờ báo giá</dt>
                <dd className="font-black">{facts?.requests.new ?? "—"}</dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-sm text-slate-600">
                  Gói sắp hết / hết suất
                </dt>
                <dd className="font-black">{facts?.lowStock.length ?? "—"}</dd>
              </div>
            </dl>
          </div>
          <div className="rounded-2xl border border-[#d7e2de] bg-white p-5">
            <div className="flex items-center gap-2">
              <PackagePlus size={18} className="text-blue" />
              <h2 className="font-black">Lệnh nhanh theo dữ liệu</h2>
            </div>
            <div className="mt-4 space-y-2">
              {facts?.lowStock.slice(0, 3).map((item) => (
                <button
                  type="button"
                  key={item.planId}
                  onClick={() => setDraft(`Thêm 5 suất vào ${item.planId}`)}
                  className="block w-full rounded-lg border border-slate-200 px-3 py-3 text-left text-sm hover:border-blue hover:bg-blue/5"
                >
                  <strong className="block">{item.planName}</strong>
                  <span className="text-xs text-slate-500">
                    Còn {item.quantity} suất · điền lệnh thêm 5
                  </span>
                </button>
              ))}
              {facts?.pendingRequests.slice(0, 3).map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() =>
                    setDraft(`Lập hóa đơn từ yêu cầu mua ${item.id}`)
                  }
                  className="block w-full rounded-lg border border-slate-200 px-3 py-3 text-left text-sm hover:border-blue hover:bg-blue/5"
                >
                  <strong className="block">{item.id}</strong>
                  <span className="text-xs text-slate-500">
                    {item.productName} · chờ lên đơn
                  </span>
                </button>
              ))}
              {facts &&
              !facts.lowStock.length &&
              !facts.pendingRequests.length ? (
                <p className="text-sm text-slate-500">
                  Chưa có gói sắp hết hoặc yêu cầu mua chờ xử lý.
                </p>
              ) : null}
            </div>
          </div>
          <p className="px-1 text-xs leading-5 text-slate-500">
            Danh mục và giá có ngày xác minh riêng. Trợ lý không tự thay giá,
            hủy đơn hay đánh dấu đã thanh toán.
          </p>
        </aside>
      </main>
    </div>
  );
}

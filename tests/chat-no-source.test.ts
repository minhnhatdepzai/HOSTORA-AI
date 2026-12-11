import { expect, test, vi } from "vitest";

vi.mock("@/lib/rag", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/rag")>(),
  retrieveDetailed: vi.fn().mockResolvedValue({
    documents: [], mode: "hybrid", reason: "no-relevant-source",
  }),
}));
vi.mock("@/lib/ollama", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/ollama")>(),
  streamChat: vi.fn(),
}));

import { POST } from "@/app/api/ai/chat/route";
import { streamChat } from "@/lib/ollama";

test("không giao câu hỏi thiếu mọi nguồn cho model tự suy đoán", async () => {
  const response = await POST(new Request("http://127.0.0.1:3000/api/ai/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      messages: [{ role: "user", content: "Phương pháp tối ưu Lighthouse thế hệ mới của HOSTORA là gì?" }],
    }),
  }));

  expect(response.status).toBe(200);
  expect(await response.text()).toContain("chưa có thông tin đã xác minh");
  expect(streamChat).not.toHaveBeenCalled();
});

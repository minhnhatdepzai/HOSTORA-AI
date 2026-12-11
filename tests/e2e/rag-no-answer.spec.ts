import { expect, test } from "@playwright/test";
import hardCases from "@/data/rag-eval-hard.json" with { type: "json" };
import noAnswerCases from "@/data/rag-eval-no-answer.json" with { type: "json" };

const appUrl = process.env.HOSTORA_E2E_BASE_URL ?? "http://127.0.0.1:3000";

test("RAG local từ chối nguồn không liên quan và vẫn tìm đúng nguồn hosting", async ({ request }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "Chỉ cần một lượt kiểm endpoint local");
  test.setTimeout(240_000);

  for (const item of noAnswerCases) {
    const response = await request.post(`${appUrl}/api/ai/retrieval`, {
      data: { query: item.query, limit: 5 },
    });
    expect(response.status()).toBe(200);
    const body = await response.json() as {
      mode: string; reason: string | null; documents: Array<{ id: string; semanticScore: number; lexicalScore: number }>;
    };
    expect(body.mode).toBe("hybrid");
    expect(body.reason, `${item.query}: ${JSON.stringify(body.documents.map(({ id, semanticScore, lexicalScore }) => ({ id, semanticScore, lexicalScore })))}`).toBe("no-relevant-source");
    expect(body.documents, item.query).toEqual([]);
  }

  const misses: string[] = [];
  for (const item of hardCases) {
    const response = await request.post(`${appUrl}/api/ai/retrieval`, {
      data: { query: item.query, limit: 5 },
    });
    expect(response.status()).toBe(200);
    const result = await response.json() as { mode: string; documents: Array<{ id: string }> };
    expect(result.mode).toBe("hybrid");
    if (!result.documents.some((doc) => item.expectedIds.includes(doc.id)))
      misses.push(item.query);
  }
  await testInfo.attach("rag-hard-results.json", {
    body: JSON.stringify({ cases: hardCases.length, hits: hardCases.length - misses.length, misses }, null, 2),
    contentType: "application/json",
  });
  console.info(`RAG live: no-answer ${noAnswerCases.length}/${noAnswerCases.length}; hard Recall@5 ${hardCases.length - misses.length}/${hardCases.length}`);
  expect(hardCases.length - misses.length, `Các câu thiếu nguồn đúng: ${misses.join(" | ")}`)
    .toBeGreaterThanOrEqual(Math.ceil(hardCases.length * 0.8));
});

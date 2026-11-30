# HOSTORA AI Fieldnotes

Trang học tĩnh tiếng Việt cho người mới và ôn phỏng vấn Junior–Middle full-stack + AI.

- Trang học: https://minhnhatdepzai.github.io/HOSTORA-AI/ai-guide/
- Sơ đồ tổng: https://minhnhatdepzai.github.io/HOSTORA-AI/ai-guide/full-flow.html
- Snapshot source: `248f847fbdb9c3f1a93ebaa4af88093b8724b663` (30/11/2026).

## Nội dung

12 bài nền tảng, từ frontend/API/database đến token/context, RAG ingestion và truy xuất, citation, giá/giao dịch, graph và observability. 8 luồng có 48 bước với đầu vào, xử lý, đầu ra và lý do; có chạy chậm, tạm dừng, chuyển bước và reduced motion. Một sơ đồ chung 29 thành phần/29 liên kết có source ghim commit, zoom, sáng/tối, chuyển động và export PNG/SVG.

Ba lab mô phỏng RRF/lexical fallback, hai node LangGraph Studio với năm tình huống, và các loại observation Langfuse. 48 câu phỏng vấn thuộc sáu nhóm có gợi ý trả lời, hỏi sâu, lỗi dễ nói sai, tìm không dấu, lưu tiến độ local, đồng hồ 90 giây, sáu câu kiểm tra và in/PDF.

Tất cả dữ liệu tình huống, điểm, tiền và thời gian trong lab đều synthetic. Trang không gọi AI, backend giao dịch, Langfuse hoặc dịch vụ bên ngoài; không cần API key. Có thể tải thư mục và mở `index.html` trực tiếp. Không có JavaScript vẫn đọc được 12 bài và SVG.

## Ranh giới source đã kiểm

- Chat điều phối trực tiếp với RAG/Ollama, không phải LangGraph. Kho chính có 36 tài liệu và index embedding 2.560 chiều; weighted RRF 0,65/0,35 với k=60, authority và diversification. Toàn bộ tài liệu hiện đều có thứ hạng, kể cả BM25=0. Gate trong lab là đề xuất chưa triển khai vào backend.
- Nguồn riêng U theo customer: chunk 1.200 ký tự, stride 1.000, BM25>0. Không cho nguồn khách ghi đè catalog thương mại.
- Graph Studio: START → write_copy → recommend_hosting → END. Audit, repair một lượt và fallback nằm bên trong write_copy. Không cấu hình checkpointer. Exception khác LocalAiError có thể trả 503.
- Langfuse đã có instrumentation và run/funnel/feedback metadata khi đủ cấu hình. Capture run diễn ra sau workflow; latency_ms là metadata, không phải span bao trọn model call. Chưa có bằng chứng export tới project thật hoặc đầy đủ child generation/retrieval spans trong lát cắt đã đọc.
- Xếp hạng, tính giá, invoice, thanh toán và kho là logic tất định. Null không phải miễn phí. Source có checkout và giao dịch, khác mô tả lịch sử chỉ dẫn ra nhà cung cấp.
- Source/default model, benchmark lịch sử và runtime đang phục vụ là các loại bằng chứng khác nhau. Trang không xác nhận model thực tế của một server chỉ từ tên trong cấu hình.

## Xem local và xuất bản

```sh
python3 -m http.server 4312 --directory docs/ai-guide
```

Mở http://localhost:4312. Workflow `.github/workflows/pages.yml` giữ báo cáo hiện có ở `/`, thêm guide ở `/ai-guide/`. `package-public.mjs` dùng danh sách cho phép chính xác bảy asset; bổ sung version.json có commit/hash/bytes và `.nojekyll`. Không đóng gói README, candidate, receipt, source backend, model hoặc database. `deploy-pages.mjs` deploy chính artifact ID từ bước upload qua Pages API/OIDC.

Candidate `full-flow.architecture.json` là bản có thể sửa; HTML do Archify sinh kèm provenance. Receipt và bằng chứng browser giữ local trong `output/playwright/ai-guide/`, không đưa vào gói công khai. Giữ nguyên file HTML/SVG do renderer xuất, không chỉnh whitespace làm mất liên kết provenance.

## Kiểm chứng

Bằng chứng chi tiết được ghi trong `output/playwright/ai-guide/`: kiểm 48 bước, các lab, câu hỏi/progress, timer/quiz, print/PDF, file:// và không-JS; layout 320/390/768/1024/1440px; screenshot desktop/mobile. Sơ đồ qua validate/deliver/check/browser-check và đã kiểm ảnh render. Kiểm public sau deploy bằng manifest, hash từng asset và báo cáo gốc.

Các lệnh bắt buộc của repo đã chạy tuần tự: typecheck, lint, 371 tests, build và ai:check. Build lần đầu bị chặn bởi SecurityFatalError của Next.js; chạy lại nguyên lệnh thành công. Không thay dependency để hoàn thành guide; ai:check là smoke local, không phải benchmark chất lượng model mới. Đây là kiểm trang học trong browser, không phải kiểm APK Android.

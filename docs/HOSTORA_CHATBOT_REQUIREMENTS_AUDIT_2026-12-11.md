# Đối chiếu checklist chatbot doanh nghiệp với HOSTORA

Ngày kiểm tra: 11/12/2026. Phạm vi: source hiện tại của web, admin, dữ liệu và
training trong checkout `main`; luồng web/admin được chạy trên cơ sở dữ liệu
kiểm thử cách ly. “Có” nghĩa là tìm được luồng
thực thi; “Một phần” nghĩa là chỉ có một phần nghiệp vụ hoặc dữ liệu; “Chưa
có” nghĩa là chưa tìm thấy triển khai tương ứng trong repo. Kết quả không xác
nhận dữ liệu kinh doanh ngoài repo hoặc tích hợp bên thứ ba đang hoạt động.

Checklist được hiểu theo HOSTORA: dịch vụ là hosting, domain, hạ tầng và Xưởng
website; chuyên viên là nhân viên hỗ trợ/kỹ thuật; đặt lịch là lịch tư vấn;
an toàn chuyên môn là không hứa sai giá, khả năng chịu tải, tên miền hoặc kết
quả SEO.

## 1. Kiến thức doanh nghiệp

| Yêu cầu HOSTORA | Mức độ | Bằng chứng và giới hạn |
| --- | --- | --- |
| Danh mục dịch vụ/sản phẩm, công dụng và đối tượng phù hợp | Có | [Danh mục sản phẩm](../data/product-catalog.ts), [gói hosting](../data/hosting-catalog.ts), CMS [catalog store](../lib/admin/catalog-store.ts) và giao diện [quản lý dịch vụ](../components/admin-service-manager.tsx). |
| Giá niêm yết, giá ưu đãi, gia hạn | Một phần | Có snapshot nguồn/ngày xác minh trong catalog và báo giá tất định ở [pricing](../lib/pricing.ts); dữ liệu seed đang ghi ngày 23–27/10/2026 nên cần xác minh lại trước khi báo khách ngày 11/12/2026. Chưa đồng bộ giá nhà cung cấp theo thời gian thực, chưa có giá theo chi nhánh. Một số giá gia hạn là `null`. |
| Voucher/ưu đãi có thời hạn | Một phần | Có voucher tài khoản và kiểm hạn khi [tạo yêu cầu mua](../app/api/payments/requests/route.ts); trợ lý admin chưa được cấp bộ dữ kiện khuyến mãi đầy đủ, không thấy CMS chính sách chiến dịch/combo. |
| Chính sách hủy, hoàn tiền, bảo hành, đặt cọc | Một phần | Có luồng hủy/hoàn tiền và [đặc tả thanh toán](PAYMENTS_SPEC.md); chưa thấy bộ chính sách doanh nghiệp đã duyệt, có phiên bản, làm nguồn riêng cho AI. |
| Kiến thức ngành, FAQ | Một phần | [Knowledge base](../data/knowledge.json), [RAG index](../data/rag-index.json) và [retriever](../lib/rag.ts) phục vụ hosting/SEO; FAQ hiện có trên web. Nội dung là snapshot kỹ thuật/nhà cung cấp, chưa là tài liệu vận hành HOSTORA được quản lý qua CMS. |
| Hồ sơ thương hiệu, kênh liên hệ, nhân sự phụ trách, SOP và giới hạn tư vấn | Một phần | Có trang giới thiệu, tài khoản owner/operator và [prompt admin](../data/admin-assistant-prompt.json). Chưa thấy hồ sơ thương hiệu, danh bạ kỹ thuật, giờ hỗ trợ, SOP và chính sách tư vấn được cấu trúc thành knowledge có chủ sở hữu/phê duyệt. |

## 2. Kịch bản tư vấn và bán hàng

| Nhóm kịch bản | Mức độ | Bằng chứng và giới hạn |
| --- | --- | --- |
| Chào hỏi, hỏi nhu cầu, chọn và so sánh gói, báo giá | Một phần | Wizard, [chat memory](../lib/chat-memory.ts), [recommendation](../lib/recommendation.ts) và [chat checkout](../lib/chat-checkout.ts) có luồng chọn gói và giá theo catalog. Chưa có playbook được doanh nghiệp phê duyệt cho từng phân khúc. |
| Xử lý từ chối, so sánh phản biện, upsell/cross-sell | Một phần | Có câu trả lời dẫn đường trong [chat guardrails](../lib/chat-guardrails.ts) và gói thay thế; không thấy kịch bản xử lý từng lý do từ chối, đề xuất bổ sung theo quyền lợi/rủi ro được đánh giá riêng. |
| Chốt mua, theo dõi khách chưa chốt, tái bán/giữ chân | Một phần | Chat có nhận ý định chốt và tạo checkout; voucher có thể tặng sau mua. Chưa có lịch follow-up, nuôi dưỡng lead hoặc tái bán được điều phối tự động. |
| Khiếu nại, khách khó tính, chuyển nhân viên | Một phần | Có [support inbox](../app/api/admin/support/route.ts), hội thoại được gắn trạng thái và [escalation](../lib/ai-escalation.ts); chưa có playbook phản hồi, SLA và phân công người xử lý theo chuyên môn. |

## 3. Phong cách và hành vi AI

| Nhóm | Mức độ | Bằng chứng và giới hạn |
| --- | --- | --- |
| Tiếng Việt, độ dài theo câu hỏi, output có cấu trúc | Có | [Prompt admin](../data/admin-assistant-prompt.json), schema Zod ở [route admin](../app/api/admin/assistant/route.ts), 800 token đầu ra riêng cho trợ lý admin. |
| Ngữ cảnh, hồ sơ và câu hỏi tiếp theo | Một phần | [Chat memory](../lib/chat-memory.ts) giữ dữ kiện có giới hạn; [customer purchase chat](../lib/customer-purchase-chat.ts) đọc hồ sơ đúng tài khoản; [lead API](../app/api/ai/lead/route.ts) gợi ý câu hỏi tiếp theo. Chưa có hồ sơ sở thích/brand voice riêng cho từng nhóm khách. |
| Đồng cảm, xưng hô, emoji, thuyết phục không gây áp lực | Một phần | Có cách diễn đạt tiếng Việt và vài guardrail không ép mua; chưa có quy chuẩn giọng HOSTORA hay bộ đo tuân thủ phong cách, cảm xúc, xưng hô. |
| Không bịa, từ chối đúng, nhất quán nhiều lượt | Một phần | Giá/quyết định số học lấy từ code, nguồn có ngày, prompt yêu cầu không bịa; citation được lọc. [RAG](../lib/rag.ts) nay lọc ứng viên không đủ điểm và có ngưỡng no-answer; [chat khách](../app/api/ai/chat/route.ts) dừng trước model khi không có nguồn, sản phẩm hoặc dữ liệu tài khoản phù hợp. Ngưỡng được đo trên tập nhỏ, chưa bảo đảm mọi câu hỏi hoặc nguồn mâu thuẫn. |

## 4. Nhận diện và phân loại khách hàng

| Nhóm | Mức độ | Bằng chứng và giới hạn |
| --- | --- | --- |
| Ý định mua, nhu cầu hosting, ngân sách, dịch vụ quan tâm | Một phần | [Chat checkout](../lib/chat-checkout.ts), [chat memory](../lib/chat-memory.ts) và form yêu cầu mua có trích nhu cầu; nhiều nhánh là luật/regex, chưa có bộ nhãn intent đầy đủ. |
| Phân khúc lead, gợi ý tin nhắn kế tiếp | Một phần | [Lead API](../app/api/ai/lead/route.ts) trả bốn phân khúc và câu hỏi còn thiếu; chưa có điểm lead hoặc Hot/Warm/Cold đã hiệu chuẩn theo chuyển đổi. |
| Lịch sử và hành trình khách | Một phần | Có tài khoản, đơn, chat history, AI conversation và [analytics funnel](../app/api/analytics/funnel/route.ts); chưa có timeline CRM hợp nhất theo khách/kênh với quy tắc đồng ý sử dụng. |
| Sentiment, lý do từ chối, dự báo rời bỏ, phân loại spam | Chưa có | Chưa thấy model/nhãn và chỉ số đánh giá riêng; rate limit chống lạm dụng không tương đương phân loại spam. |
| Tóm tắt hội thoại và next best action theo khách | Một phần | Admin có câu trả lời ưu tiên từ dữ liệu shop và lead API gợi ý tin tiếp; chưa có summary/tác vụ kế tiếp được lưu có người phụ trách và hạn xử lý. |

## 5. Hành động của AI agent

| Nhóm hành động | Mức độ | Bằng chứng và giới hạn |
| --- | --- | --- |
| Tra giá, sản phẩm, tồn kho, đơn, doanh thu và yêu cầu chờ | Có | [Admin facts](../lib/admin/assistant.ts) lấy trực tiếp từ store; [answer formatter](../lib/admin/assistant-answers.ts) liệt kê sản phẩm, hết/sắp hết và yêu cầu mua. |
| Tăng/đặt tồn kho, tạo hóa đơn, đổi trạng thái sản phẩm, xử lý yêu cầu hủy | Có | [Route lập kế hoạch](../app/api/admin/assistant/route.ts) nhận tối đa năm thao tác; [execute](../app/api/admin/assistant/execute/route.ts) kiểm phiên, token, giá/trạng thái hiện tại trước khi ghi. |
| Tạo/cập nhật lead, gắn tag, giao việc | Một phần | Form mua tạo yêu cầu và admin xem/chuyển trạng thái; AI chưa có tool CRM để sửa hồ sơ, tag hoặc tạo task giao nhân viên. |
| Kiểm lịch trống, đặt/đổi/hủy lịch tư vấn, nhắc lịch | Một phần | Yêu cầu mua lưu `consultationAt` do khách chọn; chưa có kiểm tra lịch trống, calendar, đổi/hủy lịch và reminder. |
| Kiểm thanh toán, báo cáo, chuyển giao nhân viên | Một phần | Có trạng thái đơn, dashboard và AI escalation cho admin; chưa có bộ định tuyến phân công người phụ trách/tác vụ tự động. |
| Tự chạy theo lệnh và hoàn tác | Một phần | Lệnh rõ ràng có thể tự thực hiện nếu bật chế độ; nhật ký và [revert API](../app/api/admin/activity/[id]/revert/route.ts) hỗ trợ các thay đổi nội bộ đủ điều kiện. Email đã gửi, đối soát và hoàn tiền qua cổng không thể thu hồi bằng nút hoàn tác; các thao tác này được đánh dấu không đảo ngược. |

## 6. Tự động hóa vòng đời khách hàng

| Nhóm | Mức độ | Bằng chứng và giới hạn |
| --- | --- | --- |
| Email xác nhận mua, hóa đơn, trạng thái thanh toán và cảnh báo cần người hỗ trợ | Có | [Email workflow](../lib/payments/email.ts) được gọi từ route mua/thanh toán và AI escalation. |
| Voucher sau mua | Một phần | Có voucher theo điều kiện hóa đơn; chưa có chương trình loyalty/nhóm khách có quản trị chiến dịch. |
| Welcome, lead nurturing, follow-up chưa chốt, tái kích hoạt | Chưa có | Không thấy scheduler/workflow chăm sóc marketing có consent và trạng thái gửi. |
| Nhắc lịch, no-show, hậu dịch vụ, đánh giá, sinh nhật, mua lại | Chưa có | Chưa có lịch hẹn thực, nguồn ngày sinh/đồng ý, hoặc workflow tương ứng. |
| Tiếp nhận và theo dõi khiếu nại | Một phần | Có support case và admin reply; chưa có SLA, escalation theo cấp hoặc automation xử lý vòng đời khiếu nại. |

## 7. Kiểm soát và quản trị AI

| Nhóm | Mức độ | Bằng chứng và giới hạn |
| --- | --- | --- |
| Riêng tư, ẩn PII trước model/training | Một phần | [Admin facts](../lib/admin/assistant.ts) không đưa trường liên hệ vào model, có che email/số điện thoại trong tin nhắn; dữ liệu training admin hiện là synthetic. Tin nhắn tự do vẫn có thể chứa tên hoặc PII ngoài mẫu nhận diện, nên chưa thể khẳng định đã ẩn hết PII trước Ollama. |
| Xác thực/quyền truy cập và chặn prompt injection | Một phần | Có session owner/operator, same-origin, signed action và chỉ dẫn coi nguồn là dữ liệu không tin cậy; quyền operator còn thô, chưa tách từng loại nghiệp vụ. |
| Người kiểm tra, escalation và audit log | Có | Lệnh ghi phải qua kiểm tra điều kiện hiện hành; chat hỗ trợ chuyển admin; [activity log](../lib/admin/activity.ts) ghi actor và khả năng hoàn tác. |
| Kiểm đúng giá/quy tắc nghiệp vụ | Có | [Pricing](../lib/pricing.ts), [recommendation](../lib/recommendation.ts), store và Zod kiểm dữ kiện; model không được thay công thức. |
| Phiên bản kiến thức và thời hạn lưu dữ liệu | Một phần | Catalog có ngày xác minh và nhật ký đổi; RAG index đối chiếu nội dung nguồn. Chưa thấy workflow duyệt/rollback knowledge riêng; yêu cầu mua xóa sau 90 ngày và người dùng có thể xóa chat, nhưng chưa có chính sách retention thống nhất cho toàn bộ AI conversation. |
| An toàn tư vấn kỹ thuật/thương mại | Một phần | Có guardrail không hứa giá/khả năng tên miền hoặc kết quả không được xác minh; cần bộ tình huống chuẩn được người phụ trách HOSTORA phê duyệt. |

## 8–10. Đánh giá, giải pháp và tài liệu đầu vào

| Nhóm | Mức độ | Bằng chứng và giới hạn |
| --- | --- | --- |
| Độ chính xác RAG và câu trả lời | Một phần | Có [tập truy xuất](../data/rag-eval.json), [tập khó](../data/rag-eval-hard.json), [8 câu không có đáp án](../data/rag-eval-no-answer.json), evaluator live và test production endpoint; chưa có bộ hội thoại thật có quyền sử dụng, nhãn nguồn mâu thuẫn đủ rộng hoặc phép đo end-to-end cho mọi câu trả lời. |
| Độ đúng intent, thao tác, an toàn và latency | Một phần | [Admin evaluator](../training/evaluate_admin_assistant.py) tách schema, thao tác, ý trả lời, lộ PII và latency trên holdout/challenge tổng hợp; chưa chứng minh chuyển đổi hay hài lòng ở khách thật. |
| KPI sale, CSAT, tỉ lệ chuyển người, tự động hóa thành công, chi phí hội thoại | Một phần | Có analytics doanh thu, funnel, sự kiện AI và số escalated; chưa thấy dashboard/định nghĩa đầy đủ của các KPI này hay chi phí GPU cho từng cuộc trò chuyện. |
| Kiến trúc RAG, API/DB, prompt, structured output, quyền và workflow | Một phần | Các khối chính đã có; RAG business knowledge chưa có CMS, ngưỡng không đủ nguồn mới chỉ được hiệu chuẩn trên tập nhỏ; automation chăm sóc và CRM tasking chưa có. |
| Tài liệu hiện có | Một phần | Có catalog, snapshot giá, knowledge hosting, schema store, tài liệu API/thanh toán và tập eval synthetic. |
| Tài liệu cần HOSTORA cung cấp/duyệt | Chưa có | Hồ sơ/brand voice chính thức, chính sách giá/ưu đãi/hoàn tiền bản chuẩn, playbook tư vấn và xử lý từ chối, SOP hỗ trợ, quy tắc giao người, golden/negative conversations đã khử PII và được phép dùng, KPI mục tiêu. |

### Trạng thái model V7 chạy song song với kiểm tra

V7 9B QLoRA đã train 140/140 bước trên 832 mẫu synthetic, nạp lại adapter,
xuất Q8 GGUF và import vào Ollama local. Trên holdout 38 ca, thao tác đúng
32/38 so với 29/38 của baseline, câu trả lời đủ ý 37/38 ở cả hai. Trên
challenge 11 ca, V7 đúng thao tác 11/11 nhưng chỉ đủ ý 4/11, so với 8/11
thao tác và 8/11 đủ ý của baseline chạy lại. Cổng review ghi
`candidate_rejected`; model admin đang phục vụ vẫn là baseline 9B. Đây là
đánh giá model-only bằng dữ liệu synthetic, chưa chứng minh chất lượng trên
hội thoại thật. Xem [training README](../training/README.md) và
[báo cáo V7](../training/reports/admin-assistant-v7-evaluation-2026-12-11.json).
`promotion.json` cùng weight là artifact local, không commit. Baseline challenge
từng đo 9/11 thao tác, 7/11 đủ ý; kết quả lặp lại
dao động vì cấu hình lấy mẫu chưa cố định seed.
Một nhóm nhãn training về doanh số chỉ yêu cầu model “đọc facts” thay vì
trả số đơn và doanh thu cụ thể; cần sửa ở phiên dữ liệu mới trước khi train tiếp.

### Cải thiện đã kiểm bằng dữ liệu cách ly

- Trợ lý admin trả số đơn và doanh thu theo mã sản phẩm từ SQLite, tách lũy kế
  và 30 ngày theo ngày tạo hóa đơn; hóa đơn chưa trả và đã hoàn tiền không tính.
  Câu hỏi tổng quan liệt kê tối đa 12 nhóm đơn đã ghi nhận. Bản xem trước lệnh
  nhiều thao tác ghi rõ từng mã, số lượng và thứ tự trước khi thực hiện.
- Truy xuất local loại tài liệu thiếu tín hiệu, sửa mở rộng nhầm “số điện
  thoại” thành nội dung responsive, và không đưa nguồn không liên quan vào chat
  khách khi không còn dữ liệu có căn cứ. Trên production endpoint cách ly với
  `qwen3-embedding:4b`, 8/8 câu không có đáp án trả rỗng và 25/25 câu khó có
  nguồn đúng trong top 5. Đây là tập nhãn nhỏ; chưa phải tỷ lệ hallucination
  trên mọi hội thoại thật.
- Next và eslint-config-next đã lên 16.5.1. Kiểm tra cấu trúc model local đã
  chạy qua với `qwen3.5:9b-q8_0`; lượt nạp đầu tốn khoảng 28 giây. Giữ V7 ở
  trạng thái bị từ chối cho tới khi chất lượng câu trả lời vượt baseline.

## Thứ tự bổ sung hợp lý

1. Chốt nguồn sự thật có chủ sở hữu cho giá, ưu đãi, chính sách và SOP; thêm ngày hiệu lực/phê duyệt, rồi mới cho AI trả lời từ nguồn đó.
2. Mở rộng bộ nhãn truy xuất “không có nguồn phù hợp”, đặc biệt mã gói chính xác và phiên bản nguồn mâu thuẫn; đo lại sau mỗi lần đổi embedding hoặc index.
3. Viết playbook HOSTORA và điều kiện chuyển nhân viên; mở rộng CRM task/nhắc việc dựa trên trạng thái đơn và sự đồng ý của khách.
4. Chỉ fine-tune cách diễn đạt, nhận diện ý định và thao tác khi có golden/negative cases đã được duyệt. Giá, tồn kho, khuyến mãi và tình trạng đơn tiếp tục lấy từ database/API.

Đây là kiểm tra sự hiện diện và phạm vi code. Điểm chất lượng model/runtime được báo riêng theo train → reload → holdout/challenge → route phục vụ.

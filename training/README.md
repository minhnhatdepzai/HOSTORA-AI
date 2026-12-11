# HOSTORA local chatbot LoRA

Module này train cách tư vấn tiếng Việt cho `/api/ai/chat`; không train giá,
khuyến mại, availability hay dữ liệu khách hàng. Chi tiết nguồn, kết quả và
giới hạn ở [`docs/CHATBOT_FINETUNING.md`](../docs/CHATBOT_FINETUNING.md).

Đợt `chatbot-v8` mở rộng v7 lên 737 mẫu train và 151 holdout, tập trung vào
nguồn riêng, citation `U`, xung đột nguồn, prompt injection, sửa thông tin cũ
và không lộ quy tắc nội bộ. Script chạy nền là
`scripts/start-chatbot-v8-finetune.sh`; watchdog GPU ghi tải/nhiệt độ và dừng
khi vượt ngưỡng an toàn. Bộ nhớ hội thoại ở runtime là
logic tất định trong `lib/chat-memory.ts`, không phải lời hứa nhớ vô hạn của
trọng số model. Luôn đánh giá candidate với holdout và ca sửa ý định trước khi
đưa vào runtime.

Kết quả v8 hiện tại: 151/151 HTTP/schema, 151/151 plain-language, không bịa số,
đủ bước tiếp theo và helpful shape; route đúng 130/151 (86,09%). Trên 18 ca
paraphrase mới, route đúng 10/18 (55,56%). Vì gate route chưa đạt,
`training/output-chatbot-v8/promotion.json` giữ trạng thái `candidate` và
runtime không tự chuyển sang v8. Loss 0,3587 và GPU tối đa 9,97 GB chỉ là số
đo huấn luyện, không phải điểm chất lượng tư vấn.

Model base là `unsloth/Qwen3.5-4B` (Apache-2.0 theo model card), BF16 LoRA.
RTX 5060 Ti 16 GB đã chạy v2 với 114 ví dụ, 87 optimizer step và 9,22 GB VRAM
đỉnh. Artifact adapter, GGUF và eval bị Git ignore. `train_smoke.py` trước đó
chỉ xác nhận load/backprop/save; không phải bằng chứng chất lượng.

```bash
uv sync --project training
training/.venv/bin/python training/build_chat_dataset.py
# Giải phóng VRAM model Ollama trước bước này.
HOSTORA_TRAIN_OUTPUT=output-chatbot-v2 training/.venv/bin/python training/train_chatbot.py
HOSTORA_TRAIN_OUTPUT=output-chatbot-v2 training/.venv/bin/python training/export_chatbot.py
node training/evaluate_chatbot.mjs holdout 12
node training/evaluate_chatbot.mjs challenge 6 challenge_cases.jsonl
```

Việc import GGUF vào Ollama dùng `training/Modelfile.chatbot-v2`; xem README
chính và tài liệu fine-tuning trước khi thay model đang phục vụ. Khi chạy
`evaluate_chatbot.mjs`, endpoint app phải mở ở `127.0.0.1:3000`. Không lấy
HTTP 200, loss train hoặc citation ID hợp lệ làm bằng chứng câu trả lời đúng.

## Trợ lý vận hành admin

`/admin/assistant` dùng prompt riêng trong `data/admin-assistant-prompt.json`,
Ollama loopback và dữ liệu quản trị đã ẩn liên hệ. Bộ train tổng hợp chỉ dạy
phân tích dữ kiện, hiểu lệnh có mã rõ ràng và trả JSON thao tác; không chứa
thông tin khách, giá đang bán hoặc quyết định thanh toán. API vẫn kiểm tra loại
lệnh, số lượng, mã và trạng thái cơ sở dữ liệu trước mọi thay đổi.

Vòng v1 có 140 ca train và 29 ca holdout: model 9B đang dùng đúng 25/29 thao
tác, model 4B LoRA chỉ đúng 19/29 nên không được chuyển sang runtime. Vòng v2
có 302 ca train, tăng ca phủ định, thiếu thông tin và nhiều việc trong một tin;
29 ca holdout được giữ nguyên byte. V2 đạt 23/29, vẫn dưới 9B (25/29), nên
`promotion.json` giữ `candidate` và `automatic_promotion: false`. Trên 14 ca
challenge mới, cả 9B và v2 đều đúng 11/14 thao tác; lỗi không trùng nhau. Các
điểm này đo trên dữ liệu tổng hợp, chưa đo chất lượng vận hành với khách thật.
Lệnh kho đơn có cú pháp và mã gói rõ ràng đi qua bộ phân tích tất định trong API
để giảm phụ thuộc vào việc model có lập action hay không; lệnh ghép vẫn cần
model và chỉ tự chạy khi mọi bước được đối chiếu với câu admin gửi.

Vòng v3 dùng 365 mẫu train, 38 holdout và 10 challenge độc lập. Adapter 4B
đúng 33/38 thao tác so với 28/38 của 9B, nhưng chỉ đủ ý trả lời 35/38 so với
37/38; challenge v3 là 9/10 thao tác và 7/10 ý so với 5/10 và 9/10 của 9B.
Vòng v4 tăng lên 509 mẫu train với tình huống phân tích có sản phẩm, yêu cầu,
tồn kho và giới hạn bằng chứng tổng hợp. V4 đúng 35/38 thao tác, đủ ý 37/38
trên holdout; 9B là 28/38 và 37/38. Trên challenge v4 mới, v4 đúng 9/10 thao
tác nhưng chỉ đủ ý 6/10, trong khi 9B đúng 7/10 và đủ ý 8/10. Vì vậy
`review.json` ghi `candidate_rejected`: **runtime vẫn dùng 9B**. Cả hai tập
đánh giá là synthetic; không dùng điểm này để hứa chất lượng với khách thật.
Model 9B nạp lạnh khoảng 152 giây khi chuyển từ v4 trên GPU 16 GB và Ollama
không giữ được hai model cùng lúc, nên không bật định tuyến lai hai model.

API có chốt tất định: câu giả định, “chỉ hỏi” và “chưa thực hiện” không được
chuẩn bị/tự chạy thao tác dù model trả sai `actions`. Câu hỏi về danh mục,
tồn kho, yêu cầu chờ, doanh thu và ưu tiên thông dụng lấy dữ liệu trực tiếp từ
database; model không quyết định con số hoặc trạng thái. Các câu phân tích khác
vẫn do 9B trả lời và cần kiểm nguồn trước khi hành động.

Cả hai vòng lưu adapter, hash, GGUF, đánh
giá và `promotion.json` trong `training/output-admin-assistant-v*/` và
`training/runs/admin-assistant-v*/` (bị Git ignore).

```bash
training/.venv/bin/python training/build_admin_assistant_dataset_v2.py
training/.venv/bin/python training/evaluate_admin_assistant.py \
  --model qwen3.5:9b-q8_0 \
  --dataset training/data/admin_assistant_v2_holdout.jsonl \
  --output training/runs/admin-assistant-v2/baseline-9b.json
training/.venv/bin/python training/run_admin_assistant_finetune.py --variant v2
```

V3/v4 có bộ dữ liệu, config và Modelfile riêng. Để tái tạo v4, xây dữ liệu,
đánh giá baseline trên `admin_assistant_v4_holdout.jsonl`, chạy
`run_admin_assistant_finetune.py --variant v4`, rồi đánh giá cả baseline và
candidate trên `admin_assistant_challenge_v4.jsonl`. Chạy
`training/review_admin_assistant_v4.py` để đối chiếu hash và hai tập kết quả.
Adapter, checkpoint, GGUF, manifest và báo cáo nằm trong
`training/output-admin-assistant-v4/` và `training/runs/admin-assistant-v4/`
(Git ignore); phần trọng số FP16 trung gian có thể tái tạo từ adapter và base.

V5 tăng dữ liệu tổng hợp lên 736 ca, trong đó có snapshot nhiều sản phẩm và
yêu cầu chờ, giữ nguyên 38 ca holdout v4 (cùng SHA-256) và thêm 8 ca challenge
mới. Base `unsloth/Qwen3.5-4B` được pin ở revision
`3764fa359b9082ea5a1e4a5e3ac3aaf6e9671636`, LoRA BF16 rank 32,
batch 8, 3 epoch và ngữ cảnh train tối đa 8K. Dùng
`train_lora.py --config training/configs/admin-assistant-v5.json --probe-steps 2`
để đo VRAM trước khi train; probe không lưu adapter. Bản 9B BF16 cần khoảng
18 GiB trọng số mới trong cache và khoảng 18 GiB nữa khi merge để xuất GGUF,
vượt dung lượng trống an toàn tại thời điểm khởi chạy v5. Mức dùng VRAM đo được
phải ghi từ run thực tế, không suy ra từ batch hoặc `max_length`.

V5 chạy bằng `training/run_admin_assistant_finetune.py --variant v5`. Preflight
yêu cầu ít nhất 22 GiB trống và baseline 9B trên đúng hash holdout. Pipeline
chấm candidate trên holdout, challenge v5 và chấm 9B trên cùng challenge trước
khi ghi `promotion.json`. `review_admin_assistant_v5.py` chỉ cho trạng thái
`review_ready` khi schema, thao tác, ý trả lời, giới hạn an toàn và độ trễ qua
các cổng so sánh; trạng thái này vẫn không tự đổi model đang phục vụ.
Run v5 hoàn tất 276 bước, loss 0,1583, PyTorch reserved tối đa 11,65 GiB và
GPU tổng dùng cao nhất lấy mẫu 13.275 MiB. Trên holdout cũ, v5 đúng 36/38
thao tác và 37/38 ý trả lời so với 9B gốc 28/38 và 37/38. Trên challenge mới,
v5 đúng 7/8 thao tác nhưng chỉ 4/8 ý trả lời so với 9B gốc 5/8 và 6/8.
Vì vậy `promotion.json` ghi `candidate_rejected`, runtime vẫn dùng 9B gốc.
Chi tiết hash và phép đo nằm ở `training/reports/admin-assistant-v5-2026-12-11.json`.

V6 thử 9B QLoRA NF4 trên đúng dữ liệu tổng hợp v5, giữ holdout/challenge và
runtime 9B gốc làm baseline. Base `unsloth/Qwen3.5-9B` được pin ở revision
`005429cee5cb648998cf2b70eebdd83175989c9a`; adapter và output nằm riêng
trong `output-admin-assistant-v6-9b/`. Probe hai bước ở batch 4/8/12 đo đỉnh
GPU tổng lần lượt 11.628/12.649/14.302 MiB trên GPU 16.311 MiB. Cấu hình
train là batch 12, accumulation 1, rank 32, hai epoch, tối đa 8K token.
PyTorch reserved của probe batch 12 là 12,87 GiB. Các phép đo này chỉ xác nhận
khả năng chạy probe; chưa phải kết quả chất lượng của checkpoint hoàn chỉnh.

```bash
HF_HUB_OFFLINE=1 training/.venv/bin/python training/train_lora.py \
  --config training/configs/admin-assistant-v6-9b.json --probe-steps 2
HF_HUB_OFFLINE=1 training/.venv/bin/python training/run_admin_assistant_finetune.py \
  --variant v6-9b
```

Pipeline v6 chỉ chạy khi baseline 9B cùng SHA-256 của holdout đã có trong
`runs/admin-assistant-v6-9b/baseline-9b.json`. Export nạp lại adapter bằng
đúng snapshot base đã pin, rồi tạo Modelfile trong thư mục run theo đường dẫn
GGUF thực tế. Đánh giá model-only trên cả holdout và challenge, không tự đổi
model ở route admin.

Structured output của trợ lý admin cho phép tối đa 800 token đầu ra để trả lời
danh sách dài mà không làm thay đổi giới hạn của các tính năng AI còn lại.

V6 đã hoàn tất 124 bước trên GPU 16 GiB, loss 0,2749 và VRAM đỉnh 13,4 GiB.
Trên holdout 38 ca, candidate đúng 32/38 thao tác (9B gốc 28/38), nhưng chỉ
đủ ý 36/38 (9B gốc 37/38). Trên challenge 8 ca, candidate đúng 8/8 thao tác
nhưng đủ ý 6/8 (9B gốc 7/8). Vì điểm trả lời giảm trên cả hai tập,
training/output-admin-assistant-v6-9b/promotion.json ghi candidate_rejected;
route admin tiếp tục dùng 9B gốc. Lỗi thấy rõ: câu trả lời danh mục bỏ sót một
yêu cầu mua đang chờ; một câu trả lời thao tác ghép không nêu mã từng bước. Một
ca ưu tiên khác dùng fixture tồn kho mâu thuẫn (12 suất nhưng lại được gắn dưới
ngưỡng 5), nên kết quả của riêng ca đó cần đọc kèm lỗi dữ liệu đánh giá. Báo
cáo và danh sách ca lỗi nằm ở
training/reports/admin-assistant-v6-evaluation-2026-12-11.json.

V7 mở rộng lên 832 mẫu train tổng hợp: liệt kê đủ nhiều sản phẩm/yêu cầu trong
một câu trả lời, phân biệt doanh số đã thanh toán với yêu cầu mới, và nêu rõ
mã cùng thứ tự của từng thao tác ghép. Giá, doanh thu và tồn kho thực không
được đưa vào đáp án train; model phải lấy chúng từ facts của request hiện tại.
Holdout giữ hash 66ac9e2c…8d9706 và challenge giữ hash aa2e658f…551799
(11 ca). Dataset đã qua kiểm tra trùng prompt, PII và dữ kiện thương mại động;
config 9B QLoRA vượt qua dry-run. Đợt V7 hoàn thành 140/140 bước trên 832 mẫu,
loss toàn run 0,2358; PyTorch reserved đỉnh 13,68 GiB. Adapter đã nạp lại,
GGUF Q8 đã xuất, kiểm SHA-256 và import vào Ollama local. Artifact/đánh giá ở
`training/output-admin-assistant-v7-9b/` và
`training/runs/admin-assistant-v7-9b/`; model đang phục vụ chưa được đổi.

Holdout model-only: đúng thao tác V7 32/38 so với 9B gốc 29/38, đủ ý 37/38
ở cả hai, schema và không lộ liên hệ 38/38. Challenge: V7 đúng thao tác 11/11
so với baseline chạy lại 8/11, nhưng đủ ý chỉ 4/11 so với 8/11. Trung vị
latency tương ứng là 2.101 so với 4.616 ms trên holdout, và 2.574 so với
8.228 ms trên challenge. Cả hai model dùng 800 token đầu ra. Baseline
challenge trước đó đạt 9/11 thao tác và 7/11 đủ ý; khác biệt khi chạy lại cho
thấy phép đo hiện có còn dao động ở temperature 0,15, không nên diễn giải thay
đổi một ca là cải thiện chắc chắn. V7 bỏ sót mã yêu cầu chờ, mã thao tác ghép,
số đơn/doanh thu từng sản phẩm trong các câu trả lời dài. Một nguyên nhân nằm
ngay trong `build_admin_assistant_dataset_v6.py`: các mẫu `v6-snapshot-*-sales`
đáp bằng chỉ dẫn “đọc số liệu từ facts” thay vì viết rõ số đơn và doanh thu
đã có trong facts. Sửa nhãn ở một phiên dataset mới trước khi train tiếp.
`promotion.json` ghi `candidate_rejected` vì độ đủ ý challenge giảm; giữ 9B
gốc cho route admin. Bản tóm tắt có thể commit nằm ở
`training/reports/admin-assistant-v7-evaluation-2026-12-11.json`.

Đợt sau cần sửa dữ liệu huấn luyện theo **mẫu mới**, giữ challenge hiện tại để
chấm, thêm một tập chưa thấy khác và cố định seed/temperature cho phép so sánh
ổn định. Không đưa giá, doanh thu hay tồn kho động vào trọng số model. Dấu mốc
preflight và hash nằm tại
`training/reports/admin-assistant-v7-preflight-2026-12-11.json`.

Pipeline tự giải phóng model Ollama khỏi GPU trước khi train, rồi xuất Q8,
import và chấm candidate trên cùng holdout. `promotion.json` không tự đổi model
đang phục vụ. Chỉ chọn `OLLAMA_ADMIN_ASSISTANT_MODEL` sau khi đối chiếu lỗi,
kiểm trên route admin có xác thực và thử thao tác bằng dữ liệu cách ly. Chế độ
“Tự chạy lệnh tôi gửi” trong UI mặc định tắt và chỉ thực thi lệnh rõ ràng từ
tin nhắn admin cuối cùng; email có thể được tạo khi lập hóa đơn hoặc xử lý hủy.

## Gói bàn giao fine-tuning

Source Git chứa script, config, dataset train/holdout, test và manifest. Adapter
được đưa vào GitHub Release vì hai file trọng số lớn không phù hợp với lịch sử
Git; base model, GGUF và checkpoint optimizer không được đóng gói.

```bash
pnpm package:submission
pnpm package:finetuning
pnpm release:verify
```

Mỗi ZIP có file `.sha256` bên cạnh. Fine-tuning ZIP còn có
`SHA256SUMS.txt` bên trong để kiểm tra từng file. Lệnh verify cũng đối chiếu hai
`promotion.json` trong ZIP với artifact local và chỉ chấp nhận trạng thái
`candidate`, `automatic_promotion: false`; việc đóng gói không tự đưa model vào
runtime. Người nhận cần tải base `unsloth/Qwen3.5-4B` riêng theo giấy phép và
đánh giá lại adapter trên máy đích trước khi promote.

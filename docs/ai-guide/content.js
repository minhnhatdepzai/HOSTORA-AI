window.HOSTORA_GUIDE = {
  "revision": "248f847fbdb9c3f1a93ebaa4af88093b8724b663",
  "version": "2026.11.30.1",
  "chapters": [
    {
      "title": "HOSTORA giúp người dùng làm việc gì?",
      "subtitle": "Bắt đầu từ bài toán mua và vận hành website, rồi mới nói tới AI.",
      "paragraphs": [
        "Hãy theo một chủ shop giả định: “Tôi bán đồ thủ công, muốn có website và dành khoảng 150.000đ mỗi tháng cho hosting”. Người này chưa biết khác nhau giữa tên miền, hosting, giao diện và thanh toán. HOSTORA giúp chuyển nhu cầu thành thông tin có cấu trúc, so sánh phương án có nguồn, dựng website mẫu và đi tiếp tới yêu cầu mua hoặc hỗ trợ.",
        "Hosting là nơi chạy và lưu website; tên miền là địa chỉ để truy cập; SSL giúp kết nối HTTPS. Có hosting không đồng nghĩa có một website hoàn chỉnh. Một bản demo đẹp cũng chưa chứng minh đã có cổng thanh toán, tên miền hoặc khả năng chịu tải thật.",
        "Trong source hiện tại, HOSTORA có web khách hàng, Android, web quản trị và backend dùng chung. Nó còn có checkout, hóa đơn, tồn kho và các chế độ thanh toán demo/sandbox. Không nên dùng mô tả cũ “chỉ dẫn sang website nhà cung cấp” để bỏ qua những luồng mới này.",
        "Trang bạn đang đọc chỉ là sổ tay tĩnh để học. Giá và tình huống trong phần thực hành là giả định, không phải báo giá hiện hành hay một giao dịch thật."
      ],
      "source": "README.md"
    },
    {
      "title": "Một ứng dụng full-stack hoạt động ra sao?",
      "subtitle": "Frontend → HTTP/API → backend → dữ liệu → phản hồi.",
      "paragraphs": [
        "Frontend là phần người dùng thấy: ô nhập nhu cầu, danh sách gói, nút tạo demo và trạng thái chờ. Backend là chương trình xử lý phía server: xác thực, kiểm dữ liệu, tính giá, gọi model và đọc database. API là hợp đồng trao đổi giữa hai bên, thường qua HTTP với JSON hoặc văn bản.",
        "Ở HOSTORA, Next.js Route Handler như app/api/ai/analyze/route.ts nhận Request và trả Response. Android cũng gọi backend này; việc có APK không làm model và SQLite tự chạy trong điện thoại. Một trang GitHub Pages tĩnh không thể thay server Next.js, Ollama và database.",
        "Hãy hình dung frontend là quầy tiếp khách, API là phiếu yêu cầu, backend là bộ phận xử lý, database là hồ sơ. Cửa quầy không được tự sửa số tiền trên hóa đơn. Tương tự, client không phải nguồn đáng tin để quyết định quyền xem dữ liệu hoặc trạng thái đã thanh toán.",
        "Server cần trả lỗi rõ khi input sai, thiếu đăng nhập hoặc model gián đoạn. Một HTTP 200 chỉ mô tả phản hồi HTTP; cần kiểm nội dung và thao tác người dùng thật để biết luồng đã hoàn thành."
      ],
      "source": "app/api/ai/analyze/route.ts"
    },
    {
      "title": "LLM nhận gì, sinh gì?",
      "subtitle": "Prompt, context, token và structured output bằng ví dụ cụ thể.",
      "paragraphs": [
        "LLM là mô hình sinh ngôn ngữ. Prompt là gói chỉ dẫn và nội dung đưa vào; context là thông tin model nhìn thấy trong lần gọi đó. Model không tự có quyền xem toàn bộ SQLite hoặc tài liệu của tài khoản khác. Backend chủ động chọn phần dữ liệu được phép để đưa vào prompt.",
        "Ví dụ đầu vào đã che dữ liệu: “Chỉ lấy dữ kiện khách nói. Mô tả: bán đồ thủ công, ngân sách hosting 150.000đ/tháng”. Đầu ra mong muốn là object có websiteType, monthlyBudget và các trường chưa biết là null. JSON Schema hướng model xuất đúng hình; Zod kiểm lại phía ứng dụng. JSON hợp lệ vẫn có thể chứa thông tin sai, nên code reconcileAnalysis tiếp tục đối chiếu câu gốc.",
        "Token có thể là phần từ hoặc dấu câu tùy bộ tách; không mặc định một từ tiếng Việt là một token. Source đặt num_ctx mặc định 16.384, có thể đổi qua cấu hình. Temperature thấp giảm biến thiên lấy mẫu, không bảo đảm đúng sự thật. Tên model trong source là giá trị mặc định/cấu hình, chưa chứng minh model nào đang được phục vụ ở một server cụ thể.",
        "Ollama là dịch vụ local nhận yêu cầu gọi model. Model hiểu và viết; code domain vẫn chịu trách nhiệm về giá, xếp hạng, quyền và giao dịch. Không có cloud AI fallback trong luồng đang đọc."
      ],
      "source": "lib/ollama.ts"
    },
    {
      "title": "RAG phần A: chuẩn bị kho kiến thức",
      "subtitle": "Tài liệu có nguồn → embedding → chỉ mục local; không phải fine-tuning.",
      "paragraphs": [
        "RAG nghĩa là tìm nguồn rồi bổ sung vào đầu vào model trước khi viết câu trả lời. Kho knowledge của snapshot này có 36 tài liệu đã biên soạn, với nội dung, URL, chủ đề, thẩm quyền và ngày kiểm tra. Script index-rag.mjs đưa title cùng content của từng tài liệu qua embedding và ghi data/rag-index.json.",
        "Embedding là danh sách số biểu diễn nội dung để so độ gần. Index hiện đọc được dùng qwen3-embedding:4b và vector 2.560 chiều. Chữ gốc và metadata vẫn cần giữ để đưa vào prompt và tạo citation. Vector không phải lời giải, không phải độ tin cậy và không thay thế bản nguồn.",
        "Knowledge chính không phải pipeline PDF chia 900 ký tự như fanpage-chatbot. Nguồn riêng của khách là một luồng khác: server trích xuất PDF/DOCX/text/web/ảnh, che thông tin liên hệ rồi tìm các đoạn khoảng 1.200 ký tự, bước nhảy 1.000, bằng BM25. Việc tách hai kho giúp không nhầm bằng chứng thương mại với thông tin doanh nghiệp của khách.",
        "Nạp tài liệu hoặc tạo embedding không cập nhật trọng số LLM. Fine-tuning cần dữ liệu được cấp quyền, bước optimizer, artifact có thể nạp lại và đánh giá held-out. Giá, khuyến mại và tồn kho nên được lấy từ dữ liệu hiện hành, không nhồi vào trọng số model."
      ],
      "source": "scripts/index-rag.mjs"
    },
    {
      "title": "RAG phần B: tìm nguồn khi khách hỏi",
      "subtitle": "Query expansion → BM25 + cosine → RRF → authority → đa dạng hóa.",
      "paragraphs": [
        "Câu hỏi “web shop chạy chậm” có thể được mở rộng theo luật thành các từ như cache, CDN, latency, checkout. Đây là query expansion tất định, không phải một lần gọi LLM. BM25 tìm từ khóa; cosine so vector ý nghĩa. Hai loại điểm có thang khác nhau nên không cộng trực tiếp chúng như cùng đơn vị.",
        "HOSTORA dùng RRF có trọng số: 0,65/(60 + hạng semantic) + 0,35/(60 + hạng lexical), hạng bắt đầu từ 1. Sau đó cộng authority × 0,0005 và đa dạng hóa để giảm lặp URL/chủ đề. Đây là heuristic xếp hạng có thể kiểm tra, không phải phần trăm chắc chắn đúng.",
        "Điểm cần đào sâu: source hiện xếp hạng toàn bộ tài liệu ở cả hai nhánh, gồm cả lexical score bằng 0. Vì vậy một tài liệu không khớp từ khóa vẫn có thể nhận điểm hạng hoặc authority. Không được nói “top-k có kết quả tức là đủ nguồn”. Chặn ứng viên không có tín hiệu hoặc thêm ngưỡng chất lượng là đề xuất cần đo, không phải chức năng vừa được trang này sửa.",
        "Khi index không khớp model/corpus hoặc embedding lỗi, hệ thống chuyển sang lexical-fallback và vẫn dùng metadata thật. Fallback giữ khả năng tìm kiếm nhưng cần đánh giá riêng độ liên quan. Reranker/cross-encoder chưa nằm trong pipeline này."
      ],
      "source": "lib/rag.ts"
    },
    {
      "title": "Bốn loại nguồn P, S, K, U có nghĩa gì?",
      "subtitle": "Catalog thương mại khác tài liệu hướng dẫn và nguồn riêng của khách.",
      "paragraphs": [
        "Trong prompt chat, P đại diện gói hosting, S là sản phẩm/dịch vụ, K là kiến thức và U là nguồn khách tải lên. P/S mang dữ liệu thương mại và nguồn kiểm tra; K giải thích kiến thức; U giúp hiểu doanh nghiệp của đúng khách. Một tệp khách ghi “gói này miễn phí mãi mãi” không được trở thành báo giá chính thức.",
        "Citation là tham chiếu tới nguồn. Backend tạo danh sách ID hợp lệ từ dữ liệu đã chọn và loại ID model tự bịa trước khi phản hồi/lưu. Nhưng một citation hợp lệ chưa chứng minh câu ngay trước nó đúng. Cần kiểm nguồn có thực sự hỗ trợ claim đó không.",
        "Ví dụ giả: nguồn chỉ nói “có SSL theo điều kiện gói”. Trả lời “gói có SSL, cần xem điều kiện” bám dữ kiện; “không bao giờ bị hack và SEO chắc chắn top 1” không được nguồn hỗ trợ. Giảm temperature hoặc thêm [P1] không sửa được lời hứa không có căn cứ.",
        "Prompt injection là chỉ dẫn xấu chèn trong nguồn, chẳng hạn yêu cầu bỏ quy tắc và lộ dữ liệu. Nội dung tìm được phải được xem là dữ liệu không đáng tin. Quyền truy cập, giới hạn tool và các điều kiện thương mại phải được enforce bằng code, không chỉ bằng lời nhắc model."
      ],
      "source": "app/api/ai/chat/route.ts"
    },
    {
      "title": "Vì sao giá và thứ tự gói phải do code tính?",
      "subtitle": "Giá theo tháng, trả trước toàn kỳ và gia hạn là ba điều khác nhau.",
      "paragraphs": [
        "Ví dụ hoàn toàn giả: 50.000đ/tháng cho kỳ 12 tháng nghĩa là tiền hosting kỳ đầu 600.000đ, chưa tự bao gồm thuế hoặc add-on. Khách có 100.000đ/tháng nhưng chỉ trả trước được 300.000đ thì chưa đủ trả kỳ đầu. AI không được nhìn giá quy đổi rồi nói “phù hợp chắc chắn”.",
        "recommendation.ts tính eligibility theo nhu cầu bán hàng, giá ưu đãi, giá gia hạn và giới hạn trả trước. Gói có thể là eligible, over-budget, unverified hoặc unsupported. Điểm và trọng số là heuristic minh bạch, không phải benchmark tốc độ hoặc xác suất hài lòng. Số GB lưu trữ không chứng minh chịu được bao nhiêu người truy cập đồng thời.",
        "pricing.ts có thể trả total=null kèm lý do khi thiếu giá gia hạn cho kỳ cần tính. Null là thiếu bằng chứng, không phải số 0. Catalog còn cần nguồn và ngày xác minh vì dữ liệu có thể cũ; muốn báo giá hiện hành phải kiểm lại nguồn hoặc hóa đơn.",
        "LLM có thể diễn giải kết quả đã tính, nhưng không được thay tiền, thứ tự gói hoặc trạng thái tồn kho. Khi phỏng vấn, hãy nói rõ đâu là luật nghiệp vụ và đâu là phần sinh ngôn ngữ."
      ],
      "source": "lib/recommendation.ts"
    },
    {
      "title": "Chatbot thật đi theo những nhánh nào?",
      "subtitle": "Luật nghiệp vụ trước, RAG/LLM khi cần; không phải graph cho mọi lượt.",
      "paragraphs": [
        "Route chat kiểm schema, giới hạn tần suất và quyền xem hội thoại. Với tài khoản, nó nạp memory có giới hạn, lịch sử và dữ liệu hiện tại thuộc đúng khách. Một số câu như hỏi website đã tạo, đơn đã mua hoặc yêu cầu xác nhận checkout có thể được trả bằng dữ liệu/luật trực tiếp.",
        "Nhánh còn cần model lấy knowledge, nguồn riêng, plan/product liên quan rồi xây prompt. Nguồn chính thường lấy tối đa 7 trong route này, nguồn riêng tối đa 4; số lượng đó không bảo đảm chất lượng. Ollama trả NDJSON từng phần, nhưng route giữ bản nháp đến khi xong để sanitize citation trước khi gửi và lưu.",
        "Khi model không khả dụng hoặc theo tiêu chí cần người thật, hội thoại có thể được chuyển vào inbox admin. Đây là trạng thái ứng dụng trong SQLite và luật backend, không phải LangGraph interrupt. Gửi email thông báo còn phụ thuộc cấu hình và kết quả giao vận; không được suy rằng admin đã đọc.",
        "Đăng nhập, history và memory không phải cùng một thứ. Auth xác định ai đang gọi; history lưu lời nói; memory giữ dữ kiện nhu cầu; dữ liệu đơn và Studio là hồ sơ hiện hành. Chỉ dữ liệu đã kiểm quyền mới được chọn làm context."
      ],
      "source": "app/api/ai/chat/route.ts"
    },
    {
      "title": "LangGraph trong HOSTORA: hai node của Website Studio",
      "subtitle": "START → write_copy → recommend_hosting → END.",
      "paragraphs": [
        "State là dữ liệu dùng chung của một lần chạy: idea, preferences, brief, generationMode và recommendations. Node là hàm nhận state và trả cập nhật; edge nối các bước. Workflow hiện có đúng hai node đăng ký: write_copy và recommend_hosting. Node thứ hai dùng logic domain để chọn gói, không phải model tự chọn giá.",
        "Bên trong write_copy, model soạn JSON theo schema; code tìm claim không có căn cứ, có thể yêu cầu sửa một lượt, kiểm lại và audit bằng model. Nếu vẫn không đạt hoặc LocalAiError, code trả template-fallback. Các bước audit/repair nằm trong node, không phải ba node độc lập trong graph hiện tại.",
        "Nếu exception khác LocalAiError xảy ra, nó có thể đi lên route và thành 503. Không nên hứa mọi lỗi đều có fallback. Khi brief được chấp nhận, giao diện nhận local-ai; điều đó cũng chưa phải kiểm chứng độc lập mọi claim.",
        "Graph compile() hiện không cấu hình checkpointer. Khả năng checkpoint/resume của thư viện không đồng nghĩa HOSTORA đã bật nó. Lưu project ra store sau khi graph chạy xong cũng không phải checkpoint giữa hai node. Đề xuất resume phải bổ sung thiết kế lưu state, quyền sở hữu và xử lý tác dụng lặp."
      ],
      "source": "lib/site-studio-workflow.ts"
    },
    {
      "title": "Langfuse đang quan sát được phần nào?",
      "subtitle": "Có code tích hợp; phải tách cấu hình, event và trace thật.",
      "paragraphs": [
        "Langfuse là công cụ quan sát/đánh giá ứng dụng AI. Trace ghi một lần xử lý; observation ghi công việc trong đó; metadata là thông tin như model hoặc mode. SDK chỉ là thư viện. Muốn có dữ liệu cần đích Langfuse, public key, secret key, tiến trình Node được instrumentation và xác nhận sự kiện đến được hệ thống.",
        "Source hiện khởi tạo LangfuseSpanProcessor/NodeSDK khi đủ cấu hình. Các hàm captureSiteStudioRun, captureFunnelEvent và captureSiteStudioFeedback gửi observation chain/span với metadata. Run ghi generation_mode, recommendation_count, latency_ms và content_capture:false. Lỗi telemetry được bắt để không làm chức năng chính thất bại.",
        "Điểm dễ nói sai: captureSiteStudioRun được gọi sau khi workflow hoàn thành. latency_ms là metadata tổng thời gian đã đo; thời lượng của chính observation ngắn không mặc nhiên bằng thời gian model chạy. Chưa thấy child generation/retrieval span đầy đủ quanh từng lần gọi model trong lát cắt này. Chat/structured AI còn có log local về feature, model, token và latency.",
        "Không truy cập project Langfuse hoặc gửi chat thật để dựng trang này. Các trace/event ở phần thực hành là dữ liệu giả. Feedback metadata chưa tự là evaluator score, managed prompt registry hay experiment gate đã triển khai. Những khả năng đó cần tích hợp và đánh giá riêng."
      ],
      "source": "lib/ai-observability.ts"
    },
    {
      "title": "Từ “chọn gói” đến “đã thanh toán”",
      "subtitle": "Auth → quote server → invoice → callback xác thực → giao dịch SQLite.",
      "paragraphs": [
        "Chat có thể tạo ý định checkout nhưng văn bản “đã mua” không đổi trạng thái đơn. Server xác định tài khoản và gói, tính số tiền từ catalog, kiểm tồn kho và tạo hóa đơn. Cổng thanh toán/demo có luồng riêng; browser quay về trang thành công chưa đủ để coi là đã trả tiền.",
        "Trạng thái thanh toán phải được backend xác nhận theo hợp đồng của provider, số tiền, loại tiền, reference và trạng thái đơn. Trong store, xác nhận paid gắn với giao dịch và movement tồn kho; hóa đơn tạo mới không đồng nghĩa đã trừ hàng. Xử lý lặp cần idempotency để cùng sự kiện không trừ hai lần.",
        "Hoàn tiền cũng có các trạng thái yêu cầu, chờ và hoàn tất. Chỉ tới điều kiện hoàn tất mới áp khôi phục tồn tương ứng theo code; không cộng hàng mỗi khi người dùng bấm yêu cầu. Hai khách cùng mua suất cuối cần kiểm cập nhật có điều kiện trong transaction, không chỉ đọc số còn rồi sửa trên client.",
        "Các nút mô phỏng ở sổ tay không tạo hóa đơn, thanh toán, email hoặc thay dữ liệu thật. Khi phỏng vấn, hãy giải thích ranh giới “AI gợi ý hành động” và “server có thẩm quyền thực hiện giao dịch”."
      ],
      "source": "lib/payments/store.ts"
    },
    {
      "title": "Kiểm chất lượng và kể lại khi phỏng vấn",
      "subtitle": "Đo tìm nguồn, câu trả lời, nghiệp vụ và hành trình bằng các phép kiểm riêng.",
      "paragraphs": [
        "Bắt đầu bằng câu hỏi có nhãn và nguồn đúng: câu bình thường, paraphrase tiếng Việt, mã gói chính xác, không có nguồn, nguồn mâu thuẫn và nguồn thuộc tài khoản khác. So hai phương án trên cùng corpus snapshot/quyền/cutoff; giữ phần held-out chưa dùng để chỉnh.",
        "Retrieval cần Recall@k, MRR/nDCG và độ trễ. Đáp án cần correctness, faithfulness/claim, citation, từ chối khi thiếu bằng chứng và rò rỉ. Checkout cần auth, trạng thái, retry và bất biến tồn kho. Browser cần kiểm người dùng nhìn thấy gì, không chỉ API trả 200. Một test fixture xanh không chứng minh model tốt trên mọi câu.",
        "Cách nói trong 30 giây: “HOSTORA giúp người mới chuyển nhu cầu website thành phương án có nguồn. Backend kiểm quyền và dữ liệu; code tính giá/xếp hạng. Chat dùng RAG cùng Ollama local để giải thích. Website Studio dùng graph hai node với kiểm/sửa/fallback. Giao dịch và tồn kho do SQLite kiểm soát; Langfuse theo cấu hình quan sát một phần luồng.”",
        "Khi nói phần đóng góp cá nhân, chỉ nhận việc có thể chỉ tới code/PR, phép kiểm và kết quả. Không lấy benchmark cũ làm số liệu mới, không gọi checkpoint khả dụng của thư viện là tính năng đã bật, không gọi template HTML hay điều chỉnh prompt là fine-tuning."
      ],
      "source": "tests/rag.test.ts"
    }
  ],
  "flows": [
    {
      "id": "overview",
      "label": "01 · Toàn hành trình",
      "title": "Một nhu cầu website đi qua HOSTORA",
      "intro": "Theo chủ shop giả định từ mô tả nhu cầu đến kết quả; các nhánh là lược giản từ source.",
      "steps": [
        {
          "label": "Nhập nhu cầu",
          "story": "Khách mô tả shop và ngân sách; frontend thu nhận thao tác.",
          "input": "Nhu cầu do khách nhập.",
          "process": "Gửi HTTP request tới API hoặc điền wizard thủ công.",
          "output": "Một yêu cầu cần kiểm schema.",
          "why": "Frontend không tự có thẩm quyền xác nhận giá hoặc quyền.",
          "source": "app/api/ai/analyze/route.ts"
        },
        {
          "label": "Kiểm dữ liệu",
          "story": "Backend giới hạn input và che thông tin liên hệ.",
          "input": "Request và nội dung khách nhập.",
          "process": "parseRequestJson/Zod; redactContactInfo trước model.",
          "output": "Dữ liệu hợp lệ hoặc lỗi dễ hiểu.",
          "why": "Chặn dữ liệu sai trước khi tốn tài nguyên và lộ thông tin.",
          "source": "lib/api-validation.ts"
        },
        {
          "label": "AI hiểu ý",
          "story": "LLM trích xuất dữ kiện, code đối chiếu lại câu gốc.",
          "input": "Mô tả đã che dữ liệu.",
          "process": "structuredChat → JSON Schema → Zod → reconcileAnalysis.",
          "output": "Nhu cầu có cấu trúc; trường chưa biết để trống.",
          "why": "JSON đúng hình chưa bảo đảm ngân sách hiểu đúng.",
          "source": "app/api/ai/analyze/route.ts"
        },
        {
          "label": "Code chọn gói",
          "story": "Engine so catalog, ngân sách, trả trước và gia hạn.",
          "input": "Requirements + catalog có nguồn.",
          "process": "Tính eligibility/score và lấy tối đa ba phương án.",
          "output": "Danh sách gói cùng lý do/giới hạn.",
          "why": "LLM không được ghi đè số học hay biến unknown thành 0.",
          "source": "lib/recommendation.ts"
        },
        {
          "label": "Giải thích / demo",
          "story": "Khách có thể hỏi chat hoặc dựng Website Studio.",
          "input": "Kết quả và ý tưởng website.",
          "process": "Chat RAG hoặc graph Studio theo route được gọi.",
          "output": "Lời giải thích có nguồn hoặc project demo.",
          "why": "Hai đường dùng các cơ chế khác nhau, không gộp thành một graph tưởng tượng.",
          "source": "lib/site-studio-workflow.ts"
        },
        {
          "label": "Chốt có kiểm soát",
          "story": "Yêu cầu mua được xử lý bằng backend giao dịch.",
          "input": "Gói đã chọn + tài khoản.",
          "process": "Server quote/invoice, xác nhận thanh toán và tồn kho theo trạng thái.",
          "output": "Kết quả giao dịch hoặc trạng thái cần xử lý tiếp.",
          "why": "Lời nói của model không phải chứng từ paid.",
          "source": "lib/payments/store.ts"
        }
      ]
    },
    {
      "id": "chat",
      "label": "02 · Chat RAG",
      "title": "Một lượt chat có nguồn",
      "intro": "Nhánh cần model sau các guard và dữ liệu tài khoản; không phải mỗi câu đều gọi model.",
      "steps": [
        {
          "label": "Xác thực & hạn mức",
          "story": "Route kiểm schema, rate limit và quyền của conversation.",
          "input": "Messages, session/bearer, conversation ID.",
          "process": "Kiểm tài khoản hoặc access token phù hợp.",
          "output": "Request được phép hoặc 4xx.",
          "why": "Không tin customerId do client tùy ý khai.",
          "source": "app/api/ai/chat/route.ts"
        },
        {
          "label": "Memory & dữ liệu",
          "story": "Nạp nhu cầu, lịch sử gần và hồ sơ hiện hành của đúng khách.",
          "input": "Customer đã xác thực.",
          "process": "Che PII; hợp nhất facts; đọc đơn và project theo owner.",
          "output": "Context tối thiểu thuộc đúng chủ.",
          "why": "Nhớ lời chat khác với biết trạng thái đơn hiện tại.",
          "source": "lib/customer-purchase-chat.ts"
        },
        {
          "label": "Luật trước model",
          "story": "Một số câu có câu đáp tất định hoặc hành động checkout.",
          "input": "Ý định và dữ kiện server.",
          "process": "Guard cho giá chưa biết, tài khoản, mua gói hoặc yêu cầu người thật.",
          "output": "Trả trực tiếp hoặc đi tiếp nhánh RAG.",
          "why": "Đừng dùng model cho việc server đã có đáp án chính xác.",
          "source": "lib/chat-guardrails.ts"
        },
        {
          "label": "Lấy nguồn",
          "story": "Knowledge chính và nguồn riêng đi qua hai cơ chế khác nhau.",
          "input": "Câu hỏi hiện tại.",
          "process": "retrieveDetailed tối đa 7; nguồn riêng BM25 tối đa 4 theo customer.",
          "output": "P/S/K/U phù hợp có metadata.",
          "why": "Có top-k không tự là đủ bằng chứng.",
          "source": "app/api/ai/chat/route.ts"
        },
        {
          "label": "LLM local",
          "story": "Backend xây prompt phân tách nguồn và chỉ dẫn.",
          "input": "Context + lịch sử có giới hạn.",
          "process": "streamChat gọi Ollama model theo cấu hình.",
          "output": "NDJSON các phần nháp.",
          "why": "Provider local không có cloud fallback trong lát cắt này.",
          "source": "lib/ollama.ts"
        },
        {
          "label": "Giữ & kiểm",
          "story": "Route chưa gửi ngay từng token model vừa sinh.",
          "input": "Các chunk NDJSON.",
          "process": "Tích lũy → sanitizeCitations → toCustomerLanguage.",
          "output": "Văn bản đã chuẩn hóa.",
          "why": "Streaming phía provider khác streaming từng token tới UI.",
          "source": "app/api/ai/chat/route.ts"
        },
        {
          "label": "Lưu / phản hồi",
          "story": "Lưu đáp án và source vào hội thoại/tài khoản phù hợp.",
          "input": "Bản cuối đã kiểm citation.",
          "process": "Ghi store và trả headers nguồn/conversation/status.",
          "output": "Khách thấy đáp án; có thể đi sang hỗ trợ theo luật.",
          "why": "Citation hợp lệ vẫn cần đánh giá claim.",
          "source": "lib/chat-citations.ts"
        }
      ]
    },
    {
      "id": "ingest",
      "label": "03 · Chuẩn bị nguồn",
      "title": "Hai kho nguồn, hai cách chuẩn bị",
      "intro": "Knowledge biên soạn và nguồn riêng của khách không có cùng vai trò.",
      "steps": [
        {
          "label": "Chọn knowledge",
          "story": "Nguồn chính có URL, ngày kiểm tra, chủ đề và authority.",
          "input": "36 tài liệu tại snapshot.",
          "process": "Đọc data/knowledge.json; kiểm nguồn được phép dùng.",
          "output": "Corpus có metadata.",
          "why": "Không coi ngày cũ là xác nhận dữ liệu hiện hành.",
          "source": "data/knowledge.json"
        },
        {
          "label": "Embed & index",
          "story": "Tạo vector cho title + content, không train chatbot.",
          "input": "Tài liệu đã biên soạn.",
          "process": "Ollama /api/embed → ghi rag-index.json.",
          "output": "Chỉ mục local với 2.560 chiều ở snapshot.",
          "why": "Model embedding và corpus phải tương thích.",
          "source": "scripts/index-rag.mjs"
        },
        {
          "label": "Nguồn riêng",
          "story": "Khách có thể cung cấp file, URL hoặc ảnh theo giới hạn.",
          "input": "Nội dung của chính khách.",
          "process": "Parse/OCR phù hợp, kiểm dung lượng và public URL.",
          "output": "Chữ trích xuất để học về doanh nghiệp.",
          "why": "Không đẩy file riêng lên dịch vụ ngoài để dựng trang học.",
          "source": "lib/customer-ai-sources.ts"
        },
        {
          "label": "Che & lưu đúng chủ",
          "story": "Thông tin nhạy cảm cần được loại trước model/lưu.",
          "input": "Nội dung trích xuất.",
          "process": "redactContactInfo và lưu nguồn theo customer.",
          "output": "Nguồn đã giới hạn và cô lập.",
          "why": "Cùng database không có nghĩa cùng quyền xem.",
          "source": "lib/customer-ai-sources.ts"
        },
        {
          "label": "Chunk & BM25",
          "story": "Nguồn riêng được cắt lúc truy hồi.",
          "input": "Chữ của nguồn khách được phép.",
          "process": "Đoạn 1.200 ký tự, bước nhảy 1.000; BM25 > 0; top 4 mặc định.",
          "output": "Các đoạn U liên quan.",
          "why": "Nguồn U không được thay catalog thương mại.",
          "source": "lib/customer-ai-sources.ts"
        }
      ]
    },
    {
      "id": "retrieve",
      "label": "04 · Tìm nguồn",
      "title": "Bên trong hybrid retrieval của HOSTORA",
      "intro": "Đây là thuật toán trong source hiện tại; không có vector database hay reranker mới được thêm.",
      "steps": [
        {
          "label": "Mở rộng query",
          "story": "Thêm từ khóa theo các quy tắc chủ đề.",
          "input": "Câu hỏi: shop chạy chậm.",
          "process": "expandQuery bổ sung cache/CDN/latency/checkout phù hợp pattern.",
          "output": "Query đã mở rộng.",
          "why": "Expansion là code tất định, không suy luận LLM.",
          "source": "lib/rag.ts"
        },
        {
          "label": "Kiểm index",
          "story": "So model, số tài liệu và các trường nội dung/nguồn.",
          "input": "Knowledge và rag-index.",
          "process": "Kiểm tính tương thích rồi embed query; kiểm chiều vector.",
          "output": "Cho phép hybrid hoặc lý do fallback.",
          "why": "Index stale không nên âm thầm giả thành tìm vector hợp lệ.",
          "source": "lib/rag.ts"
        },
        {
          "label": "Hai thứ hạng",
          "story": "BM25 chấm từ khóa; cosine chấm ý nghĩa.",
          "input": "Query và các tài liệu.",
          "process": "Sắp hai danh sách ID theo điểm riêng.",
          "output": "Semantic rank + lexical rank.",
          "why": "Hai raw score có thang khác nhau.",
          "source": "lib/rag.ts"
        },
        {
          "label": "Weighted RRF",
          "story": "Gộp bằng hạng từ 1, không cộng raw cosine với BM25.",
          "input": "Hai danh sách thứ hạng.",
          "process": "0,65/(60+r_sem) + 0,35/(60+r_lex), cộng authority.",
          "output": "Điểm heuristic cho mỗi tài liệu.",
          "why": "Tài liệu lexical=0 hiện vẫn được xếp hạng; cần nhận ra giới hạn.",
          "source": "lib/rag.ts"
        },
        {
          "label": "Đa dạng nguồn",
          "story": "Giảm điểm điều chỉnh khi trùng URL/chủ đề đã chọn.",
          "input": "Danh sách xếp hạng.",
          "process": "Nhân 0,82 cho URL lặp và 0,94 cho category lặp, chọn dần.",
          "output": "Top-k đa dạng hơn.",
          "why": "Đa dạng không phải bằng chứng chính xác hay quyền truy cập.",
          "source": "lib/rag.ts"
        },
        {
          "label": "Khi embedding lỗi",
          "story": "Hệ thống giữ lexical fallback để hoạt động có giới hạn.",
          "input": "Index không hợp lệ hoặc model embed lỗi.",
          "process": "BM25 chuẩn hóa × 0,95 + authority × 0,05; diversify.",
          "output": "mode lexical-fallback cùng nguồn thật.",
          "why": "Zero-BM25 vẫn có authority; không gọi fallback là luôn đúng.",
          "source": "lib/rag.ts"
        }
      ]
    },
    {
      "id": "llm",
      "label": "05 · LLM & output",
      "title": "Từ prompt đến đầu ra được kiểm",
      "intro": "Một lần gọi model là một phần của ứng dụng, không phải toàn hệ thống.",
      "steps": [
        {
          "label": "Chọn vai trò model",
          "story": "Structured, chat và Studio có cấu hình model riêng.",
          "input": "Feature và cấu hình server.",
          "process": "CHAT_MODEL / CHATBOT_MODEL / STUDIO_MODEL; không in secret.",
          "output": "Tên model được yêu cầu.",
          "why": "Tên mặc định không chứng minh checkpoint đã nạp tại runtime.",
          "source": "lib/ollama.ts"
        },
        {
          "label": "Xây context",
          "story": "Chỉ đưa thông tin cần thiết và được phép.",
          "input": "Luật, dữ kiện, nguồn và lời hỏi.",
          "process": "Tách chỉ dẫn với dữ liệu không tin cậy; che liên hệ.",
          "output": "Prompt bounded.",
          "why": "Không cho model quyền shell/network/tool tùy ý.",
          "source": "app/api/ai/chat/route.ts"
        },
        {
          "label": "Sinh nội dung",
          "story": "Ollama xử lý local, có budget và timeout theo feature.",
          "input": "Prompt.",
          "process": "structuredChat không stream hoặc streamChat cho chat.",
          "output": "JSON/văn bản nháp và usage.",
          "why": "Độ trễ model khác độ trễ toàn hành trình.",
          "source": "lib/ollama.ts"
        },
        {
          "label": "Kiểm schema / claim",
          "story": "Mỗi feature có kiểm sau model phù hợp.",
          "input": "Output model.",
          "process": "Zod cho structured; claim audit cho Studio; citation whitelist cho chat.",
          "output": "Kết quả chấp nhận hoặc lỗi/fallback.",
          "why": "Schema pass không chứng minh fact đúng.",
          "source": "lib/site-studio-workflow.ts"
        },
        {
          "label": "Giữ quyết định ở code",
          "story": "Giá và xếp hạng vẫn từ domain logic.",
          "input": "Kết quả có schema và dữ kiện nguồn.",
          "process": "Không cho model sửa total, status paid hoặc tồn kho.",
          "output": "Thông điệp đúng phạm vi.",
          "why": "Một câu có vẻ tự tin không có thẩm quyền giao dịch.",
          "source": "lib/pricing.ts"
        },
        {
          "label": "Ghi số đo",
          "story": "Log local có feature/model/token/latency.",
          "input": "Metadata được phép.",
          "process": "Không log toàn prompt/chat hoặc PII.",
          "output": "Bằng chứng vận hành có giới hạn.",
          "why": "Token count và HTTP 200 không là score chất lượng.",
          "source": "lib/ollama.ts"
        }
      ]
    },
    {
      "id": "studio",
      "label": "06 · LangGraph Studio",
      "title": "Hai node thật, nhiều kiểm tra bên trong",
      "intro": "Đi qua write_copy rồi recommend_hosting; các bước nhỏ là giải thích nội bộ node.",
      "steps": [
        {
          "label": "Auth & idea",
          "story": "Tạo Studio yêu cầu tài khoản, kiểm origin hoặc bearer.",
          "input": "Ý tưởng website có schema.",
          "process": "Route validate và lấy preferences đúng khách.",
          "output": "idea + preferences.",
          "why": "Không nạp sở thích người khác vào prompt.",
          "source": "app/api/ai/site-studio/route.ts"
        },
        {
          "label": "write_copy",
          "story": "Node đầu soạn các trường nội dung có cấu trúc.",
          "input": "Idea đã che liên hệ.",
          "process": "structuredChat với STUDIO_MODEL, schema brief.",
          "output": "Draft brief.",
          "why": "Model sinh JSON, không tự xuất HTML tùy ý.",
          "source": "lib/site-studio-workflow.ts"
        },
        {
          "label": "Kiểm / sửa một lượt",
          "story": "Phát hiện lời hứa không có căn cứ trong draft.",
          "input": "Draft + idea gốc.",
          "process": "unsupportedStudioClaims; nếu có thì gọi repair một lượt, kiểm lại.",
          "output": "Draft sửa hoặc template-fallback.",
          "why": "Repair nằm bên trong write_copy, không phải node graph mới.",
          "source": "lib/site-studio-workflow.ts"
        },
        {
          "label": "Audit / fallback",
          "story": "Draft còn cần đối chiếu dữ kiện doanh nghiệp.",
          "input": "Draft qua kiểm tất định.",
          "process": "auditSiteBrief; không đạt/LocalAiError → template.",
          "output": "generationMode local-ai hoặc template-fallback.",
          "why": "Exception khác có thể thành 503; không hứa fallback mọi lỗi.",
          "source": "lib/site-studio-workflow.ts"
        },
        {
          "label": "recommend_hosting",
          "story": "Node thứ hai chạy lựa chọn gói bằng domain code.",
          "input": "Idea + catalog.",
          "process": "recommendedPlansForIdea; giữ nguồn, eligibility và giá.",
          "output": "Recommendations.",
          "why": "LangGraph điều phối, không tự biến model thành bộ tính tiền.",
          "source": "lib/site-studio-workflow.ts"
        },
        {
          "label": "Lưu project",
          "story": "Route lưu project theo owner rồi ghi metadata tùy cấu hình.",
          "input": "Brief + recommendations.",
          "process": "createStudioProject → captureSiteStudioRun.",
          "output": "Preview/download demo và notice.",
          "why": "Project persistence không phải checkpoint; graph hiện không có saver.",
          "source": "app/api/ai/site-studio/route.ts"
        }
      ]
    },
    {
      "id": "observe",
      "label": "07 · Langfuse",
      "title": "Đọc đúng giới hạn của observability",
      "intro": "Sổ tay mô phỏng metadata theo source, không kết nối tài khoản Langfuse.",
      "steps": [
        {
          "label": "Cấu hình Node",
          "story": "Có đủ URL và hai khóa thì instrumentation mới khởi động.",
          "input": "Biến môi trường server; không đưa khóa vào trình duyệt.",
          "process": "LangfuseSpanProcessor + NodeSDK ở runtime Node.",
          "output": "Exporter được khởi tạo nếu cấu hình đủ.",
          "why": "Có dependency chưa chứng minh sự kiện đã tới project.",
          "source": "instrumentation.ts"
        },
        {
          "label": "Ứng dụng làm việc",
          "story": "Workflow Studio chạy trước khi gọi captureSiteStudioRun.",
          "input": "Idea và các kiểm tra.",
          "process": "Đo startedAt ở route; graph hoàn tất và lưu project.",
          "output": "latencyMs tổng được đo ở app.",
          "why": "Không giả observation ngắn thành generation span bao trọn model.",
          "source": "app/api/ai/site-studio/route.ts"
        },
        {
          "label": "Run metadata",
          "story": "Event run chỉ ghi thông tin đã lựa chọn.",
          "input": "Mode, số gói, latency, session hợp lệ.",
          "process": "startActiveObservation as chain, update metadata.",
          "output": "hostora-site-studio-run; content_capture:false.",
          "why": "Không có prompt/reply toàn văn trong hàm capture này.",
          "source": "lib/ai-observability.ts"
        },
        {
          "label": "Funnel / feedback",
          "story": "Các thao tác còn có event độc lập.",
          "input": "Step hoặc rating/reason có giới hạn.",
          "process": "captureFunnelEvent / captureSiteStudioFeedback as span.",
          "output": "Metadata hành trình và phản hồi.",
          "why": "Feedback metadata chưa tự là score evaluator trong Langfuse.",
          "source": "lib/ai-observability.ts"
        },
        {
          "label": "Flush / lỗi",
          "story": "Telemetry tùy chọn không nên làm demo thất bại.",
          "input": "Observation đã cập nhật.",
          "process": "forceFlush nếu processor có; catch lỗi.",
          "output": "Luồng chính tiếp tục nếu telemetry lỗi.",
          "why": "Cần theo dõi thất bại export khi vận hành, không gọi catch là bằng chứng dữ liệu đã tới.",
          "source": "lib/ai-observability.ts"
        },
        {
          "label": "Đánh giá riêng",
          "story": "Dùng tập nhãn và tiêu chí để chứng minh chất lượng.",
          "input": "Câu hỏi, nguồn kỳ vọng, output.",
          "process": "Đo retrieval và claim/citation/no-answer riêng; so version.",
          "output": "Kết quả có phạm vi đánh giá.",
          "why": "Trace thành công không phải accuracy 100%.",
          "source": "tests/rag.test.ts"
        }
      ]
    },
    {
      "id": "checkout",
      "label": "08 · Giao dịch",
      "title": "AI gợi ý; backend quyết định giao dịch",
      "intro": "Ví dụ mô phỏng cho hiểu nghiệp vụ, không gọi cổng thanh toán thật.",
      "steps": [
        {
          "label": "Chọn đúng gói",
          "story": "Ý định trong chat phải ánh xạ tới gói có thật.",
          "input": "Nhu cầu và lựa chọn của khách.",
          "process": "quoteForConversation dùng catalog, giá và kỳ hạn.",
          "output": "Quote có cấu trúc.",
          "why": "Model không được tự đặt số tiền.",
          "source": "lib/chat-checkout.ts"
        },
        {
          "label": "Kiểm tài khoản / kho",
          "story": "Server xác thực trước hành động mua.",
          "input": "Tài khoản, plan ID và số còn.",
          "process": "Kiểm quyền, dữ liệu và tồn kho.",
          "output": "Cho tạo invoice hoặc lỗi rõ.",
          "why": "Ẩn nút hết hàng trên UI không thay server gate.",
          "source": "app/api/ai/checkout/route.ts"
        },
        {
          "label": "Tạo invoice",
          "story": "Một đơn mới là hồ sơ chờ xử lý.",
          "input": "Quote server chấp nhận.",
          "process": "Ghi invoice và số tiền theo trạng thái hợp lệ.",
          "output": "Đơn pending.",
          "why": "Pending chưa phải paid; chưa tự chứng minh giữ chỗ hay trừ hàng.",
          "source": "lib/payments/store.ts"
        },
        {
          "label": "Xác nhận provider",
          "story": "Sự kiện thanh toán phải được backend xác minh.",
          "input": "Callback/reference/provider/số tiền.",
          "process": "Đối chiếu điều kiện của luồng provider/demo.",
          "output": "Có thể chuyển paid theo giao dịch.",
          "why": "Trang return success không phải nguồn tin đủ tin cậy.",
          "source": "lib/payments/store.ts"
        },
        {
          "label": "Tồn kho một lần",
          "story": "Movement sale gắn invoice giúp chống trừ lặp.",
          "input": "Invoice đủ điều kiện paid.",
          "process": "Kiểm movement trước; UPDATE quantity > 0 và ghi trong transaction.",
          "output": "Tồn giảm đúng theo giao dịch.",
          "why": "Idempotency quan trọng khi callback lặp và hai khách mua suất cuối.",
          "source": "lib/payments/store.ts"
        },
        {
          "label": "Hoàn tiền / theo dõi",
          "story": "Hoàn tất refund có luật riêng với movement trả tồn.",
          "input": "Đơn paid và yêu cầu hoàn.",
          "process": "refund_requested → refund_pending → refunded theo điều kiện.",
          "output": "Lịch sử trạng thái và tồn tương ứng.",
          "why": "Bấm yêu cầu hoàn không có nghĩa tiền đã hoàn hoặc hàng đã cộng.",
          "source": "lib/payments/store.ts"
        }
      ]
    }
  ],
  "questions": [
    {
      "id": 1,
      "category": "fullstack",
      "title": "HOSTORA có những lớp nào trong một hành trình người dùng?",
      "answer": "Web/Android nhận nhu cầu và hiển thị kết quả. Next.js API kiểm dữ liệu, auth và gọi domain logic. SQLite giữ hồ sơ/trạng thái; Ollama local xử lý ngôn ngữ. Admin giải quyết nghiệp vụ và hỗ trợ. Cần kiểm từ thao tác đến kết quả hiển thị, không chỉ endpoint trả 200.",
      "deep": "Vì sao dùng chung backend cho web và Android?",
      "detail": "Dùng chung schema và luật domain giảm khác biệt về giá, auth và trạng thái; client vẫn phải xử lý mạng và lỗi phù hợp.",
      "pitfall": "Nói APK có nghĩa model đang chạy offline trên điện thoại.",
      "source": "README.md"
    },
    {
      "id": 2,
      "category": "fullstack",
      "title": "Validation phía client đủ chưa?",
      "answer": "Client giúp báo lỗi sớm, còn server phải kiểm lại vì request có thể được tạo ngoài UI. HOSTORA dùng parseRequestJson và Zod cho input. Structured AI còn dùng JSON Schema hướng đầu ra và Zod kiểm lần nữa, rồi reconcile nếu cần.",
      "deep": "Schema pass có chắc đúng nghiệp vụ?",
      "detail": "Không. Kiểu number hợp lệ vẫn có thể là ngân sách bị hiểu sai; cần đối chiếu câu gốc và ràng buộc domain.",
      "pitfall": "Tin JSON từ model vì nó parse được.",
      "source": "app/api/ai/analyze/route.ts"
    },
    {
      "id": 3,
      "category": "fullstack",
      "title": "Auth khác authorization thế nào?",
      "answer": "Auth xác định danh tính từ session/bearer. Authorization quyết định danh tính đó được xem conversation, source, invoice hay project nào. HOSTORA lọc dữ liệu tài khoản trước khi tạo context. Không dựa vào customerId do client tự khai.",
      "deep": "Conversation ẩn danh được bảo vệ ra sao?",
      "detail": "Route chat dùng access token của hội thoại theo nhánh; cần đọc đúng endpoint và kiểm 404 cho truy cập không được phép.",
      "pitfall": "Chỉ giấu một nút trong UI để bảo vệ dữ liệu.",
      "source": "app/api/ai/chat/route.ts"
    },
    {
      "id": 4,
      "category": "fullstack",
      "title": "History, memory và hồ sơ tài khoản khác nhau ra sao?",
      "answer": "History là các lượt hội thoại; memory là facts/summary có schema; hồ sơ tài khoản là dữ liệu đơn, yêu cầu và Studio hiện hành. Backend chỉ nạp phần cần thiết thuộc đúng khách. Không dùng một câu cũ “tôi đã mua” để ghi đè trạng thái invoice.",
      "deep": "Nếu khách sửa ngân sách?",
      "detail": "Facts mới cần ưu tiên theo luật hợp nhất; có test để tránh wizard cũ ghi đè chỉnh sửa rõ trong chat.",
      "pitfall": "Coi memory là database giao dịch.",
      "source": "lib/chat-memory.ts"
    },
    {
      "id": 5,
      "category": "fullstack",
      "title": "Streaming của HOSTORA có hiển thị từng token ngay không?",
      "answer": "Ollama trả NDJSON theo phần nhưng route chat giữ bufferedAnswer đến khi hoàn tất để sanitize citation và chuẩn hóa. Sau đó mới enqueue nội dung cuối. Giao thức streaming phía provider khác UX hiển thị tức thời từng token.",
      "deep": "Đánh đổi của việc giữ bản nháp?",
      "detail": "Giảm nguy cơ lộ citation giả trước kiểm, nhưng tăng thời gian người dùng đợi thấy chữ. Cần loading/timeout rõ ràng.",
      "pitfall": "Nói dùng ReadableStream là UX token streaming đã được chứng minh.",
      "source": "app/api/ai/chat/route.ts"
    },
    {
      "id": 6,
      "category": "fullstack",
      "title": "Ứng dụng xử lý Local AI gián đoạn thế nào?",
      "answer": "Mỗi feature có cách riêng: analyze trả 503 và cho dùng wizard; chat có thể escalated sang admin; Studio dùng template khi gặp LocalAiError hoặc draft không đạt. Không có cloud fallback tự ý. Exception khác vẫn có thể thành 503.",
      "deep": "Tại sao không trả kết quả giả để giữ UI đẹp?",
      "detail": "Người dùng cần biết kết quả từ model, template hay chưa đủ bằng chứng để quyết định tiếp; che lỗi bằng số liệu bịa làm sai nghiệp vụ.",
      "pitfall": "Hứa mọi exception đều có fallback.",
      "source": "lib/site-studio-workflow.ts"
    },
    {
      "id": 7,
      "category": "fullstack",
      "title": "Trang học tĩnh được triển khai giống app thật không?",
      "answer": "Trang học chỉ cần HTML/CSS/JS và ảnh, nên GitHub Pages phục vụ được. App HOSTORA thật cần runtime Next.js, SQLite và Ollama. Workflow của guide chỉ đóng gói allowlist public, không chứa database, khóa hoặc model.",
      "deep": "Vì sao giữ báo cáo kiểm thử ở root Pages?",
      "detail": "Trang mới đặt dưới ai-guide/ để link báo cáo cũ tiếp tục dùng được trong cùng artifact Pages.",
      "pitfall": "Đưa backend lên Pages và mong API/SQLite chạy.",
      "source": ".github/workflows/pages.yml"
    },
    {
      "id": 8,
      "category": "fullstack",
      "title": "Bạn kiểm full-stack bằng những tầng nào?",
      "answer": "Kiểm unit cho công thức/route, integration cho auth/trạng thái, browser cho luồng hiển thị và thiết bị thật khi đổi native. AI cần bộ đánh giá riêng, có input và kỳ vọng. Trong sổ tay này, browser demo chỉ kiểm trang học.",
      "deep": "Test mock model chứng minh được gì?",
      "detail": "Chứng minh code phản ứng với output/lỗi đã giả lập, chưa chứng minh model thật luôn trả đúng hoặc provider đang khỏe.",
      "pitfall": "Đánh đồng test fixture, HTTP 200 và trải nghiệm production.",
      "source": "docs/CODEX_TOOLCHAIN.md"
    },
    {
      "id": 9,
      "category": "rag",
      "title": "RAG khác fine-tuning ở điểm nào?",
      "answer": "RAG tìm dữ kiện bên ngoài rồi đưa vào context ở lúc hỏi. Fine-tuning cập nhật tham số model thông qua huấn luyện và tạo artifact nạp lại. HOSTORA dùng catalog/knowledge cho dữ kiện thay đổi, không train giá hay tồn kho vào trọng số.",
      "deep": "Khi nào cần cập nhật index?",
      "detail": "Khi corpus hoặc model embedding đổi; runtime còn kiểm sự tương thích và có lexical fallback.",
      "pitfall": "Gọi việc nạp PDF hoặc sửa prompt là fine-tuning.",
      "source": "scripts/index-rag.mjs"
    },
    {
      "id": 10,
      "category": "rag",
      "title": "Knowledge chính được lập chỉ mục ra sao?",
      "answer": "Script đọc 36 tài liệu snapshot từ knowledge.json, embed title cùng content qua Ollama và ghi JSON index. Index hiện có vector 2.560 chiều. Đây là corpus biên soạn theo tài liệu, không phải pipeline chunk 900 ký tự của project khác.",
      "deep": "Index stale bị phát hiện bằng gì?",
      "detail": "Runtime so model, số tài liệu và các trường ID/title/content/source/keywords trước nhánh hybrid; còn kiểm chiều query vector.",
      "pitfall": "Mang thông số của fanpage-chatbot sang HOSTORA.",
      "source": "lib/rag.ts"
    },
    {
      "id": 11,
      "category": "rag",
      "title": "BM25 và cosine bổ sung nhau thế nào?",
      "answer": "BM25 bám từ khóa/mã cụ thể, cosine dùng embedding để so nội dung gần nghĩa. HOSTORA mở rộng query theo luật rồi tạo hai thứ hạng. Kết hợp giúp có nhiều tín hiệu, nhưng không tự chứng minh kết quả liên quan.",
      "deep": "Có nên cộng raw score trực tiếp?",
      "detail": "Không khi thang điểm khác; pipeline này gộp rank bằng weighted RRF.",
      "pitfall": "Gọi cosine 0,8 là xác suất đúng 80%.",
      "source": "lib/rag.ts"
    },
    {
      "id": 12,
      "category": "rag",
      "title": "Công thức RRF của HOSTORA là gì?",
      "answer": "Mỗi ID nhận 0,65/(60+r_sem) và 0,35/(60+r_lex), hạng từ 1. Sau đó thêm authority × 0,0005 và diversify. Điểm này là heuristic thứ tự, không phải confidence hay metric chất lượng đã đo.",
      "deep": "Zero-BM25 có bị loại trước RRF chưa?",
      "detail": "Chưa ở kho chính: danh sách lexical hiện gồm toàn bộ tài liệu, nên score bằng 0 vẫn có hạng. Cần test no-answer và gate đề xuất.",
      "pitfall": "Nói hai nhánh chỉ gồm ứng viên có tín hiệu khi source chưa lọc.",
      "source": "lib/rag.ts"
    },
    {
      "id": 13,
      "category": "rag",
      "title": "Lexical fallback đang làm gì?",
      "answer": "Khi index không hợp hoặc embed lỗi, code chấm BM25 trên knowledge, chuẩn hóa ×0,95 và cộng authority ×0,05 rồi đa dạng hóa. Nó vẫn dùng metadata nguồn thật; mode cho biết đây là fallback.",
      "deep": "Khi mọi BM25 bằng 0 thì sao?",
      "detail": "Authority vẫn tạo thứ tự, nên top-k không đồng nghĩa tìm được bằng chứng. Cần đánh giá câu ngoài kho và thiết kế ngưỡng trước khi khẳng định an toàn.",
      "pitfall": "Hứa lexical fallback luôn trả nguồn đúng.",
      "source": "lib/rag.ts"
    },
    {
      "id": 14,
      "category": "rag",
      "title": "Nguồn riêng U được tìm thế nào?",
      "answer": "Server lấy nguồn thuộc đúng customer, cắt nội dung thành đoạn 1.200 ký tự với bước nhảy 1.000, chấm BM25 rồi chỉ giữ score > 0 và lấy theo limit. Route chat dùng tối đa bốn đoạn. U dùng hiểu doanh nghiệp, không thay catalog giá.",
      "deep": "Tại sao quyền phải trước model?",
      "detail": "Đã đưa dữ liệu trái quyền vào prompt là vượt ranh giới, dù sau đó model hứa không nhắc lại.",
      "pitfall": "Để toàn bộ nguồn của mọi khách vào cùng context rồi lọc output.",
      "source": "lib/customer-ai-sources.ts"
    },
    {
      "id": 15,
      "category": "rag",
      "title": "Citation hợp lệ đã đủ grounding chưa?",
      "answer": "Citation whitelist chỉ xác nhận ID thuộc tập được phép. Grounding còn cần từng claim được nguồn hỗ trợ. Một đoạn nói SSL có điều kiện không hỗ trợ lời hứa không bao giờ bị hack. Cần so claim với nội dung thật.",
      "deep": "Prompt injection trong source xử lý ở đâu?",
      "detail": "Prompt tách nguồn như dữ liệu không tin cậy; server vẫn giữ quyền và giới hạn hành động. Chỉ dẫn trong nguồn không được nâng thành system instruction.",
      "pitfall": "Cứ thấy [P1] là cho câu đúng.",
      "source": "lib/chat-citations.ts"
    },
    {
      "id": 16,
      "category": "rag",
      "title": "Bạn đánh giá retrieval và answer ra sao?",
      "answer": "Giữ cùng query/corpus/quyền/cutoff, đo Recall@k, MRR/nDCG, empty/no-signal và latency. Sau đó đo correctness, faithfulness, citation, abstention và leakage của đáp án riêng. Cần held-out và câu tiếng Việt paraphrase/mã chính xác.",
      "deep": "Có nên dùng benchmark cũ làm số hôm nay?",
      "detail": "Không. Ghi snapshot, model, dataset và điều kiện; smoke synthetic chỉ giúp kiểm logic.",
      "pitfall": "Đổi model vì câu trả lời sai mà chưa xem retrieval bắt đầu lỗi ở đâu.",
      "source": "tests/rag.test.ts"
    },
    {
      "id": 17,
      "category": "llm",
      "title": "LLM giữ vai trò gì trong HOSTORA?",
      "answer": "Model đọc nhu cầu, giải thích và soạn nội dung. Server/domain code quyết định giá, eligibility, quyền và trạng thái giao dịch. Chat và structured/Studio có biến cấu hình model riêng; không suy runtime checkpoint chỉ từ tên mặc định.",
      "deep": "Nếu model nói gói khác rẻ hơn?",
      "detail": "Đối chiếu catalog và kết quả tính; không tự nhận số mới của model là báo giá.",
      "pitfall": "Để văn bản model cập nhật paid hoặc stock.",
      "source": "lib/ollama.ts"
    },
    {
      "id": 18,
      "category": "llm",
      "title": "Prompt và context khác gì với memory?",
      "answer": "Prompt là gói đầu vào gồm chỉ dẫn và dữ liệu cho một lần gọi. Context là thông tin có trong lần đó; memory là dữ liệu được app lưu và chọn nạp. Dữ liệu nằm trong SQLite nhưng chưa được đưa vào prompt thì model chưa nhìn thấy.",
      "deep": "Vì sao không đưa toàn bộ history?",
      "detail": "Giới hạn context, chi phí/độ trễ và quyền; nên chọn lượt gần và facts bounded.",
      "pitfall": "Coi model tự nhớ toàn bộ khách sau một request.",
      "source": "lib/chat-memory.ts"
    },
    {
      "id": 19,
      "category": "llm",
      "title": "JSON Schema và Zod dùng cùng lúc để làm gì?",
      "answer": "JSON Schema yêu cầu provider sinh object theo hình; Zod kiểm parse và ràng buộc phía app. structuredChat ném LocalAiError khi output không đúng schema. Feature còn cần đối chiếu ý nghĩa với input.",
      "deep": "Kiểu dữ liệu đúng nhưng số tiền sai?",
      "detail": "Schema không đủ, nên dùng domain code hoặc reconcile. Không dùng LLM làm máy tính tài chính.",
      "pitfall": "Schema valid là fact verified.",
      "source": "lib/ollama.ts"
    },
    {
      "id": 20,
      "category": "llm",
      "title": "num_ctx 16K có nghĩa gì?",
      "answer": "Đó là cấu hình context ứng dụng mặc định 16.384 token, có thể bị thay bởi môi trường. Token không bằng từ tiếng Việt. Prompt dài, history và output budget phải vừa giới hạn model/provider; cần benchmark trước khi tăng context.",
      "deep": "Giảm temperature có giải quyết hallucination không?",
      "detail": "Không bảo đảm. Cần nguồn đúng, context đủ và kiểm đầu ra/từ chối phù hợp.",
      "pitfall": "Dùng context quảng cáo của model làm context thực tế đã đo.",
      "source": "lib/ollama.ts"
    },
    {
      "id": 21,
      "category": "llm",
      "title": "Vì sao giữ AI local và không tự thêm cloud fallback?",
      "answer": "Đó là ranh giới kiến trúc của HOSTORA. Nó giúp kiểm soát nơi inference nhưng không tự bảo đảm toàn bộ quyền riêng tư; vẫn có server, log, nguồn web và telemetry tùy cấu hình. Khi Ollama lỗi, báo trạng thái thật hoặc fallback do feature quy định.",
      "deep": "Local-first có nghĩa mọi thứ offline không?",
      "detail": "Không. Checkout, đọc URL, email và xuất bản có phụ thuộc mạng; phải mô tả từng luồng.",
      "pitfall": "Hứa toàn ứng dụng không bao giờ gửi dữ liệu ra mạng.",
      "source": "AGENTS.md"
    },
    {
      "id": 22,
      "category": "llm",
      "title": "AI có tự gọi shell hay database mutation không?",
      "answer": "Lát cắt hiện tại dùng orchestration backend có kiểm soát. Route chọn retrieval, recommendation và giao dịch; model không có tool tùy ý để sửa database, chạy shell hay mở network. Tool của agent lập trình khác quyền model trong sản phẩm.",
      "deep": "Muốn thêm tool thì cần gì?",
      "detail": "Contract hẹp, auth server, giới hạn input/output, idempotency cho side effect và test từ route thực.",
      "pitfall": "Nhầm MCP của Codex với tool đã cấp cho chatbot.",
      "source": "docs/AI_ARCHITECTURE.md"
    },
    {
      "id": 23,
      "category": "llm",
      "title": "Sửa prompt, fallback và fine-tuning có phải một việc?",
      "answer": "Không. Prompt đổi đầu vào inference; fallback chọn nội dung/đường xử lý; fine-tuning cần cập nhật trọng số và checkpoint/adapter có bằng chứng. Candidate trained cũng chưa là runtime đã promote.",
      "deep": "Muốn nhận công v8 đã production cần gì?",
      "detail": "Config, artifact hash, bằng chứng model được nạp/route phục vụ và held-out đúng tác vụ. Trang này không train hay promote model.",
      "pitfall": "Dùng số benchmark lịch sử như bằng chứng model đang chạy hôm nay.",
      "source": "training/README.md"
    },
    {
      "id": 24,
      "category": "llm",
      "title": "Bạn chẩn đoán model chậm thế nào?",
      "answer": "Tách thời gian frontend/network, queue nếu có, retrieval, model và xử lý sau. Trong HOSTORA log local có model/feature/token/latency; Studio có metadata tổng latency. Kiểm cold load, context/output, tài nguyên trước khi đổ cho SQLite.",
      "deep": "Token usage có bằng hóa đơn GPU không?",
      "detail": "Không. Đó là lượng token báo về; chi phí local cần tính tài nguyên/thời gian theo mô hình vận hành riêng.",
      "pitfall": "Dùng p95 của một request.",
      "source": "lib/ollama.ts"
    },
    {
      "id": 25,
      "category": "graph",
      "title": "LangGraph đang ở đâu trong HOSTORA?",
      "answer": "Ở Website Studio trong site-studio-workflow.ts. Graph có write_copy rồi recommend_hosting. Chat route dùng guard, RAG và Ollama trực tiếp. Không gọi chatbot là LangGraph chỉ vì repo có dependency.",
      "deep": "Tại sao không đưa mọi route vào graph?",
      "detail": "Chọn abstraction theo nhu cầu; graph có ích cho thứ tự/state rõ, nhưng code thông thường vẫn phù hợp đường đơn giản.",
      "pitfall": "Sao chép bảy node của fanpage sang HOSTORA.",
      "source": "lib/site-studio-workflow.ts"
    },
    {
      "id": 26,
      "category": "graph",
      "title": "State, node và edge trong graph này là gì?",
      "answer": "State chứa idea, preferences, brief, generationMode, recommendations. Node là hàm nhận state và trả cập nhật; edge xác định bước tiếp. write_copy soạn nội dung, recommend_hosting chạy domain code.",
      "deep": "Một node có bắt buộc gọi LLM không?",
      "detail": "Không. Node có thể là hàm tất định; orchestration và intelligence là hai vai trò khác.",
      "pitfall": "Nói mỗi ô giải thích trên sơ đồ là một node runtime.",
      "source": "lib/site-studio-workflow.ts"
    },
    {
      "id": 27,
      "category": "graph",
      "title": "Audit và repair có phải node riêng không?",
      "answer": "Không ở source hiện tại. Chúng nằm trong write_copy: soạn draft, kiểm unsupported claims, có thể gọi repair một lượt, kiểm lại và audit. Graph chỉ đăng ký hai node; hình vẽ tách chi tiết để dễ học phải ghi rõ.",
      "deep": "Nếu muốn quan sát từng lần sửa?",
      "detail": "Bổ sung instrumentation hoặc refactor có chủ đích, benchmark/test và kiểm quyền; đừng giả vờ span đó đã có.",
      "pitfall": "Đếm các lần gọi model thành số node graph.",
      "source": "lib/site-studio-workflow.ts"
    },
    {
      "id": 28,
      "category": "graph",
      "title": "Khi nào Studio dùng template-fallback?",
      "answer": "Khi claim vẫn không được hỗ trợ, audit không đạt hoặc gặp LocalAiError trong write_copy. Kết quả còn recommendations do code ở node sau tính. Exception khác có thể bị ném ra route thành 503, không phải fallback mọi lỗi.",
      "deep": "Fallback có nên che với UI?",
      "detail": "Không. generationMode và notice cho biết nguồn nội dung để người dùng kiểm trước khi dùng.",
      "pitfall": "Gắn local-ai cho template để trang trông thông minh.",
      "source": "lib/site-studio-workflow.ts"
    },
    {
      "id": 29,
      "category": "graph",
      "title": "Studio có durable checkpoint/resume chưa?",
      "answer": "Graph hiện compile() không có checkpointer, invoke không cung cấp thread persistence. Lưu project sau graph là lưu kết quả ứng dụng, không phải snapshot giữa node. Khả năng của thư viện không tự được kích hoạt.",
      "deep": "Muốn resume cần thiết kế gì?",
      "detail": "Saver, thread/owner, state version và side effect idempotent; kiểm restart thật. Trước đó chỉ gọi là đề xuất.",
      "pitfall": "Nói dùng LangGraph là đã có resume sau crash.",
      "source": "lib/site-studio-workflow.ts"
    },
    {
      "id": 30,
      "category": "graph",
      "title": "Model audit pass có phải chứng minh nội dung đúng hết?",
      "answer": "Không. Audit là một bộ kiểm bằng model với tiêu chí dựa mô tả khách. Nó bổ sung kiểm tất định, nhưng còn sai số. Cần tập nhãn và so claim/nguồn, đặc biệt các tính từ/lợi ích dễ bị thêm.",
      "deep": "Vì sao kiểm “ấm cúng” cũng cần nguồn?",
      "detail": "Đó vẫn là một claim về doanh nghiệp; mô tả chỉ “yên tĩnh” không đủ để tự thêm thuộc tính khác.",
      "pitfall": "Dùng một judge LLM làm chân lý tuyệt đối.",
      "source": "lib/site-studio-workflow.ts"
    },
    {
      "id": 31,
      "category": "graph",
      "title": "recommend_hosting quyết định gì?",
      "answer": "Node đọc idea rồi gọi recommendedPlansForIdea và ánh xạ kết quả domain thành giá, eligibility, lý do, cảnh báo và source. Nó không để draft model chọn nhà cung cấp/tổng tiền.",
      "deep": "Nếu write_copy fallback thì có chạy node sau không?",
      "detail": "Ở đường graph hiện tại edge vẫn đi write_copy → recommend_hosting nếu node đầu trả bình thường; exception bị ném là trường hợp khác.",
      "pitfall": "Coi lỗi sinh nội dung luôn đồng nghĩa không có tư vấn gói.",
      "source": "lib/site-studio-workflow.ts"
    },
    {
      "id": 32,
      "category": "graph",
      "title": "Test graph nên kiểm điều gì thay vì chỉ compile?",
      "answer": "Kiểm draft grounded, unsupported claim, repair một lượt, audit fail, LocalAiError, exception khác và dữ liệu sau recommend_hosting. Mock model giúp ép nhánh; E2E/model eval bổ sung bằng chứng khác.",
      "deep": "Test nào bắt nhầm node?",
      "detail": "Kiểm output generationMode, recommendations và thứ tự call phù hợp, không chỉ graph object tồn tại.",
      "pitfall": "Đếm test xanh như số % accuracy của AI.",
      "source": "tests/site-studio-workflow.test.ts"
    },
    {
      "id": 33,
      "category": "fuse",
      "title": "Langfuse khác log ứng dụng thế nào?",
      "answer": "Log local ghi sự kiện/metadata vận hành. Langfuse cung cấp cấu trúc observation/trace và công cụ phân tích AI khi instrument/config đúng. HOSTORA có local_ai log và các capture cho Studio/funnel/feedback; hai nguồn không thay nhau hoàn toàn.",
      "deep": "Có SDK là đã có trace live chưa?",
      "detail": "Chưa; cần cấu hình, runtime exporter và xác minh dữ liệu tới project. Trang học không truy cập project thật.",
      "pitfall": "Suy trạng thái account chỉ từ package.json.",
      "source": "lib/ai-observability.ts"
    },
    {
      "id": 34,
      "category": "fuse",
      "title": "Instrumentation khởi động theo điều kiện nào?",
      "answer": "register kiểm NEXT_RUNTIME=nodejs và sự hiện diện LANGFUSE_PUBLIC_KEY, SECRET_KEY, BASE_URL rồi tạo SpanProcessor và NodeSDK. Không đưa secret sang client. Điều kiện đủ tên biến chưa chứng minh khóa đúng hay đích nhận được dữ liệu.",
      "deep": "Nếu thiếu cấu hình?",
      "detail": "Capture return sớm. Đó có thể là hành vi dự kiến, không nhất thiết lỗi parser/model.",
      "pitfall": "Bật dịch vụ hoặc upload dữ liệu khách để chứng minh mà chưa có phạm vi cho phép.",
      "source": "instrumentation.ts"
    },
    {
      "id": 35,
      "category": "fuse",
      "title": "hostora-site-studio-run chứa gì?",
      "answer": "Đó là chain observation cập nhật metadata feature, generation_mode, recommendation_count, latency_ms, optional anonymous_session_id và content_capture:false. Hàm không gắn toàn prompt/reply.",
      "deep": "Có thể dùng nó để xem từng token model không?",
      "detail": "Không từ hàm này. Muốn generation span chi tiết cần instrumentation thích hợp và chính sách dữ liệu; chưa phải hiện trạng.",
      "pitfall": "Tự vẽ child retrieval/generation span như đã có.",
      "source": "lib/ai-observability.ts"
    },
    {
      "id": 36,
      "category": "fuse",
      "title": "Vì sao duration của observation có thể rất ngắn?",
      "answer": "Route gọi captureSiteStudioRun sau workflow/lưu project. Observation được mở lúc ghi metadata, còn latency_ms truyền vào đã đo thời gian trước đó. Span duration không mặc nhiên bằng thời gian model thực thi.",
      "deep": "Muốn biết write_copy chậm ở đâu?",
      "detail": "Cần log/measurement theo bước hoặc child instrumentation đề xuất; không suy từ một span capture ngắn.",
      "pitfall": "Nói model chạy 3ms vì span metadata dài 3ms.",
      "source": "app/api/ai/site-studio/route.ts"
    },
    {
      "id": 37,
      "category": "fuse",
      "title": "Funnel event và feedback hiện là gì?",
      "answer": "captureFunnelEvent ghi step và anonymous session theo contract. captureSiteStudioFeedback ghi rating/reason/mode/revisionCount. Đây là metadata event, chưa tự là score evaluator, dataset experiment hay prompt management.",
      "deep": "Có thể đánh giá conversion chỉ từ event không?",
      "detail": "Cần định nghĩa mẫu số, liên kết phiên, tránh trùng và quyền riêng tư; event đơn lẻ chưa đủ kết luận tác động kinh doanh.",
      "pitfall": "Gọi một feedback span là calibrated LLM judge.",
      "source": "lib/ai-observability.ts"
    },
    {
      "id": 38,
      "category": "fuse",
      "title": "Telemetry lỗi có làm Studio lỗi không?",
      "answer": "Các capture try/catch và forceFlush optional để telemetry outage không làm chức năng chính thất bại. Tuy vậy catch không chứng minh export thành công; vận hành vẫn cần phát hiện mất dữ liệu theo dõi.",
      "deep": "forceFlush có ảnh hưởng thời gian request?",
      "detail": "Route await capture nên cần đo; không hứa hoàn toàn không có overhead chỉ vì SDK hỗ trợ background.",
      "pitfall": "Lặp lại tuyên bố “không thêm latency” mà chưa đo path app.",
      "source": "lib/ai-observability.ts"
    },
    {
      "id": 39,
      "category": "fuse",
      "title": "content_capture:false có nghĩa cả hệ thống không có PII?",
      "answer": "Không. Nó là metadata của các capture đã đọc và hàm không truyền nội dung chat. Vẫn cần kiểm mọi producer/log, input redaction, quyền, retention và export. Anonymous session cũng là thông tin cần bảo vệ theo phạm vi.",
      "deep": "Trang thực hành có cần khóa Langfuse không?",
      "detail": "Không. Dữ liệu giả giải thích cấu trúc; không có network call tới account hoặc trace thật.",
      "pitfall": "Dùng một flag làm chứng nhận quyền riêng tư toàn hệ thống.",
      "source": "lib/privacy.ts"
    },
    {
      "id": 40,
      "category": "fuse",
      "title": "Từ trace đến cải thiện chất lượng cần những bước nào?",
      "answer": "Chọn lỗi cụ thể, tạo bộ nhãn được phép dùng, đo baseline, sửa một yếu tố, chạy cùng corpus/query/quyền rồi đánh giá held-out. Trace giúp tìm nguyên nhân và liên kết version, không tự tạo metric correctness.",
      "deep": "Prompt registry và experiment gate đã có chưa?",
      "detail": "Chưa được xác nhận trong lát cắt hiện tại; trình bày như khả năng/đề xuất có điều kiện, không như triển khai đã chạy.",
      "pitfall": "Dùng trace xanh làm điểm accuracy.",
      "source": "tests/rag.test.ts"
    },
    {
      "id": 41,
      "category": "business",
      "title": "Giá 50.000đ/tháng nghĩa là chỉ trả 50.000đ lúc mua?",
      "answer": "Không nhất thiết. Ví dụ giả kỳ 12 tháng có tiền hosting kỳ đầu 600.000đ, chưa tự tính thuế/add-on. HOSTORA lưu billingMonths và tính upfront riêng, đồng thời so giới hạn trả trước.",
      "deep": "Khách đủ ngân sách tháng nhưng thiếu trả trước?",
      "detail": "Không chốt là phù hợp chắc chắn; nêu tổng kỳ và xin điều kiện cần xác nhận hoặc phương án khác.",
      "pitfall": "Đánh đồng giá quy đổi với kỳ thanh toán.",
      "source": "lib/pricing.ts"
    },
    {
      "id": 42,
      "category": "business",
      "title": "Giá gia hạn null nên tính bằng 0 được không?",
      "answer": "Không. Null là chưa có dữ liệu xác minh. calculateCost có thể trả total=null kèm reason khi cần gia hạn chưa biết. Recommendation đánh dấu unverified thay vì bảo đảm trong ngân sách dài hạn.",
      "deep": "Nếu khách vẫn muốn so sánh?",
      "detail": "Cho xem phần đã biết và điều chưa tính, nguồn/ngày kiểm tra; không điền con số từ trí nhớ model.",
      "pitfall": "Biến thiếu dữ kiện thành giá rẻ nhất.",
      "source": "lib/pricing.ts"
    },
    {
      "id": 43,
      "category": "business",
      "title": "Điểm recommendation có nghĩa gì?",
      "answer": "Đó là heuristic của code theo nhu cầu, giá, feature, ownership và các trọng số. Eligibility được ưu tiên; resource giữ trung tính khi không có workload benchmark. Nó không phải xác suất hài lòng hay cam kết chịu tải.",
      "deep": "Vì sao storage không chứng minh throughput?",
      "detail": "CPU, I/O, cache, code và workload quyết định; cần load test website thực tế trước kết luận.",
      "pitfall": "Nói gói 100GB chắc chắn chịu được 10.000 người cùng lúc.",
      "source": "lib/recommendation.ts"
    },
    {
      "id": 44,
      "category": "business",
      "title": "Một câu “chốt gói” từ chat thực hiện những gì?",
      "answer": "Ý định được ánh xạ tới quote/gói và bước checkout do backend kiểm. Nó chưa phải paid. Cần auth, xác nhận giá/plan/tồn và luồng invoice/provider riêng. Model không được tự sửa trạng thái giao dịch.",
      "deep": "Nếu UI gửi amount khác?",
      "detail": "Server lấy dữ kiện authoritative và từ chối/đối chiếu theo contract; không tin amount tùy ý từ client.",
      "pitfall": "Để model trả JSON paid=true rồi cấp quyền.",
      "source": "app/api/ai/checkout/route.ts"
    },
    {
      "id": 45,
      "category": "business",
      "title": "Tại sao callback thanh toán cần idempotency?",
      "answer": "Provider hoặc mạng có thể gửi lại sự kiện. Cùng một thanh toán không được trừ tồn hai lần hoặc cộng doanh thu hai lần. Store gắn reference/trạng thái và movement invoice, dùng transaction/cập nhật có điều kiện.",
      "deep": "Hai khách mua suất cuối?",
      "detail": "Phải để database xác nhận quantity>0 trong phần ghi có thẩm quyền, không chỉ kiểm ở UI.",
      "pitfall": "Đọc số tồn rồi giảm trên client.",
      "source": "lib/payments/store.ts"
    },
    {
      "id": 46,
      "category": "business",
      "title": "Yêu cầu hoàn tiền có trả tồn ngay không?",
      "answer": "Không chỉ vì khách bấm yêu cầu. refund_requested, refund_pending và refunded có nghĩa khác nhau. Store khôi phục tồn theo điều kiện hoàn tất và movement chống lặp; trạng thái phải theo hợp đồng backend/provider.",
      "deep": "Hoàn callback bị gửi lặp?",
      "detail": "Kiểm status/movement trước khi cộng lại và giữ lịch sử có thể đối soát.",
      "pitfall": "Cộng hàng mỗi lần bấm nút hoàn.",
      "source": "lib/payments/store.ts"
    },
    {
      "id": 47,
      "category": "business",
      "title": "Khi nào AI nên nhường người thật?",
      "answer": "Theo route và policy cho yêu cầu người thật, ngoài phạm vi hoặc local AI gián đoạn. Backend chuyển conversation vào inbox và có thể lên lịch email. Không suy việc schedule email thành email đã giao hoặc admin đã đọc.",
      "deep": "Có phải LangGraph interrupt không?",
      "detail": "Không trong chatbot hiện tại; đây là logic route/SQLite. LangGraph của repo ở Studio.",
      "pitfall": "Gắn tên framework cho mọi cơ chế handoff.",
      "source": "lib/ai-escalation.ts"
    },
    {
      "id": 48,
      "category": "business",
      "title": "Bạn trình bày đóng góp cá nhân khi phỏng vấn thế nào?",
      "answer": "Nêu vấn đề, phần mình thực hiện, quyết định, phép kiểm và giới hạn có bằng chứng. Ví dụ tách tiền tháng/trả trước hoặc viết test callback lặp. Chỉ dùng số liệu có dataset/version và điều kiện rõ; trang học không tự tạo kinh nghiệm production.",
      "deep": "Nếu hỏi vì sao chọn local AI?",
      "detail": "Trả lời bằng constraint và trade-off thật, kèm latency/tài nguyên được đo; không nói local luôn chính xác hoặc tự bảo đảm mọi quyền riêng tư.",
      "pitfall": "Nhận toàn bộ source/mô hình hoặc benchmark lịch sử làm thành tích cá nhân.",
      "source": "README.md"
    }
  ],
  "glossary": [
    [
      "Frontend",
      "Giao diện người dùng thao tác."
    ],
    [
      "Backend",
      "Chương trình server kiểm dữ liệu, quyền và nghiệp vụ."
    ],
    [
      "API",
      "Hợp đồng chương trình trao đổi Request/Response."
    ],
    [
      "LLM",
      "Model sinh ngôn ngữ từ đầu vào."
    ],
    [
      "Prompt",
      "Gói chỉ dẫn và dữ liệu đưa vào model."
    ],
    [
      "Token",
      "Đơn vị văn bản model xử lý; không luôn bằng một từ."
    ],
    [
      "Embedding",
      "Vector số dùng so nội dung gần nghĩa."
    ],
    [
      "RAG",
      "Tìm nguồn và bổ sung vào context trước khi sinh đáp án."
    ],
    [
      "BM25",
      "Chấm độ khớp từ khóa có tính tần suất/độ dài."
    ],
    [
      "RRF",
      "Gộp thứ hạng từ nhiều danh sách."
    ],
    [
      "Grounding",
      "Các claim bám bằng chứng được phép."
    ],
    [
      "Citation",
      "Tham chiếu tới nguồn có thể kiểm tra."
    ],
    [
      "State / node / edge",
      "Dữ liệu hiện tại / bước xử lý / đường đi trong graph."
    ],
    [
      "Checkpoint",
      "Snapshot thực thi khi có saver; Studio hiện chưa cấu hình."
    ],
    [
      "Observation",
      "Đơn vị theo dõi một công việc trong observability."
    ],
    [
      "Idempotency",
      "Lặp yêu cầu không tạo thêm cùng một tác dụng đã xử lý."
    ]
  ],
  "categories": {
    "fullstack": "Full-stack",
    "rag": "RAG",
    "llm": "LLM",
    "graph": "LangGraph",
    "fuse": "Langfuse",
    "business": "Nghiệp vụ"
  }
};

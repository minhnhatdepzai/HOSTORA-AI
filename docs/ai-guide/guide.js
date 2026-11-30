(function () {
  'use strict';
  const data=window.HOSTORA_GUIDE;
  const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
  const normalize=v=>String(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'d').toLowerCase();
  const source=path=>'https://github.com/minhnhatdepzai/HOSTORA-AI/blob/'+data.revision+'/'+path;
  const anchor=path=>{const a=el('a',path,'source');a.href=source(path);a.target='_blank';a.rel='noopener noreferrer';return a;};
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let flowIndex=0,stepIndex=0,playing=false,timeout=null;
  function syncControls() {
    const last=stepIndex===data.flows[flowIndex].steps.length-1;
    $('#prev').disabled=$('#bottom-prev').disabled=stepIndex===0;
    $('#next').disabled=$('#bottom-next').disabled=last;
    $('#play').disabled=reduced.matches;
    $('#play').textContent=reduced.matches?'Dùng nút đọc từng bước':playing?'Tạm dừng':last?'Chạy lại từ đầu':'Chạy chậm';
    $('#play').setAttribute('aria-pressed',String(playing));
    $('#player').classList.toggle('playing',playing);
  }
  function stop() {if(timeout!==null)clearTimeout(timeout);timeout=null;playing=false;syncControls();}
  function align() {
    const list=$('#flow-steps'),item=list.children[stepIndex];
    if(item)list.scrollTo({left:Math.max(0,item.offsetLeft-(list.clientWidth-item.offsetWidth)/2),behavior:'auto'});
  }
  function showStep(index) {
    const f=data.flows[flowIndex];stepIndex=Math.max(0,Math.min(f.steps.length-1,index));const s=f.steps[stepIndex];
    $('#step-count').textContent='Bước '+(stepIndex+1)+' / '+f.steps.length;
    for(const key of ['label','story','input','process','output','why']) $('#step-'+key).textContent=s[key];
    $('#step-source').href=source(s.source);$('#step-source').textContent='Đọc source: '+s.source+' ↗';
    $$('#flow-steps button').forEach((button,i)=>{button.setAttribute('aria-pressed',String(i===stepIndex));button.parentElement.classList.toggle('current',i===stepIndex);if(i===stepIndex)button.setAttribute('aria-current','step');else button.removeAttribute('aria-current');});
    syncControls();align();
  }
  function manual(index) {stop();showStep(index);$('#player-status').textContent='Đang xem bước '+(stepIndex+1)+'. Bạn có thể đọc theo nhịp của mình.';}
  function schedule() {timeout=setTimeout(()=>{timeout=null;showStep(stepIndex+1);if(stepIndex===data.flows[flowIndex].steps.length-1){stop();$('#player-status').textContent='Đã đi hết luồng. Chọn luồng khác hoặc chạy lại.';}else if(playing)schedule();},Number($('#speed').value));}
  function selectFlow(index) {
    stop();flowIndex=index;const f=data.flows[index];$('#flow-name').textContent=f.title;$('#flow-intro').textContent=f.intro;
    $('#flow-steps').replaceChildren(...f.steps.map((s,i)=>{const li=el('li'),b=el('button');b.type='button';b.setAttribute('aria-controls','step-story step-input step-output');b.append(el('span',String(i+1).padStart(2,'0'),'number'),el('span',s.label));b.addEventListener('click',()=>manual(i));li.append(b);return li;}));
    $$('#flow-picker button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));showStep(0);$('#player-status').textContent='Mô phỏng bằng dữ liệu giả. Chọn bước hoặc bấm Chạy.';
  }
  $('#flow-picker').replaceChildren(...data.flows.map((f,i)=>{const b=el('button',f.label);b.type='button';b.dataset.flow=f.id;b.setAttribute('aria-pressed',String(i===0));b.addEventListener('click',()=>selectFlow(i));return b;}));
  $('#play').addEventListener('click',()=>{if(reduced.matches)return;if(playing){stop();$('#player-status').textContent='Đã tạm dừng.';return;}if(stepIndex===data.flows[flowIndex].steps.length-1)showStep(0);playing=true;syncControls();schedule();$('#player-status').textContent='Đang chạy; bấm Tạm dừng để đọc kỹ.';});
  $('#prev').addEventListener('click',()=>manual(stepIndex-1));$('#next').addEventListener('click',()=>manual(stepIndex+1));$('#restart').addEventListener('click',()=>manual(0));
  $('#bottom-prev').addEventListener('click',()=>{manual(stepIndex-1);$('.step-story').scrollIntoView({block:'start'});});$('#bottom-next').addEventListener('click',()=>{manual(stepIndex+1);$('.step-story').scrollIntoView({block:'start'});});
  $('#speed').addEventListener('change',()=>{if(playing){clearTimeout(timeout);schedule();}});
  reduced.addEventListener('change',()=>{if(reduced.matches)stop();syncControls();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing){stop();$('#player-status').textContent='Đã dừng khi ẩn thẻ.';}});
  if('IntersectionObserver' in window)new IntersectionObserver(entries=>{if(!entries[0].isIntersecting&&playing){stop();$('#player-status').textContent='Đã dừng khi luồng ra ngoài màn hình.';}}).observe($('#player'));
  if('ResizeObserver' in window)new ResizeObserver(align).observe($('#flow-steps'));else window.addEventListener('resize',align);
  selectFlow(0);

  const chapters=$$('.chapter');
  function syncChapters(){const all=chapters.every(x=>x.open);$('#expand-chapters').textContent=all?'Thu toàn bộ bài':'Mở toàn bộ bài';$('#expand-chapters').setAttribute('aria-expanded',String(all));}
  chapters.forEach(x=>x.addEventListener('toggle',syncChapters));$('#expand-chapters').addEventListener('click',()=>{const open=!chapters.every(x=>x.open);chapters.forEach(x=>{x.open=open;});syncChapters();});

  const docs=[{id:'D1',title:'Khuyến nghị SSL',cos:.86,lex:8,authority:.9},{id:'D2',title:'DNS và tên miền',cos:.68,lex:2,authority:.8},{id:'D3',title:'Chủ đề khác',cos:.12,lex:0,authority:1},{id:'D4',title:'Backup / SSL',cos:.76,lex:4,authority:.85}];
  function rankDocs(){
    const hybrid=$('#rag-mode').value==='hybrid',gate=$('#signal-gate').checked;
    const semantic=[...docs].sort((a,b)=>b.cos-a.cos),lexical=[...docs].sort((a,b)=>b.lex-a.lex),maximum=Math.max(...docs.map(d=>d.lex),1);
    const ranked=docs.filter(d=>!gate||d.lex>0||(hybrid&&d.cos>=.5)).map(d=>({...d,score:hybrid?.65/(60+semantic.indexOf(d)+1)+.35/(60+lexical.indexOf(d)+1)+d.authority*.0005:d.lex/maximum*.95+d.authority*.05})).sort((a,b)=>b.score-a.score);
    $('#rag-results').replaceChildren(...ranked.map(d=>{const li=el('li',d.id+' · '+d.title);li.dataset.doc=d.id;li.append(el('small','Điểm giả: '+d.score.toFixed(6)));return li;}));
    $('#rag-note').textContent=gate?'Gate đề xuất loại D3 vì không có tín hiệu ở ngưỡng minh họa. Đây là cách thử ý tưởng, chưa phải thay đổi backend hoặc ngưỡng đã được đánh giá.':'D3 vẫn có thứ hạng dù BM25 = 0'+(hybrid?' và cosine rất thấp. RRF trên danh sách đầy đủ cộng authority vẫn tạo score.':' vì authority vẫn đóng góp 0,05 vào score fallback.')+' Top-k có phần tử không chứng minh có nguồn trả lời.';
    $('#rag-formula').textContent=hybrid?'0,65/(60 + r_sem) + 0,35/(60 + r_lex) + authority × 0,0005':'(BM25 / max(BM25, 1)) × 0,95 + authority × 0,05';
  }
  $('#rag-mode').addEventListener('change',rankDocs);$('#signal-gate').addEventListener('change',rankDocs);rankDocs();
  const studioCases={
    good:{mode:'local-ai',actions:['structuredChat soạn JSON','unsupportedStudioClaims không phát hiện lỗi','auditSiteBrief đạt'],note:'write_copy trả state bình thường → recommend_hosting chạy. Audit đạt là một kiểm tra, chưa là bảo đảm tuyệt đối mọi claim.'},
    repair:{mode:'local-ai',actions:['Soạn draft có claim chưa có nguồn','Gọi repair một lượt','Kiểm lại claim và audit đạt'],note:'Repair và audit nằm trong write_copy. Chúng không phải node thứ ba/thứ tư trong graph.'},
    audit:{mode:'template-fallback',actions:['Draft qua kiểm claim tất định','auditSiteBrief không đạt','buildFallbackBrief từ idea'],note:'Dùng template nhưng vẫn đi qua recommend_hosting nếu write_copy trả bình thường. UI nhận mode/notice thật.'},
    offline:{mode:'template-fallback',actions:['Gọi model gặp LocalAiError','catch lỗi local AI','buildFallbackBrief từ idea'],note:'Fallback local, không gọi cloud AI. Node recommendation vẫn dùng code; không bịa benchmark/model đang phục vụ.'},
    bug:{mode:null,actions:['Exception không phải LocalAiError','Ném lỗi khỏi write_copy','Route trả lỗi 503'],note:'Không phải mọi lỗi đều có fallback. Nhánh exception này không hoàn thành node recommend_hosting.'}
  };
  function studio(){const s=studioCases[$('#studio-case').value],failed=s.mode===null;$('#studio-internal').replaceChildren(...s.actions.map(t=>el('li',t)));$('#studio-note').textContent=s.note;$$('#studio-path [data-node]').forEach(n=>{const active=n.dataset.node==='write_copy'||!failed;n.classList.toggle('active',active);n.classList.toggle('skipped',!active);});$('#studio-state').textContent=JSON.stringify({example_only:true,registered_nodes:['write_copy','recommend_hosting'],generationMode:s.mode,recommendations:failed?null:['gói-demo-A','gói-demo-B'],http_status:failed?503:200,checkpointer_configured:false},null,2);}
  $('#studio-case').addEventListener('change',studio);studio();
  const eventCases={
    run:{name:'hostora-site-studio-run',type:'chain',metadata:{feature:'website-studio',generation_mode:'local-ai',recommendation_count:2,latency_ms:12400,anonymous_session_id:'synthetic-session',content_capture:false},note:'Observation được tạo sau workflow. 12.400ms là metadata giả của thời gian ứng dụng đã đo, không khẳng định span capture dài 12.400ms. Không có child span model được tự tạo ở đây.'},
    funnel:{name:'hostora-conversion-funnel',type:'span',metadata:{feature:'website-studio',funnel_step:'checkout_started',anonymous_session_id:'synthetic-session'},note:'Đây là một event bước hành trình. Nó chưa chứng minh đã thanh toán, tỷ lệ chuyển đổi hay doanh thu; cần backend giao dịch và định nghĩa phép đo riêng.'},
    feedback:{name:'hostora-site-studio-feedback',type:'span',metadata:{feature:'website-studio',feedback_rating:'needs_work',feedback_reason:'copy',generation_mode:'template-fallback',revision_count:1,content_capture:false},note:'Rating/reason hiện nằm trong metadata observation. Không tự gắn thành score evaluator hoặc calibrated judge. Phản hồi vẫn cần đối chiếu ví dụ cụ thể.'},
    off:{name:'Không tạo observation',type:null,metadata:null,note:'Thiếu cấu hình thì capture return sớm; register không khởi tạo exporter. Có package trong repo không chứng minh Langfuse đang kết nối. Trang học không đọc hoặc yêu cầu khóa thật.'}
  };
  function event(){const e=eventCases[$('#event-kind').value];$('#event-name').textContent=e.name;$('#event-note').textContent=e.note;$('#event-json').textContent=JSON.stringify({example_only:true,emitted:e.type!==null,name:e.name,asType:e.type,metadata:e.metadata},null,2);}
  $('#event-kind').addEventListener('change',event);event();

  const key='hostora-fieldnotes-progress-v1';let learned=new Set(),storage=true,category='all';
  try{const saved=JSON.parse(localStorage.getItem(key)||'[]');if(Array.isArray(saved))learned=new Set(saved.filter(id=>data.questions.some(q=>q.id===id)));}catch{storage=false;}
  function progress(){try{localStorage.setItem(key,JSON.stringify([...learned]));}catch{storage=false;}$('#progress-text').textContent=learned.size+' / 48';$('#progress').value=learned.size;if(!storage)$('#storage-note').textContent='Trình duyệt chặn lưu. Bạn vẫn ôn được trong phiên này.';}
  function syncAnswers(){const visible=$$('.question:not([hidden])'),all=visible.length>0&&visible.every(x=>x.open);$('#expand-answers').setAttribute('aria-expanded',String(all));$('#expand-answers').textContent=all?'Thu đáp án đang lọc':'Mở đáp án đang lọc';$('#expand-answers').disabled=!visible.length;}
  function filter(){const words=normalize($('#search').value.trim()).split(/\s+/).filter(Boolean),review=$('#review').value;let count=0;data.questions.forEach(q=>{const hay=normalize([q.title,q.answer,q.deep,q.detail,q.pitfall,data.categories[q.category]].join(' '));const visible=(category==='all'||category===q.category)&&words.every(w=>hay.includes(w))&&(review==='all'||(review==='learned'?learned.has(q.id):!learned.has(q.id)));$('#q-'+q.id).hidden=!visible;if(visible)count++;});$('#question-count').textContent=count+' / 48 câu';$('#empty').hidden=count>0;syncAnswers();}
  $('#categories').replaceChildren(...[['all','Tất cả'],...Object.entries(data.categories)].map(([id,label])=>{const b=el('button',label+(id==='all'?'':' · 8'));b.type='button';b.dataset.category=id;b.setAttribute('aria-pressed',String(id===category));b.addEventListener('click',()=>{category=id;$$('#categories button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));filter();});return b;}));
  $('#questions').replaceChildren(...data.questions.map(q=>{
    const details=el('details',undefined,'question');details.id='q-'+q.id;const summary=el('summary'),heading=el('span',q.title);heading.append(el('small',data.categories[q.category]));summary.append(el('span',String(q.id).padStart(2,'0'),'number'),heading,el('span','+','q-plus'));
    const body=el('div',undefined,'answer');body.append(el('span','Gợi ý trả lời · hãy nói bằng lời của bạn','eyebrow'),el('p',q.answer));const deep=el('div',undefined,'deep');deep.append(el('strong','Hỏi sâu: '+q.deep),el('p',q.detail));body.append(deep,el('p','Dễ nói sai: '+q.pitfall,'pitfall'));const foot=el('div',undefined,'answer-foot'),label=el('label'),input=el('input');input.type='checkbox';input.checked=learned.has(q.id);input.setAttribute('aria-label','Đánh dấu đã ôn câu '+q.id);input.addEventListener('change',()=>{if(input.checked)learned.add(q.id);else learned.delete(q.id);progress();filter();});label.append(input,document.createTextNode('Đã ôn'));foot.append(anchor(q.source),label);body.append(foot);details.append(summary,body);details.addEventListener('toggle',syncAnswers);return details;
  }));
  $('#search').addEventListener('input',filter);$('#review').addEventListener('change',filter);
  function resetFilters(){category='all';$('#search').value='';$('#review').value='all';$$('#categories button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.category==='all')));filter();}
  $('#clear-search').addEventListener('click',()=>{resetFilters();$('#search').focus();});$('#expand-answers').addEventListener('click',()=>{const items=$$('.question:not([hidden])'),open=!items.every(x=>x.open);items.forEach(x=>{x.open=open;});syncAnswers();});
  $('#reset-progress').addEventListener('click',()=>{if(learned.size&&!confirm('Xóa dấu đã ôn trong trình duyệt này?'))return;learned.clear();$$('.answer-foot input').forEach(x=>{x.checked=false;});progress();filter();});progress();filter();

  let practiceIndex=0,seconds=90,interval=null,deadline=0;
  function draw(){$('#timer').textContent=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');}
  function stopTimer(){if(interval!==null)clearInterval(interval);interval=null;}
  function practice(){stopTimer();seconds=90;draw();$('#practice-question').textContent=data.questions[practiceIndex].title;$('#practice-answer').textContent=data.questions[practiceIndex].answer;$('#practice-answer').hidden=true;$('#practice-reveal').setAttribute('aria-expanded','false');$('#timer-toggle').textContent='Bắt đầu 90 giây';$('#practice-status').textContent='';}
  $('#practice-next').addEventListener('click',()=>{practiceIndex=(practiceIndex+1+Math.floor(Math.random()*(data.questions.length-1)))%data.questions.length;practice();});
  $('#practice-reveal').addEventListener('click',()=>{const open=$('#practice-answer').hidden;$('#practice-answer').hidden=!open;$('#practice-reveal').setAttribute('aria-expanded',String(open));});
  $('#timer-toggle').addEventListener('click',()=>{if(interval!==null){seconds=Math.max(0,Math.ceil((deadline-Date.now())/1000));stopTimer();draw();$('#timer-toggle').textContent='Tiếp tục';return;}if(seconds===0)seconds=90;deadline=Date.now()+seconds*1000;$('#timer-toggle').textContent='Tạm dừng';interval=setInterval(()=>{seconds=Math.max(0,Math.ceil((deadline-Date.now())/1000));draw();if(seconds===0){stopTimer();$('#timer-toggle').textContent='Luyện lại';$('#practice-status').textContent='Hết 90 giây. Đối chiếu gợi ý và thử giải thích rõ hơn.';}},250);});practice();
  const quiz=[
    ['Chatbot HOSTORA hiện có chạy bằng LangGraph không?',['Có, mọi route AI đều qua graph.','Không; LangGraph hiện điều phối Website Studio.'],1,'Đọc call site: chatbot route dùng guard/RAG/Ollama trực tiếp; graph Studio có hai node.'],
    ['Nguồn K có BM25=0 có chắc bị loại khỏi kho chính không?',['Không; source hiện vẫn tạo rank/authority.','Có, mọi score=0 đều bị lọc trước RRF.'],0,'Cần test no-signal/no-answer; filter score>0 là đặc điểm của nguồn riêng U, không tự áp cho toàn kho chính.'],
    ['Giá gia hạn null nên hiểu thế nào?',['Là miễn phí.','Chưa có dữ liệu xác minh.'],1,'Không biến null thành 0. Total có thể null với reason khi kỳ tính cần gia hạn chưa biết.'],
    ['LangGraph compile() có tự bật resume sau crash không?',['Không; Studio hiện không có checkpointer.','Có, chỉ cần import thư viện.'],0,'Lưu project sau khi chạy xong khác snapshot thực thi giữa node.'],
    ['Capture run có latency_ms=12400 nghĩa observation dài 12,4 giây?',['Chắc chắn.','Không; đây là metadata thời gian đo trước capture.'],1,'Event được tạo sau workflow; không giả nó thành span bao trọn model hoặc có child span chưa instrument.'],
    ['Một câu chat “đã thanh toán” có quyền đổi paid không?',['Không; backend/provider và transaction xác nhận.','Có, model rất tự tin.'],0,'Quote/invoice/status/tồn kho do code có thẩm quyền, callback lặp phải được xử lý idempotent.']
  ];
  $('#quiz').replaceChildren(...quiz.map(([question,options,right,why],i)=>{const group=el('fieldset'),legend=el('legend',(i+1)+'. '+question),result=el('p',undefined,'quiz-result');result.hidden=true;result.id='quiz-result-'+i;result.setAttribute('role','status');options.forEach((text,j)=>{const label=el('label'),input=el('input');input.type='radio';input.name='quiz-'+i;input.value=String(j);input.setAttribute('aria-describedby',result.id);input.addEventListener('change',()=>{result.hidden=false;result.dataset.result=j===right?'correct':'retry';result.textContent=(j===right?'Đúng. ':'Chưa đúng. ')+why;});label.append(input,el('span',text));group.append(label);});group.prepend(legend);group.append(result);return group;}));
  const paths=[...new Set([...data.chapters.map(x=>x.source),...data.questions.map(x=>x.source)])];$('#source-links').replaceChildren(...paths.map(anchor));
  function openHash(){const target=document.getElementById(location.hash.slice(1));if(target?.classList.contains('chapter'))target.open=true;if(target?.classList.contains('question')){resetFilters();target.open=true;}if(target?.matches('details'))target.scrollIntoView();}
  window.addEventListener('hashchange',openHash);openHash();
  let printing=false,snapshot=[];
  window.addEventListener('beforeprint',()=>{if(printing)return;printing=true;stop();snapshot=$$('details').map(item=>({item,open:item.open,hidden:item.hidden}));snapshot.forEach(({item})=>{item.open=true;item.hidden=false;});});
  window.addEventListener('afterprint',()=>{if(!printing)return;printing=false;snapshot.forEach(({item,open,hidden})=>{item.open=open;item.hidden=hidden;});syncAnswers();syncChapters();});
  $('#print').addEventListener('click',()=>window.print());
  if('IntersectionObserver' in window){const observer=new IntersectionObserver(entries=>{const visible=entries.filter(e=>e.isIntersecting).sort((a,b)=>a.boundingClientRect.top-b.boundingClientRect.top);if(!visible.length)return;$$('.sidebar nav a').forEach(a=>{if(a.hash==='#'+visible[0].target.id)a.setAttribute('aria-current','location');else a.removeAttribute('aria-current');});},{rootMargin:'-130px 0px -50% 0px'});$$('.section').forEach(x=>observer.observe(x));}
}());

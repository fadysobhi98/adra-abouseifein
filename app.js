/* كنيسة العذراء وأبي سيفين - قباء · v1.0 */
(function(){
"use strict";
const SUPA = window.supabase.createClient(window.KANESSA.url, window.KANESSA.anonKey);
const $ = s => document.querySelector(s);
const view = $('#view');
const esc = s => String(s??'').replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const LS = {
  get(k, d){ try{ const v = localStorage.getItem('kanessa.'+k); return v===null? d : JSON.parse(v);}catch(e){return d} },
  set(k, v){ try{ localStorage.setItem('kanessa.'+k, JSON.stringify(v)); }catch(e){} }
};
function toast(msg){ const t=document.createElement('div'); t.className='toast'; t.textContent=msg; document.body.appendChild(t); setTimeout(()=>t.remove(), 2400); }
function modal(html){ const b=document.createElement('div'); b.className='modal-back'; b.innerHTML=`<div class="modal">${html}</div>`; b.addEventListener('click',e=>{if(e.target===b)b.remove()}); document.body.appendChild(b); return b; }

/* ---------------- Bible data ---------------- */
let INDEX = null;
const bookCache = {};
async function loadIndex(){ if(!INDEX){ INDEX = await (await fetch('data/index.json')).json(); } return INDEX; }
async function loadBook(i){ if(!bookCache[i]){ bookCache[i] = await (await fetch(`data/bible/${String(i).padStart(2,'0')}.json`)).json(); } return bookCache[i]; }
const norm = s => s.replace(/[ً-ْٰۖ-ٰ۟-ۚ]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ؤ/g,'و').replace(/ئ/g,'ي').replace(/ة/g,'ه');
const DAY_VERSES = [[43,3,16],[19,23,1],[50,4,8],[20,16,33],[45,8,28],[19,119,105],[40,11,28],[58,13,5],[19,37,5],[45,12,9],[40,6,33],[19,46,1],[59,1,5],[43,14,27],[20,3,5],[19,27,1],[45,5,8],[58,11,1],[19,91,1],[40,7,7],[50,1,6],[43,8,12],[19,34,8],[58,4,16],[40,28,20],[19,119,114],[45,12,2],[43,16,33],[19,62,1],[49,2,8]];
function dayOfYear(){ const n=new Date(), s=new Date(n.getFullYear(),0,0); return Math.floor((n-s)/864e5); }

/* ---------------- plan ---------------- */
function planFor(doy){
  // 1189 chapters linear over 365 days
  const total=1189, start=Math.floor((doy-1)*total/365), end=Math.floor(doy*total/365);
  return {start, end:Math.max(end,start+1)};
}
async function planRefs(){
  const idx = await loadIndex(); const {start,end}=planFor(dayOfYear());
  const refs=[]; let acc=0;
  for(const b of idx.books){ for(let c=1;c<=b.ch;c++){ const gi=acc++; if(gi>=start&&gi<end) refs.push({b:b.i,n:b.n,c}); } if(refs.length>=end-start) break; }
  return refs;
}

/* ---------------- auth ---------------- */
function hashUser(u){ let h=5381; const s='kanessa|'+u; for(let i=0;i<s.length;i++){ h=((h<<5)+h+s.charCodeAt(i))>>>0; } return 'k'+h.toString(36)+'@gmail.com'; }
let ME = null; // {session, servant}
async function refreshMe(){
  const {data:{session}} = await SUPA.auth.getSession();
  ME = {session, servant:null};
  if(session){
    const {data} = await SUPA.from('church_servants').select('*').eq('user_id', session.user.id).maybeSingle();
    ME.servant = data||null;
  }
  return ME;
}
SUPA.auth.onAuthStateChange(()=>{ ME=null; });

/* ---------------- reminders engine ---------------- */
function checkReminders(items){
  const now = Date.now();
  const soon1h=[], soon24h=[];
  for(const r of items||[]){
    const t = new Date(r.remind_at||r.starts_at).getTime();
    const d = t-now;
    if(d>0 && d<=3600e3) soon1h.push(r);
    else if(d>3600e3 && d<=24*3600e3) soon24h.push(r);
  }
  return {soon1h, soon24h};
}
function fmtWhen(iso){ const d=new Date(iso); return d.toLocaleDateString('ar-EG',{weekday:'long', day:'numeric', month:'long'})+' - '+d.toLocaleTimeString('ar-EG',{hour:'numeric',minute:'2-digit'}); }
async function notifyPermission(){ try{ if('Notification' in window && Notification.permission==='default') await Notification.requestPermission(); }catch(e){} }

/* ---------------- views ---------------- */
const V = {};

V.home = async () => {
  const idx = await loadIndex();
  let [b,c,v] = DAY_VERSES[dayOfYear()%DAY_VERSES.length];
  let book = await loadBook(b);
  if(!(book && book.c && book.c[c-1] && book.c[c-1][v-1])){ [b,c,v]=DAY_VERSES[0]; book = await loadBook(b); }
  const verse = book.c[c-1][v-1];
  const plan = await planRefs();
  const done = LS.get('plan.done.'+new Date().toISOString().slice(0,10), false);
  // reminders
  let remindHtml='';
  if(ME===null) await refreshMe().catch(()=>{});
  if(ME && ME.session && ME.servant && ME.servant.approved){
    const {data:rems} = await SUPA.from('church_reminders').select('*').eq('done',false).gte('remind_at', new Date().toISOString()).order('remind_at').limit(20);
    const {soon1h, soon24h} = checkReminders(rems);
    for(const r of soon1h) remindHtml += `<div class="banner">⏰ <b>باقي أقل من ساعة:</b> ${esc(r.title)} <span class="note">${fmtWhen(r.remind_at)}</span></div>`;
    for(const r of soon24h) remindHtml += `<div class="banner">🔔 <b>بكرة:</b> ${esc(r.title)} <span class="note">${fmtWhen(r.remind_at)}</span></div>`;
  }
  if(ME && ME.session && isStaff(ME.servant)){
    const {data:bm} = await SUPA.from('church_members').select('name,birth_date,class_id,service_id').not('birth_date','is',null);
    const my = ME.servant;
    const list=(bm||[]).filter(m=>my.is_admin||m.service_id===my.service_id).map(m=>({m,nb:nextBirthday(m.birth_date)})).filter(x=>x.nb&&x.nb.days<=7).sort((a,b)=>a.nb.days-b.nb.days);
    for(const x of list) remindHtml += `<div class="banner">🎂 <b>${esc(x.m.name)}</b> ${x.nb.days===0?'عيد ميلاده النهارده!':x.nb.days===1?'عيد ميلاده بكرة':'عيد ميلاده بعد '+x.nb.days+' أيام'} <span class="note">(هيكمل ${x.nb.turning})</span></div>`;
  }
  // upcoming priest appointments
  const {data:appts} = await SUPA.from('church_appointments').select('*').gte('starts_at', new Date().toISOString()).order('starts_at').limit(3);
  let apptHtml='';
  if(appts && appts.length){
    apptHtml = `<div class="card"><h2>مواعيد قريبة في الكنيسة</h2>` + appts.map(a=>`<div class="litem"><div class="li-main"><div class="li-t">${esc(a.priest_name)}</div><div class="li-s">${esc(a.title||'موعد')} · ${fmtWhen(a.starts_at)}</div></div></div>`).join('') + `</div>`;
  }
  // Church times are available on demand from a dedicated home-page button.
  const ct = copticToday();
  const synHtml = `<div class="card"><h2>📜 سنكسار اليوم</h2>
      <div class="note" style="margin-bottom:10px">${ct.d} ${COPTIC_MONTHS[ct.m-1]} - قصص القديسين جوه التطبيق</div>
      <button class="btn sm" id="synToday">اقرأ سنكسار النهارده</button>
      <button class="btn ghost sm" id="synAll" style="margin-right:8px">كل أيام السنة</button>
    </div>`;
  view.innerHTML = `
    ${remindHtml}
    <div class="card verse-day">
      <div class="pill gold">آية اليوم</div>
      <div class="vt" style="margin-top:12px">﴿ ${esc(verse)} ﴾</div>
      <div class="vr">${esc(book.n)} ${c}:${v}</div>
      <button class="btn ghost sm" id="openVerse" style="margin-top:10px">اقرأ الإصحاح</button>
    </div>
    <div class="card"><button class="btn block" id="churchTimes" style="font-size:17px;padding:15px">🕊️ مواعيد الكنيسة</button></div>
    ${synHtml}
    <div class="card">
      <h2>قراءة اليوم</h2>
      <div class="note" style="margin-bottom:10px">خطة قراءة الكتاب المقدس في سنة - النهارده ${plan.length} ${plan.length>2?'إصحاحات':'إصحاح'}:</div>
      ${plan.map(r=>`<button class="btn ghost sm plan-ch" data-b="${r.b}" data-c="${r.c}" style="margin:0 0 8px 8px">${esc(r.n)} ${r.c}</button>`).join('')}
      <div class="divider"></div>
      <button class="btn sm ${done?'ghost':''}" id="planDone">${done?'✓ خلصت قراءة النهارده':'خلصت قراءة النهارده'}</button>
    </div>
    ${apptHtml}
    <div class="card"><h2>أقسام التطبيق</h2>
      <div class="qgrid">
        <button class="qbtn" data-go="bible"><span class="qi">📖</span>الكتاب المقدس</button>
        <button class="qbtn" data-go="search"><span class="qi">🔍</span>بحث في الكتاب</button>
        <button class="qbtn" data-go="synax"><span class="qi">📜</span>السنكسار (قصص القديسين)</button>
        <button class="qbtn" data-go="agpeya"><span class="qi">🕯️</span>صلوات الأجبية</button>
        <button class="qbtn" data-go="favs"><span class="qi">⭐</span>آياتي المفضلة</button>
        <button class="qbtn" data-go="priests"><span class="qi">🙏</span>آباء الكهنة</button>
        <button class="qbtn" data-go="services"><span class="qi">🤝</span>خدمات الكنيسة</button>
      </div>
    </div>
    </div>`;
  $('#synToday').onclick=()=>go('synax',{m:ct.m,d:ct.d}); $('#synAll').onclick=()=>go('synax');
  $('#churchTimes').onclick=()=>go('massTimes');
  $('#openVerse').onclick = ()=> go('read', {b, c});
  document.querySelectorAll('.plan-ch').forEach(x=> x.onclick = ()=> go('read', {b:+x.dataset.b, c:+x.dataset.c}));
  $('#planDone').onclick = ()=>{ LS.set('plan.done.'+new Date().toISOString().slice(0,10), !done); V.home(); };
  document.querySelectorAll('[data-go]').forEach(x=> x.onclick = ()=> go(x.dataset.go));
};

V.bible = async (params)=>{
  const idx = await loadIndex();
  const t = (params && params.t) || 'ot';
  const books = t==='ot' ? idx.books.slice(0,39) : idx.books.slice(39);
  view.innerHTML = `
    <div class="testament">
      <button class="${t==='ot'?'on':''}" data-t="ot">العهد القديم</button>
      <button class="${t==='nt'?'on':''}" data-t="nt">العهد الجديد</button>
    </div>
    <div class="bgrid">
      ${books.map(b=>`<button class="bbook" data-b="${b.i}">${esc(b.n)}<small>${b.ch} ${b.ch>2?'إصحاح':'إصحاحان'}</small></button>`).join('')}
    </div>`;
  document.querySelectorAll('.testament button').forEach(x=> x.onclick=()=>V.bible({t:x.dataset.t}));
  document.querySelectorAll('.bbook').forEach(x=> x.onclick=()=>go('book',{b:+x.dataset.b}));
};

V.book = async ({b})=>{
  const idx = await loadIndex();
  const meta = idx.books.find(x=>x.i===b);
  const last = LS.get('lastread', null);
  view.innerHTML = `
    <div class="card">
      <h2>${esc(meta.n)}</h2>
      <div class="note" style="margin-bottom:12px">${meta.ch} إصحاح · ${b<=39?'العهد القديم':'العهد الجديد'}</div>
      <div class="note">📜 التفسير جوه التطبيق: افتح أي إصحاح واضغط "التفسير".</div>
      ${last && last.b===b ? `<button class="btn sm" id="resume" style="margin-right:8px">كمّل من إصحاح ${last.c}</button>`:''}
    </div>
    <div class="chgrid">${Array.from({length:meta.ch},(_,i)=>`<button data-c="${i+1}">${i+1}</button>`).join('')}</div>`;
  document.querySelectorAll('.chgrid button').forEach(x=> x.onclick=()=>go('read',{b,c:+x.dataset.c}));
  const r=$('#resume'); if(r) r.onclick=()=>go('read',{b, c:last.c});
};

V.read = async ({b,c})=>{
  const idx = await loadIndex();
  const meta = idx.books.find(x=>x.i===b);
  const book = await loadBook(b);
  const ch = book.c[c-1];
  const favs = LS.get('favs', []);
  const isFav = n => favs.some(f=>f.b===b&&f.c===c&&f.v===n);
  LS.set('lastread',{b,c});
  const size = LS.get('fontsize', 21);
  view.innerHTML = `
    <div class="reader-head">
      <button class="iconbtn" id="back">→</button>
      <div class="rh-title">${esc(meta.n)} · إصحاح ${c}</div>
      <button class="iconbtn" id="fsminus" title="تصغير الخط">أ-</button>
      <button class="iconbtn" id="fsplus" title="تكبير الخط">أ+</button>
    </div>
    <div class="row wrap" style="margin-bottom:12px; gap:6px">
      <button class="pill gold" id="tafBtn" style="cursor:pointer">📜 التفسير</button>
      <span class="pill">${ch.length} آية</span>
    </div>
    <div class="reader" style="font-size:${size}px">
      ${ch.map((t,i)=>`<span class="verse ${isFav(i+1)?'fav':''}" data-v="${i+1}"><span class="vnum">${i+1}</span> ${esc(t)}</span> `).join('')}
    </div>
    <div class="row" style="margin-top:18px">
      ${c>1?`<button class="btn ghost sm" id="prev">‹ إصحاح ${c-1}</button>`:'<span></span>'}
      <span class="spacer"></span>
      ${c<meta.ch?`<button class="btn ghost sm" id="next">إصحاح ${c+1} ›</button>`:''}
    </div>`;
  $('#back').onclick = ()=>go('book',{b});
  $('#tafBtn').onclick = ()=>go('tafsir',{b,c});
  $('#fsminus').onclick = ()=>{ LS.set('fontsize', Math.max(16, size-2)); V.read({b,c}); };
  $('#fsplus').onclick = ()=>{ LS.set('fontsize', Math.min(32, size+2)); V.read({b,c}); };
  const p=$('#prev'); if(p) p.onclick=()=>go('read',{b,c:c-1});
  const n=$('#next'); if(n) n.onclick=()=>go('read',{b,c:c+1});
  let actEl=null;
  document.querySelectorAll('.verse').forEach(el=>{
    el.onclick = ()=>{
      if(actEl) actEl.remove();
      const v = +el.dataset.v;
      actEl = document.createElement('div');
      actEl.className='vact';
      actEl.innerHTML = `
        <button class="gold" id="va-fav">${isFav(v)?'★ شيل من المفضلة':'☆ مفضلة'}</button>
        <button id="va-copy">📋 نسخ</button>
        <button id="va-x">✕</button>`;
      document.body.appendChild(actEl);
      $('#va-x').onclick=()=>{actEl.remove(); actEl=null;};
      $('#va-copy').onclick=async()=>{
        const txt = `${meta.n} ${c}:${v} - ${ch[v-1]}`;
        try{ await navigator.clipboard.writeText(txt); toast('اتنسخت الآية'); }catch(e){ toast(txt); }
      };
      $('#va-fav').onclick=()=>{
        let favs2 = LS.get('favs', []);
        if(isFav(v)) favs2 = favs2.filter(f=>!(f.b===b&&f.c===c&&f.v===v));
        else favs2.push({b,c,v});
        LS.set('favs', favs2);
        actEl.remove(); actEl=null; V.read({b,c});
      };
    };
  });
};

V.favs = async ()=>{
  const favs = LS.get('favs', []);
  if(!favs.length){ view.innerHTML = `<div class="empty">لسه مفيش آيات مفضلة.<br>دوس على أي آية أثناء القراءة واختار "مفضلة".</div>`; return; }
  const idx = await loadIndex();
  const parts = [];
  for(const f of favs){
    const book = await loadBook(f.b);
    const meta = idx.books.find(x=>x.i===f.b);
    const t = book.c[f.c-1][f.v-1];
    parts.push(`<div class="sresult"><div class="sr-ref">${esc(meta.n)} ${f.c}:${f.v}</div>${esc(t)}<div style="margin-top:8px"><button class="btn ghost sm fav-open" data-b="${f.b}" data-c="${f.c}">افتح</button> <button class="btn ghost sm fav-del" data-b="${f.b}" data-c="${f.c}" data-v="${f.v}">شيل</button></div></div>`);
  }
  view.innerHTML = `<div class="card"><h2>⭐ آياتي المفضلة</h2></div>` + parts.join('');
  document.querySelectorAll('.fav-open').forEach(x=>x.onclick=()=>go('read',{b:+x.dataset.b,c:+x.dataset.c}));
  document.querySelectorAll('.fav-del').forEach(x=>x.onclick=()=>{
    LS.set('favs', LS.get('favs',[]).filter(f=>!(f.b==+x.dataset.b&&f.c==+x.dataset.c&&f.v==+x.dataset.v)));
    V.favs();
  });
};

V.search = async ()=>{
  view.innerHTML = `
    <div class="card"><h2>🔍 بحث في الكتاب المقدس</h2>
      <input type="text" id="q" placeholder="اكتب كلمة أو جزء من آية..." autocomplete="off">
      <div class="note">البحث بيتجاهل التشكيل وهمزات الألف عشان يلاقي الآية بسهولة.</div>
      <div id="sprog"></div><div id="sout"></div>
    </div>`;
  const q = $('#q'); q.focus();
  let runId = 0;
  const doSearch = async ()=>{
    const query = q.value.trim(); const my = ++runId;
    const out = $('#sout'), prog = $('#sprog');
    if(query.length < 2){ out.innerHTML=''; prog.innerHTML=''; return; }
    const idx = await loadIndex();
    const nq = norm(query);
    let results = 0; out.innerHTML='';
    for(let bi=0; bi<idx.books.length; bi++){
      if(my!==runId) return;
      const meta = idx.books[bi];
      prog.innerHTML = `<div class="progress"><i style="width:${Math.round(100*bi/idx.books.length)}%"></i></div>`;
      const book = await loadBook(meta.i);
      for(let ci=0; ci<book.c.length; ci++){
        for(let vi=0; vi<book.c[ci].length; vi++){
          const t = book.c[ci][vi];
          if(norm(t).includes(nq)){
            results++;
            if(results<=80){
              const hl = esc(t).replace(new RegExp(esc(query).replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'g'), m=>`<mark>${m}</mark>`);
              out.insertAdjacentHTML('beforeend', `<div class="sresult" data-b="${meta.i}" data-c="${ci+1}"><div class="sr-ref">${esc(meta.n)} ${ci+1}:${vi+1}</div>${hl}</div>`);
            }
          }
        }
      }
    }
    prog.innerHTML = `<div class="note">${results} نتيجة${results>80?' (أول 80 بس المعروضين)':''}</div>`;
    out.querySelectorAll('.sresult').forEach(x=> x.onclick=()=>go('read',{b:+x.dataset.b, c:+x.dataset.c}));
  };
  let deb=null;
  q.addEventListener('input', ()=>{ clearTimeout(deb); deb=setTimeout(doSearch, 500); });
};

const AGPEYA_HOURS = [
  ['01','صلاة باكر','تُقال بعد الاستيقاظ (الساعة 6 صباحًا)','🌅'],
  ['03','صلاة الساعة الثالثة','الساعة 9 صباحًا','🕘'],
  ['06','صلاة الساعة السادسة','الساعة 12 ظهرًا','🕛'],
  ['09','صلاة الساعة التاسعة','الساعة 3 عصرًا','🕒'],
  ['11','صلاة الغروب','الساعة الحادية عشر - قبل حلول الليل','🌇'],
  ['12','صلاة النوم','تُقال عند حلول المساء','🌙'],
  ['00','صلاة نصف الليل','قبل منتصف الليل','🌌'],
  ['13','صلاة الستار','ساعة المساء (ستار الظلمة) - في الصوم','🌃'],
];
V.agpeya = async ()=>{
  view.innerHTML = `
    <div class="card"><h2>🕯️ الأجبية - كتاب السبع صلوات</h2>
      <div class="note">كلمة "أجبية" قبطية ومعناها "كتاب السواعي". كل ساعة ليها فكرة من حياة السيد المسيح. النصوص الكاملة جوه التطبيق.</div>
    </div>
    ${AGPEYA_HOURS.map(h=>`<button class="hour" data-h="${h[0]}"><span class="h-ic">${h[3]}</span><span><div class="h-t">${h[1]}</div><div class="h-s">${h[2]}</div></span></button>`).join('')}
    <button class="hour" id="otherPr"><span class="h-ic">📿</span><span><div class="h-t">صلوات أخرى</div><div class="h-s">قبل وبعد التناول، المذاكرة، الأكل، الاعتراف وغيرها</div></span></button>
    <div class="card"><div class="note">الأوقات تقريبية - لو صلّيت قبلها أو بعدها شوية عادي، الله ينظر إلى القلب.</div></div>`;
  document.querySelectorAll('.hour[data-h]').forEach(x=> x.onclick=()=>go('agpeyaHour',{h:x.dataset.h}));
  $('#otherPr').onclick=()=>go('prayers');
};

let OTHER_PR=null;
async function loadOther(){ if(!OTHER_PR) OTHER_PR = await (await fetch('data/prayers/other.json')).json(); return OTHER_PR; }
V.prayers = async ()=>{
  const g = await loadOther();
  view.innerHTML = `
    <div class="reader-head"><button class="iconbtn" id="back">→</button><div class="rh-title">📿 صلوات أخرى</div></div>
    ${g.map(grp=>`<div class="card"><h2>${esc(grp.t)}</h2>${grp.items.map(it=>`<button class="hour" data-p="${it.id}"><span class="h-ic">🕯️</span><span><div class="h-t">${esc(it.t)}</div></span></button>`).join('')}</div>`).join('')}`;
  $('#back').onclick=()=>go('agpeya');
  document.querySelectorAll('.hour[data-p]').forEach(x=> x.onclick=()=>go('prayer',{id:x.dataset.p}));
};
V.prayer = async ({id})=>{
  const g = await loadOther();
  let it=null; g.forEach(grp=> grp.items.forEach(i=>{ if(i.id===id) it=i; }));
  if(!it) return V.prayers();
  const size = LS.get('fontsize', 21);
  view.innerHTML = `
    <div class="reader-head">
      <button class="iconbtn" id="back">→</button>
      <div class="rh-title">🕯️ ${esc(it.t)}</div>
      <button class="iconbtn" id="fsminus">أ-</button>
      <button class="iconbtn" id="fsplus">أ+</button>
    </div>
    <div class="reader" style="font-size:${size}px">${it.p.map(p=>`<p class="ag-p">${esc(p)}</p>`).join('')}</div>`;
  $('#back').onclick=()=>go('prayers');
  $('#fsminus').onclick=()=>{ LS.set('fontsize', Math.max(16, size-2)); V.prayer({id}); };
  $('#fsplus').onclick=()=>{ LS.set('fontsize', Math.min(32, size+2)); V.prayer({id}); };
};

V.agpeyaHour = async ({h})=>{
  const doc = await (await fetch(`data/agpeya/${h}.json`)).json();
  const size = LS.get('fontsize', 21);
  view.innerHTML = `
    <div class="reader-head">
      <button class="iconbtn" id="back">→</button>
      <div class="rh-title">${doc.i} ${esc(doc.n)}</div>
      <button class="iconbtn" id="fsminus" title="تصغير الخط">أ-</button>
      <button class="iconbtn" id="fsplus" title="تكبير الخط">أ+</button>
    </div>
    <div class="note" style="margin-bottom:10px">${esc(doc.d)}</div>
    <div class="reader" style="font-size:${size}px">
      ${doc.s.map(sec=>`${sec.t?`<div class="ag-h">${esc(sec.t)}</div>`:''}${sec.p.map(p=>`<p class="ag-p">${esc(p)}</p>`).join('')}`).join('')}
    </div>`;
  $('#back').onclick = ()=>go('agpeya');
  $('#fsminus').onclick = ()=>{ LS.set('fontsize', Math.max(16, size-2)); V.agpeyaHour({h}); };
  $('#fsplus').onclick = ()=>{ LS.set('fontsize', Math.min(32, size+2)); V.agpeyaHour({h}); };
};

V.massTimes = async ()=>{
  const {data:masses, error} = await SUPA.from('church_mass_times').select('*').order('sort_order');
  if(error) throw error;
  if(ME===null) await refreshMe().catch(()=>{});
  const isAdminUser = ME && ME.servant && ME.servant.is_admin;
  view.innerHTML = `
    <div class="reader-head"><button class="iconbtn" id="back">→</button><div class="rh-title">🕊️ مواعيد الكنيسة</div>${isAdminUser?'<button class="btn ghost sm" id="massEdit">✏️ عدّل</button>':''}</div>
    <div class="card"><h2>مواعيد القداسات</h2>
      ${(masses&&masses.length)?masses.map(m=>`<div class="litem"><div class="li-main"><div class="li-t">${esc(m.day_label)}</div><div class="li-s">${esc(m.time_label)}${m.note?' · '+esc(m.note):''}</div></div></div>`).join(''):'<div class="note">المواعيد هتتحدد قريب</div>'}
    </div>
    <div class="note" style="text-align:center">قد تتغير المواعيد حسب المناسبات والأصوام. للتأكيد تابع إعلانات الكنيسة.</div>`;
  $('#back').onclick=()=>go('home');
  const edit=$('#massEdit'); if(edit) edit.onclick=()=>go('massedit');
};

V.massedit = async ()=>{
  if(ME===null) await refreshMe().catch(()=>{});
  const s = ME && ME.servant;
  if(!ME || !ME.session || !s || !s.is_admin){ go('home'); return; }
  const {data:masses} = await SUPA.from('church_mass_times').select('*').order('sort_order');
  view.innerHTML = `
    <div class="reader-head"><button class="iconbtn" id="back">→</button><div class="rh-title">🕊️ تعديل مواعيد القداسات</div></div>
    ${(masses||[]).map(m=>`<div class="litem"><div class="li-main"><div class="li-t">${esc(m.day_label)}</div><div class="li-s">${esc(m.time_label)}${m.note?' · '+esc(m.note):''}</div></div><button class="iconbtn del-m" data-id="${m.id}" title="مسح">🗑️</button></div>`).join('')}
    <div class="card"><h2>إضافة موعد</h2>
      <label>اليوم</label><input type="text" id="m-day" placeholder="مثل: الاتنين">
      <label>الميعاد</label><input type="text" id="m-time" placeholder="مثل: من 7 لـ 9 الصبح">
      <label>ملاحظة (اختياري)</label><input type="text" id="m-note" placeholder="مثل: قداس أسبوعي">
      <button class="btn block" id="m-add" style="margin-top:12px">ضيف الموعد</button>
    </div>`;
  $('#back').onclick=()=>go('home');
  document.querySelectorAll('.del-m').forEach(x=> x.onclick=async()=>{
    await SUPA.from('church_mass_times').delete().eq('id', x.dataset.id);
    toast('اتمسح'); V.massedit();
  });
  $('#m-add').onclick = async()=>{
    const day=$('#m-day').value.trim(), time=$('#m-time').value.trim(), note=$('#m-note').value.trim();
    if(!day||!time){ toast('اكتب اليوم والميعاد'); return; }
    const maxSort=(masses||[]).reduce((a,m)=>Math.max(a,m.sort_order||0),0);
    const {error}=await SUPA.from('church_mass_times').insert({day_label:day, time_label:time, note:note||null, sort_order:maxSort+1});
    if(error){ toast('حصلت مشكلة'); return; }
    toast('اتضاف'); V.massedit();
  };
};

V.priests = async ()=>{
  const {data:priests} = await SUPA.from('church_priests').select('*').order('sort_order');
  const {data:appts} = await SUPA.from('church_appointments').select('*').gte('starts_at', new Date(Date.now()-3*3600e3).toISOString()).order('starts_at').limit(50);
  view.innerHTML = `
    <div class="card"><h2>🙏 آباء الكهنة</h2>
      <div class="note">مواعيد تواجد الآباء في الكنيسة (للاعتراف والمشورة)</div>
    </div>
    ${(priests||[]).map(p=>`
      <div class="litem"><div class="li-main">
        <div class="li-t">${esc(p.name)}</div>
        <div class="li-s">${esc(p.times)||'المواعيد هتتحدد قريب'}</div>
      </div></div>`).join('')}
    <div class="card"><h2>📅 المواعيد المسجلة</h2>
      ${(appts&&appts.length)? appts.map(a=>`<div class="litem"><div class="li-main"><div class="li-t">${esc(a.priest_name)}</div><div class="li-s">${esc(a.title||'موعد')} · ${fmtWhen(a.starts_at)}${a.ends_at?' لغاية '+new Date(a.ends_at).toLocaleTimeString('ar-EG',{hour:'numeric',minute:'2-digit'}):''}</div>${a.notes?`<div class="li-s">${esc(a.notes)}</div>`:''}</div></div>`).join('') : '<div class="empty">مفيش مواعيد مسجلة حاليًا</div>'}
    </div>`;
};

V.church = async ()=>{
  view.innerHTML = `
    <div class="card" style="text-align:center">
      <div style="font-size:42px">⛪</div>
      <h2>كنيسة العذراء مريم والشهيد أبي سيفين</h2>
      <div class="note">أرثوذكسية - مدينة قباء، آخر طريق جسر السويس (أمام السكة الحديد)، أمام سوق القنال الدولي، القاهرة</div>
      <div style="margin-top:12px"><a class="btn sm" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('كنيسة العذراء وأبي سيفين قباء جسر السويس')}">📍 افتح المكان على الخريطة</a></div>
    </div>
    <div class="card"><h2>عن الكنيسة</h2>
      <div class="note" style="line-height:2">
        اتافتتحت في ديسمبر 2003، وهي على دورين وكل دور يسع ألف شخص، وبها سبعة مذابح:<br><br>
        <b style="color:var(--gold)">الدور العلوي:</b> مذبح العذراء - مذبح الست دميانة - مذبح الملاك ميخائيل<br>
        <b style="color:var(--gold)">الدور السفلي:</b> مذبح أبي سيفين - مذبح القديسة مريم المجدلية - مذبح مارمينا والبابا كيرلس<br>
        <b style="color:var(--gold)">ومذبح الأنبا كاراس</b> في مبنى الأنبا كاراس.<br><br>
        ويوجد بالكنيسة ذخائر (رفات) لقديسين: مارجرجس، أبي سيفين، القديسة دميانة، الأنبا موسى، الأمير تادرس، أبسخيرون القليني، جزء من الصليب المقدس، الست رفقة، وشهداء أخميم.
      </div>
    </div>
    <div class="card"><h2>أعياد شفعاء الكنيسة</h2>
      <div class="note" style="line-height:2">
        <b style="color:var(--gold)">العذراء مريم:</b> عيد ميلادها (1 بشنس) - دخولها الهيكل (3 كيهك) - نياحتها (21 طوبة) - مجيئها إلى مصر (24 بشنس) - صعود جسدها (16 مسرى) - عيدها الشهري (21 من كل شهر قبطي) - معجزة حالة الحديد (21 بؤونة)<br>
        <b style="color:var(--gold)">الشهيد أبي سيفين (فيلوباتير مرقوريوس):</b> استشهاده (25 هاتور) - نقل أعضائه (9 بؤونة) - تكريس كنيسته (25 أبيب)
      </div>
    </div>
    <div class="card"><h2>مواعيد الصلوات</h2>
      <div class="note">المواعيد بتتغير حسب المناسبات والأصوام. للتأكيد اسأل الكنيسة مباشرة أو تابع الإعلانات في قسم الخدمات.</div>
    </div>
    <div class="card"><h2>المصدر</h2>
      <div class="note">بيانات الكنيسة من <a style="color:var(--gold)" target="_blank" rel="noopener" href="https://st-takla.org/Coptic-History/places/africa/egypt/cairo/el-herafyeen/saint-mary-and-st-philopatir-church.html">موقع الأنبا تكلا هيمانوت</a></div>
    </div>`;
};

/* ---------------- services / accounts ---------------- */
function roleLabel(s){
  const f = s.gender==='f';
  if(s.is_admin) return 'مؤسس / أدمن';
  if(s.role==='manager') return f?'أمينة خدمة':'أمين خدمة';
  if(s.role==='priest') return 'أب كاهن';
  if(s.role==='member') return f?'مخدومة':'مخدوم';
  return f?'خادمة':'خادم';
}
const isStaff = s => s && s.approved && (s.is_admin || s.role==='servant' || s.role==='manager');
function nextBirthday(bd){
  if(!bd) return null;
  const [y,m,d] = String(bd).split('-').map(Number);
  const now = new Date(); const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let nb = new Date(now.getFullYear(), m-1, d); if(nb < t0) nb = new Date(now.getFullYear()+1, m-1, d);
  return {date:nb, days:Math.round((nb-t0)/864e5), turning: nb.getFullYear()-y};
}
function ageOf(m){
  if(m.birth_date){ const [y,mo,d]=String(m.birth_date).split('-').map(Number); const n=new Date(); let a=n.getFullYear()-y; if(n.getMonth()+1<mo||(n.getMonth()+1===mo&&n.getDate()<d)) a--; return a; }
  return m.age||null;
}
V.services = async ()=>{
  if(ME===null) await refreshMe().catch(()=>{});
  const s = ME && ME.servant;
  const {data:svcs} = await SUPA.from('church_services').select('*').eq('active',true).order('sort_order');
  let accountHtml='';
  if(ME && ME.session && s){
    if(!s.approved) accountHtml = `<div class="banner">⏳ حسابك (<b>${esc(s.username)}</b>) لسه مستني اعتماد المسؤول.<br><button class="btn ghost sm" id="out2" style="margin-top:8px">خروج</button></div>`;
    else {
      const mine = (svcs||[]).find(x=>x.id===s.service_id);
      const dashBtn = s.role==='member' ? '' : `<button class="btn sm" id="goDash" style="margin-right:8px">افتح لوحتك</button>`;
      accountHtml = `<div class="banner">👋 أهلًا <b>${esc(s.username)}</b> (${roleLabel(s)})${mine?' · '+esc(mine.name):''} ${dashBtn} <button class="btn ghost sm" id="out2" style="margin-right:8px">خروج</button></div>`;
      if(s.role==='member' && mine) accountHtml += `<div class="card"><h2>خدمتي: ${esc(mine.name)}</h2><div class="note">${esc(mine.schedule||mine.description||'اسأل عن المواعيد في الكنيسة')}</div></div>`;
    }
  } else {
    accountHtml = `<div class="row" style="margin-bottom:14px"><button class="btn" id="goLogin" style="flex:1">دخول</button><button class="btn ghost" id="goReg" style="flex:1">حساب جديد</button></div>`;
  }
  view.innerHTML = `
    ${accountHtml}
    <div class="card"><h2>🤝 خدمات الكنيسة</h2>
      <div class="note">المواعيد التفصيلية بتتأكد من الكنيسة - المسؤولين بيحدثوها أول بأول.</div>
    </div>
    ${(svcs||[]).map(x=>`<div class="litem"><div class="li-main"><div class="li-t">${esc(x.name)}</div><div class="li-s">${esc(x.schedule)||x.description?esc(x.schedule||x.description):'اسأل عن المواعيد في الكنيسة'}</div></div></div>`).join('')}`;
  const gl=$('#goLogin'); if(gl) gl.onclick=()=>go('login');
  const gr=$('#goReg'); if(gr) gr.onclick=()=>go('register');
  const gd=$('#goDash'); if(gd) gd.onclick=()=>go('dash');
  const o2=$('#out2'); if(o2) o2.onclick=async()=>{ await SUPA.auth.signOut(); ME=null; go('services'); };
};

V.login = ()=>{
  view.innerHTML = `
    <div class="card"><h2>دخول</h2>
      <label>اسم المستخدم</label><input type="text" id="u" autocomplete="username">
      <label>كلمة السر</label><input type="password" id="p" autocomplete="current-password">
      <div id="msg"></div>
      <button class="btn block" id="do">دخول</button>
      <div class="divider"></div>
      <button class="btn ghost block" id="reg">معنديش حساب - اعمل حساب</button>
    </div>`;
  $('#reg').onclick=()=>go('register');
  $('#do').onclick=async()=>{
    const u=$('#u').value.trim(), p=$('#p').value;
    if(!u||!p){ $('#msg').innerHTML='<div class="err">اكتب الاسم وكلمة السر</div>'; return; }
    $('#msg').innerHTML='<div class="note">بيدخل...</div>';
    const {error} = await SUPA.auth.signInWithPassword({email:hashUser(u), password:p});
    if(error){ $('#msg').innerHTML='<div class="err">الاسم أو كلمة السر غلط</div>'; return; }
    await refreshMe(); go('services');
  };
};

const ROLE_OPTS = [
  ['servant|m','خادم'],['servant|f','خادمة'],['manager|m','أمين خدمة'],['manager|f','أمينة خدمة'],
  ['member|m','مخدوم'],['member|f','مخدومة'],['priest|m','أب كاهن']
];
V.register = async ()=>{
  const {data:svcs} = await SUPA.from('church_services').select('id,name').eq('active',true).order('sort_order');
  view.innerHTML = `
    <div class="card"><h2>حساب جديد</h2>
      <label>اسم المستخدم (بالعربي أو الإنجليزي)</label><input type="text" id="u" autocomplete="username">
      <label>كلمة السر (٦ حروف أو أرقام على الأقل)</label><input type="password" id="p" autocomplete="new-password">
      <label>أنت:</label>
      <select id="r">${ROLE_OPTS.map(o=>`<option value="${o[0]}">${o[1]}</option>`).join('')}</select>
      <div id="svcWrap"><label>الخدمة</label>
      <select id="s"><option value="">-- اختار الخدمة --</option>${(svcs||[]).map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div>
      <div class="note" style="margin-top:8px">الخدام وأمناء الخدمة والآباء حساباتهم بتستنى اعتماد المسؤول قبل ما يشوفوا بيانات الخدمة.</div>
      <div id="msg"></div>
      <button class="btn block" id="do">سجل</button>
    </div>`;
  const syncR=()=>{ $('#svcWrap').style.display = $('#r').value.startsWith('priest')?'none':''; };
  $('#r').onchange=syncR; syncR();
  $('#do').onclick=async()=>{
    const u=$('#u').value.trim(), p=$('#p').value, [role,gender]=$('#r').value.split('|'), sid=$('#s').value||null;
    if(u.length<2){ $('#msg').innerHTML='<div class="err">اكتب اسم مستخدم صح</div>'; return; }
    if(p.length<6){ $('#msg').innerHTML='<div class="err">كلمة السر لازم 6 على الأقل</div>'; return; }
    if(role!=='priest' && !sid){ $('#msg').innerHTML='<div class="err">اختار الخدمة</div>'; return; }
    $('#msg').innerHTML='<div class="note">بيسجل...</div>';
    const {data, error} = await SUPA.auth.signUp({email:hashUser(u), password:p});
    if(error || !data.user){ $('#msg').innerHTML=`<div class="err">${error && /already/i.test(error.message)?'الاسم ده متاخد، جرب اسم تاني':'حصلت مشكلة، جرب تاني'}</div>`; return; }
    const isMember = role==='member';
    const {error:e2} = await SUPA.from('church_servants').insert({user_id:data.user.id, username:u, service_id: role==='priest'?null:sid, role, gender, approved:isMember});
    if(e2){ $('#msg').innerHTML='<div class="err">الحساب اتعمل بس مقدرناش نسجل الطلب - جرب تدخل وتطلب تاني</div>'; return; }
    await refreshMe();
    $('#msg').innerHTML=`<div class="okmsg">✓ اتسجلت! ${isMember?'':'حسابك مستني اعتماد المسؤول.'}</div>`;
    setTimeout(()=>go('services'), 1500);
  };
};

/* ------- dashboard (servant/manager/priest/admin) ------- */
V.dash = async ()=>{
  await refreshMe();
  const s = ME.servant;
  if(!ME.session || !s){ go('login'); return; }
  if(!s.approved){ view.innerHTML = `<div class="banner">⏳ حسابك لسه مستني الاعتماد.</div>`; return; }
  if(s.role==='member' && !s.is_admin){ go('services'); return; }
  const isAdmin = s.is_admin, isMgr = s.role==='manager', isPriest = s.role==='priest';
  const canManage = isAdmin || isMgr;
  let html = `<div class="banner">👋 <b>${esc(s.username)}</b> · ${roleLabel(s)} <span class="spacer"></span><button class="btn ghost sm" id="out">خروج</button></div>`;

  // which service
  let svcId = s.service_id;
  if(isAdmin){
    const sv = await SUPA.from('church_services').select('*').order('sort_order'); window._allServices = sv.data||[];
    svcId = LS.get('adminSvc', null) || svcId || (window._allServices[0]&&window._allServices[0].id) || null;
    if(!window._allServices.find(x=>x.id===svcId)) svcId = (window._allServices[0]||{}).id||null;
  }
  let svc = null, members = [], classes = [], pending = [], staff = [], links = [];
  if(svcId){
    const r = await SUPA.from('church_services').select('*').eq('id',svcId).single(); svc = r.data;
    const m = await SUPA.from('church_members').select('*').eq('service_id',svcId).order('name'); members = m.data||[];
    const c = await SUPA.from('church_classes').select('*').eq('service_id',svcId).order('sort_order'); classes = c.data||[];
    const st = await SUPA.from('church_servants').select('*').eq('service_id',svcId).in('role',['servant','manager']).order('created_at'); staff = st.data||[];
    if(classes.length){ const l = await SUPA.from('church_class_servants').select('*').in('class_id', classes.map(x=>x.id)); links = l.data||[]; }
  }
  if(isAdmin){
    const r = await SUPA.from('church_servants').select('*, church_services(name)').order('created_at',{ascending:false});
    pending = (r.data||[]).filter(x=>!x.approved);
    window._allServants = r.data||[];
    const pr = await SUPA.from('church_priests').select('*').order('sort_order'); window._allPriests = pr.data||[];
  } else if(isMgr){
    pending = staff.filter(x=>!x.approved && x.role==='servant');
    window._allServants = staff;
  }
  Object.assign(window, {_members:members, _classes:classes, _staff:staff, _links:links});
  const myServantId = s.id;
  const myClassIds = links.filter(l=>l.servant_id===myServantId).map(l=>l.class_id);

  const {data:rems} = await SUPA.from('church_reminders').select('*').eq('done',false).order('remind_at').limit(30);
  window._rems = rems||[];

  if(isAdmin && window._allServices.length){
    html += `<div class="card"><label style="margin-top:0">الخدمة المعروضة</label><select id="admSvc">${window._allServices.map(x=>`<option value="${x.id}" ${x.id===svcId?'selected':''}>${esc(x.name)}</option>`).join('')}</select></div>`;
  }

  if(canManage || isAdmin){
    html += `<div class="card"><h2>طلبات الانضمام (${pending.length})</h2>
      ${pending.length? pending.map(p=>`<div class="litem"><div class="li-main"><div class="li-t">${esc(p.username)}</div><div class="li-s">${roleLabel(p)}${p.church_services?' · '+esc(p.church_services.name):''}</div></div>
      <button class="btn sm ok-p" data-id="${p.id}">قبول</button><button class="btn danger sm no-p" data-id="${p.id}">رفض</button></div>`).join('') : '<div class="empty">مفيش طلبات جديدة</div>'}
    </div>`;
  }

  if(svc){
    // birthdays
    const bds = members.map(m=>({m, nb:nextBirthday(m.birth_date)})).filter(x=>x.nb && x.nb.days<=30).sort((a,b)=>a.nb.days-b.nb.days);
    if(bds.length) html += `<div class="card"><h2>🎂 أعياد ميلاد قريبة</h2>${bds.map(x=>`<div class="litem"><div class="li-main"><div class="li-t">${esc(x.m.name)}</div><div class="li-s">${x.nb.days===0?'النهارده! 🎉':x.nb.days===1?'بكرة':'بعد '+x.nb.days+' يوم'} · ${x.nb.date.toLocaleDateString('ar-EG',{day:'numeric',month:'long'})} · هيكمل ${x.nb.turning}</div></div></div>`).join('')}</div>`;

    // classes
    html += `<div class="card"><div class="row"><h2 style="margin:0">فصول ${esc(svc.name)}</h2><span class="spacer"></span>${canManage?'<button class="btn sm" id="addCls">+ فصل</button>':''}</div>
      ${classes.length? classes.map(c=>{ const sv = links.filter(l=>l.class_id===c.id).map(l=>(staff.find(x=>x.id===l.servant_id)||{}).username).filter(Boolean); const cnt = members.filter(m=>m.class_id===c.id).length;
        return `<div class="litem"><div class="li-main"><div class="li-t">${esc(c.name)} <span class="note">(${cnt} مخدوم)</span></div><div class="li-s">الخدام: ${sv.length?sv.map(esc).join('، '):'لسه محدش'}</div></div>${canManage?`<button class="btn ghost sm e-c" data-id="${c.id}">الخدام</button><button class="btn danger sm d-c" data-id="${c.id}">شيل</button>`:''}</div>`; }).join('') : '<div class="empty" style="margin-top:8px">لسه مفيش فصول'+(canManage?' - ضيف فصل':'')+'</div>'}
    </div>`;

    // members with filter
    const filt = window._clsFilter || (myClassIds.length && !canManage ? 'mine' : 'all');
    const shown = members.filter(m=> filt==='all' ? true : filt==='mine' ? (myClassIds.includes(m.class_id)) : filt==='none' ? !m.class_id : m.class_id===filt);
    html += `<div class="card"><div class="row"><div><div class="count-b">${shown.length}</div><div class="note">مخدوم</div></div><span class="spacer"></span>
      <button class="btn sm" id="addMem">+ ضيف مخدوم</button></div>
      <label>عرض</label><select id="clsF"><option value="all" ${filt==='all'?'selected':''}>كل الخدمة (${members.length})</option>${myClassIds.length?`<option value="mine" ${filt==='mine'?'selected':''}>فصولي</option>`:''}<option value="none" ${filt==='none'?'selected':''}>من غير فصل</option>${classes.map(c=>`<option value="${c.id}" ${filt===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>
    ${shown.map(m=>{ const a=ageOf(m); const cl=classes.find(c=>c.id===m.class_id); const can = canManage || !m.class_id || myClassIds.includes(m.class_id);
      return `<div class="litem"><div class="li-main"><div class="li-t">${esc(m.name)} ${m.gender==='f'?'👧':m.gender==='m'?'👦':''}</div>
      <div class="li-s">${[a?a+' سنة':'', m.university, cl?cl.name:'', m.phone].filter(Boolean).map(esc).join(' · ')}</div>
      ${m.birth_date?`<div class="li-s">🎂 ${esc(m.birth_date)}</div>`:''}${m.notes?`<div class="li-s">📝 ${esc(m.notes)}</div>`:''}</div>
      ${can?`<button class="btn ghost sm e-m" data-id="${m.id}">عدل</button><button class="btn danger sm d-m" data-id="${m.id}">شيل</button>`:''}</div>`; }).join('')||'<div class="empty">مفيش مخدومين هنا</div>'}`;

    if(canManage){
      html += `<div class="card"><h2>خدام الخدمة</h2>${staff.filter(x=>x.approved).map(x=>{ const cs=links.filter(l=>l.servant_id===x.id).map(l=>(classes.find(c=>c.id===l.class_id)||{}).name).filter(Boolean);
        return `<div class="litem"><div class="li-main"><div class="li-t">${esc(x.username)}</div><div class="li-s">${roleLabel(x)}${cs.length?' · '+cs.map(esc).join('، '):' · من غير فصل'}</div></div></div>`; }).join('')||'<div class="empty">مفيش خدام</div>'}</div>`;
    }
  } else if(!isPriest){
    html += `<div class="card"><div class="note">حسابك معتمد بس لسه متربطش بخدمة - المسؤول هيحددها قريب.</div></div>`;
  }

  if(isPriest || isAdmin){
    const {data:appts} = isAdmin
      ? await SUPA.from('church_appointments').select('*').order('starts_at',{ascending:false}).limit(30)
      : await SUPA.from('church_appointments').select('*').eq('priest_user_id', ME.session.user.id).order('starts_at',{ascending:false}).limit(30);
    html += `<div class="card"><h2>📅 مواعيد الكهنة</h2>
      <button class="btn sm" id="addAppt">+ سجل موعد</button></div>
      ${(appts||[]).map(a=>`<div class="litem"><div class="li-main"><div class="li-t">${esc(a.priest_name)}${a.title?' - '+esc(a.title):''}</div><div class="li-s">${fmtWhen(a.starts_at)}</div>${a.notes?`<div class="li-s">${esc(a.notes)}</div>`:''}</div>
      <button class="btn danger sm d-a" data-id="${a.id}">شيل</button></div>`).join('')||'<div class="empty">مفيش مواعيد</div>'}`;
  }

  html += `<div class="card"><h2>⏰ تذكيراتي</h2>
    <button class="btn sm" id="addRem">+ تذكير جديد</button></div>
    ${(window._rems).map(r=>`<div class="litem"><div class="li-main"><div class="li-t">${esc(r.title)}</div><div class="li-s">${fmtWhen(r.remind_at)}${r.note?' · '+esc(r.note):''}</div></div>
    <button class="btn ghost sm k-r" data-id="${r.id}">تم</button></div>`).join('')||'<div class="empty">مفيش تذكيرات</div>'}`;

  if(isAdmin){
    html += `<div class="card"><h2>⚙️ إدارة الحسابات</h2>
      ${(window._allServants||[]).filter(x=>x.approved).map(x=>`<div class="litem"><div class="li-main"><div class="li-t">${esc(x.username)} ${x.is_admin?'👑':''}</div><div class="li-s">${roleLabel(x)}${x.church_services?' · '+esc(x.church_services.name):''}</div></div>
      ${x.is_admin?'':`<button class="btn ghost sm e-s" data-id="${x.id}">عدل</button><button class="btn danger sm d-s" data-id="${x.id}">شيل</button>`}</div>`).join('')||'<div class="empty">مفيش حسابات</div>'}
    </div>
    <div class="card"><h2>⚙️ إدارة الخدمات</h2>
      <button class="btn sm" id="addSvc">+ خدمة جديدة</button><div style="height:10px"></div>
      ${(window._allServices||[]).map(x=>`<div class="litem"><div class="li-main"><div class="li-t">${esc(x.name)}</div><div class="li-s">${esc(x.schedule||'')}</div></div>
      <button class="btn ghost sm e-v" data-id="${x.id}">عدل</button></div>`).join('')}
    </div>
    <div class="card"><h2>⚙️ صفحة آباء الكهنة (العامة)</h2>
      <div class="note" style="margin-bottom:8px">دي البيانات اللي بتظهر للناس كلها في قسم "آباء الكهنة"</div>
      ${(window._allPriests||[]).map(p=>`<div class="litem"><div class="li-main"><div class="li-t">${esc(p.name)}</div><div class="li-s">${esc(p.times)||'من غير مواعيد'}</div></div>
      <button class="btn ghost sm e-pr" data-id="${p.id}">عدل المواعيد</button></div>`).join('')}
    </div>`;
  }

  view.innerHTML = html;

  $('#out').onclick = async()=>{ await SUPA.auth.signOut(); ME=null; go('services'); };
  const as=$('#admSvc'); if(as) as.onchange=()=>{ LS.set('adminSvc', as.value); window._clsFilter=null; V.dash(); };
  const cf=$('#clsF'); if(cf) cf.onchange=()=>{ window._clsFilter=cf.value; V.dash(); };
  document.querySelectorAll('.ok-p').forEach(x=>x.onclick=()=>approveServant(x.dataset.id, isAdmin));
  document.querySelectorAll('.no-p').forEach(x=>x.onclick=async()=>{ if(confirm('رفض الطلب ده؟')){ await SUPA.from('church_servants').delete().eq('id',x.dataset.id); V.dash(); } });
  const am=$('#addMem'); if(am) am.onclick=()=>memberForm(svcId, null, canManage, myClassIds);
  document.querySelectorAll('.e-m').forEach(x=>x.onclick=()=>memberForm(svcId, window._members.find(m=>m.id===x.dataset.id), canManage, myClassIds));
  document.querySelectorAll('.d-m').forEach(x=>x.onclick=async()=>{ if(confirm('شيل المخدوم ده؟')){ await SUPA.from('church_members').delete().eq('id',x.dataset.id); V.dash(); } });
  const ac=$('#addCls'); if(ac) ac.onclick=()=>classForm(svcId, classes.length);
  document.querySelectorAll('.e-c').forEach(x=>x.onclick=()=>classServantsForm(classes.find(c=>c.id===x.dataset.id)));
  document.querySelectorAll('.d-c').forEach(x=>x.onclick=async()=>{ if(confirm('شيل الفصل ده؟ المخدومين هيفضلوا من غير فصل.')){ await SUPA.from('church_classes').delete().eq('id',x.dataset.id); V.dash(); } });
  const aa=$('#addAppt'); if(aa) aa.onclick=()=>apptForm(s);
  document.querySelectorAll('.d-a').forEach(x=>x.onclick=async()=>{ if(confirm('شيل الموعد ده؟')){ await SUPA.from('church_appointments').delete().eq('id',x.dataset.id); V.dash(); } });
  const ar=$('#addRem'); if(ar) ar.onclick=()=>remForm(svcId);
  document.querySelectorAll('.k-r').forEach(x=>x.onclick=async()=>{ await SUPA.from('church_reminders').update({done:true}).eq('id',x.dataset.id); V.dash(); });
  document.querySelectorAll('.e-s').forEach(x=>x.onclick=()=>servantForm(window._allServants.find(y=>y.id===x.dataset.id)));
  document.querySelectorAll('.d-s').forEach(x=>x.onclick=async()=>{ if(confirm('شيل الحساب ده؟')){ await SUPA.from('church_servants').delete().eq('id',x.dataset.id); V.dash(); } });
  const asv=$('#addSvc'); if(asv) asv.onclick=()=>svcForm();
  document.querySelectorAll('.e-v').forEach(x=>x.onclick=()=>svcForm(window._allServices.find(y=>y.id===x.dataset.id)));
  document.querySelectorAll('.e-pr').forEach(x=>x.onclick=()=>priestForm(window._allPriests.find(y=>y.id===x.dataset.id)));
};

async function approveServant(id, isAdmin){
  const p = (window._allServants||[]).find(x=>x.id===id);
  if(!isAdmin){
    const {error} = await SUPA.from('church_servants').update({approved:true}).eq('id',id);
    if(error){ toast('مقدرتش أقبله'); return; }
    toast('اتقبل'); V.dash(); return;
  }
  const svcs = window._allServices;
  const b = modal(`<h3>قبول ${esc(p.username)}</h3>
    <label>الدور</label><select id="f-role">
      <option value="servant" ${p.role==='servant'?'selected':''}>${p.gender==='f'?'خادمة':'خادم'}</option>
      <option value="manager" ${p.role==='manager'?'selected':''}>${p.gender==='f'?'أمينة خدمة':'أمين خدمة'}</option>
      <option value="priest" ${p.role==='priest'?'selected':''}>أب كاهن</option>
    </select>
    <label>الخدمة</label><select id="f-svc"><option value="">-</option>${(svcs||[]).map(x=>`<option value="${x.id}" ${p.service_id===x.id?'selected':''}>${esc(x.name)}</option>`).join('')}</select>
    <button class="btn block" id="f-ok">قبول</button>`);
  b.querySelector('#f-ok').onclick = async()=>{
    await SUPA.from('church_servants').update({approved:true, role:b.querySelector('#f-role').value, service_id:b.querySelector('#f-svc').value||null}).eq('id',id);
    b.remove(); toast('اتقبل'); V.dash();
  };
}
function memberForm(svcId, m, canManage, myClassIds){
  const classes = (window._classes||[]).filter(c=> canManage || (myClassIds||[]).includes(c.id) || (m && m.class_id===c.id));
  const b = modal(`<h3>${m?'تعديل مخدوم':'مخدوم جديد'}</h3>
    <label>الاسم</label><input type="text" id="f-n" value="${esc(m?m.name:'')}">
    <label>ولد ولا بنت</label><select id="f-g"><option value="">-</option><option value="m" ${m&&m.gender==='m'?'selected':''}>ولد</option><option value="f" ${m&&m.gender==='f'?'selected':''}>بنت</option></select>
    <label>تاريخ الميلاد (بيفكرك بعيد ميلاده)</label><input type="date" id="f-b" value="${esc(m&&m.birth_date||'')}">
    <label>السن (لو مفيش تاريخ ميلاد)</label><input type="number" id="f-a" min="1" max="100" value="${m&&m.age||''}">
    <label>الجامعة / المدرسة</label><input type="text" id="f-u" value="${esc(m?m.university:'')}">
    <label>التليفون</label><input type="tel" id="f-p" value="${esc(m?m.phone:'')}">
    <label>الفصل</label><select id="f-c"><option value="">من غير فصل</option>${classes.map(c=>`<option value="${c.id}" ${m&&m.class_id===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select>
    <label>ملاحظات</label><textarea id="f-t" rows="3">${esc(m?m.notes:'')}</textarea>
    <button class="btn block" id="f-ok">${m?'حفظ':'ضيف'}</button>`);
  b.querySelector('#f-ok').onclick = async()=>{
    const q=s=>b.querySelector(s).value;
    const row = {name:q('#f-n').trim(), gender:q('#f-g'), birth_date:q('#f-b')||null, age:q('#f-a')?+q('#f-a'):null, university:q('#f-u').trim(), phone:q('#f-p').trim(), class_id:q('#f-c')||null, notes:q('#f-t').trim(), service_id:svcId};
    if(!row.name){ toast('اكتب الاسم'); return; }
    const r = m ? await SUPA.from('church_members').update({...row, updated_at:new Date().toISOString()}).eq('id',m.id) : await SUPA.from('church_members').insert(row);
    if(r.error){ toast('مقدرتش أحفظ'); return; }
    b.remove(); V.dash();
  };
}
function classForm(svcId, n){
  const b = modal(`<h3>فصل جديد</h3><label>اسم الفصل</label><input type="text" id="f-n" placeholder="مثل: سنة أولى">
    <button class="btn block" id="f-ok">ضيف</button>`);
  b.querySelector('#f-ok').onclick = async()=>{
    const name=b.querySelector('#f-n').value.trim(); if(!name){ toast('اكتب الاسم'); return; }
    const r = await SUPA.from('church_classes').insert({service_id:svcId, name, sort_order:n+1});
    if(r.error){ toast('الاسم ده موجود'); return; }
    b.remove(); V.dash();
  };
}
function classServantsForm(c){
  const staff = (window._staff||[]).filter(x=>x.approved);
  const cur = (window._links||[]).filter(l=>l.class_id===c.id).map(l=>l.servant_id);
  const members = (window._members||[]);
  const b = modal(`<h3>${esc(c.name)}</h3>
    <label>الخدام المسؤولين عن الفصل</label>
    ${staff.map(x=>`<label style="display:flex;gap:8px;align-items:center;margin:6px 0"><input type="checkbox" class="cs" value="${x.id}" ${cur.includes(x.id)?'checked':''}> ${esc(x.username)}</label>`).join('')||'<div class="empty">مفيش خدام</div>'}
    <label style="margin-top:12px">المخدومين في الفصل</label>
    ${members.map(m=>`<label style="display:flex;gap:8px;align-items:center;margin:6px 0"><input type="checkbox" class="cm" value="${m.id}" ${m.class_id===c.id?'checked':''}> ${esc(m.name)}${m.class_id&&m.class_id!==c.id?' <span class="note">(في فصل تاني)</span>':''}</label>`).join('')||'<div class="empty">مفيش مخدومين</div>'}
    <button class="btn block" id="f-ok" style="margin-top:12px">حفظ</button>`);
  b.querySelector('#f-ok').onclick = async()=>{
    const want=[...b.querySelectorAll('.cs:checked')].map(x=>x.value);
    const add=want.filter(x=>!cur.includes(x)), del=cur.filter(x=>!want.includes(x));
    if(add.length) await SUPA.from('church_class_servants').insert(add.map(id=>({class_id:c.id, servant_id:id})));
    for(const id of del) await SUPA.from('church_class_servants').delete().eq('class_id',c.id).eq('servant_id',id);
    const mw=[...b.querySelectorAll('.cm:checked')].map(x=>x.value);
    const toSet=mw.filter(id=>(members.find(m=>m.id===id)||{}).class_id!==c.id);
    const toClear=members.filter(m=>m.class_id===c.id && !mw.includes(m.id)).map(m=>m.id);
    if(toSet.length) await SUPA.from('church_members').update({class_id:c.id}).in('id',toSet);
    if(toClear.length) await SUPA.from('church_members').update({class_id:null}).in('id',toClear);
    b.remove(); toast('اتحفظ'); V.dash();
  };
}

function apptForm(s){
  const b = modal(`<h3>تسجيل موعد في الكنيسة</h3>
    <label>الموعد (اليوم والساعة)</label><input type="datetime-local" id="f-d">
    <label>وصف (اختياري - مثل: اعترافات، مشورة)</label><input type="text" id="f-t">
    <label>ملاحظات</label><textarea id="f-n" rows="2"></textarea>
    <button class="btn block" id="f-ok">سجل</button>`);
  b.querySelector('#f-ok').onclick = async()=>{
    const d = b.querySelector('#f-d').value;
    if(!d){ toast('حدد المعاد'); return; }
    await SUPA.from('church_appointments').insert({priest_user_id: ME.session.user.id, priest_name: s.username, title: b.querySelector('#f-t').value.trim(), starts_at: new Date(d).toISOString(), notes: b.querySelector('#f-n').value.trim()});
    b.remove(); toast('اتسجل الموعد'); V.dash();
  };
}
function remForm(svcId){
  const b = modal(`<h3>تذكير جديد</h3>
    <div class="note" style="margin-bottom:8px">هيفكرك في التطبيق قبل المعاد بيوم وبساعة</div>
    <label>عنوان التذكير</label><input type="text" id="f-t" placeholder="مثل: زيارة مريض، اجتماع خدام...">
    <label>المعاد</label><input type="datetime-local" id="f-d">
    <label>نوت (اختياري)</label><textarea id="f-n" rows="2"></textarea>
    <button class="btn block" id="f-ok">حفظ</button>`);
  b.querySelector('#f-ok').onclick = async()=>{
    const t=b.querySelector('#f-t').value.trim(), d=b.querySelector('#f-d').value;
    if(!t||!d){ toast('اكتب العنوان والمعاد'); return; }
    await SUPA.from('church_reminders').insert({user_id:ME.session.user.id, service_id:svcId, title:t, remind_at:new Date(d).toISOString(), note:b.querySelector('#f-n').value.trim()});
    b.remove(); toast('اتحفظ التذكير'); V.dash();
  };
}
function servantForm(x){
  const b = modal(`<h3>تعديل ${esc(x.username)}</h3>
    <label>الدور</label><select id="f-role">
      <option value="servant" ${x.role==='servant'?'selected':''}>خادم</option>
      <option value="manager" ${x.role==='manager'?'selected':''}>أمين خدمة</option>
      <option value="priest" ${x.role==='priest'?'selected':''}>أب كاهن</option>
    </select>
    <label>الخدمة</label><select id="f-svc">${(window._allServices||[]).map(sv=>`<option value="${sv.id}" ${x.service_id===sv.id?'selected':''}>${esc(sv.name)}</option>`).join('')}</select>
    <button class="btn block" id="f-ok">حفظ</button>`);
  b.querySelector('#f-ok').onclick = async()=>{
    await SUPA.from('church_servants').update({role:b.querySelector('#f-role').value, service_id:b.querySelector('#f-svc').value}).eq('id',x.id);
    b.remove(); V.dash();
  };
}
function svcForm(x){
  const b = modal(`<h3>${x?'تعديل خدمة':'خدمة جديدة'}</h3>
    <label>اسم الخدمة</label><input type="text" id="f-n" value="${esc(x?x.name:'')}">
    <label>المواعيد (تظهر للناس)</label><input type="text" id="f-s" value="${esc(x?x.schedule:'')}" placeholder="مثل: الجمعة 6 - 8 مساءً">
    <label>وصف (اختياري)</label><input type="text" id="f-d" value="${esc(x?x.description:'')}">
    <button class="btn block" id="f-ok">حفظ</button>`);
  b.querySelector('#f-ok').onclick = async()=>{
    const row = {name:b.querySelector('#f-n').value.trim(), schedule:b.querySelector('#f-s').value.trim(), description:b.querySelector('#f-d').value.trim()};
    if(!row.name){ toast('اكتب اسم الخدمة'); return; }
    if(x) await SUPA.from('church_services').update(row).eq('id',x.id);
    else await SUPA.from('church_services').insert({...row, sort_order:(window._allServices||[]).length+1});
    b.remove(); V.dash();
  };
}
function priestForm(p){
  const b = modal(`<h3>مواعيد ${esc(p.name)}</h3>
    <label>المواعيد (تظهر للناس كلها)</label><textarea id="f-t" rows="3" placeholder="مثل: السبت من 6 لـ 8 مساءً - اعترافات">${esc(p.times)}</textarea>
    <button class="btn block" id="f-ok">حفظ</button>`);
  b.querySelector('#f-ok').onclick = async()=>{
    await SUPA.from('church_priests').update({times:b.querySelector('#f-t').value.trim()}).eq('id',p.id);
    b.remove(); toast('اتحفظت'); V.dash();
  };
}

V.tafsir = async ({b,c})=>{
  const idx = await loadIndex();
  const meta = idx.books.find(x=>x.i===b);
  let blocks=null, err=false;
  try{ const r=await fetch(`data/tafsir/${b}/${c}.json`); if(!r.ok) throw 0; blocks=await r.json(); }catch(e){ err=true; }
  const size = LS.get('fontsize', 21);
  const body = blocks && blocks.length>2 ? blocks.map(([k,t])=>{
    if(k==='h') return `<h3 class="tf-h">${t}</h3>`;
    if(k==='v') return `<div class="tf-v">${t}</div>`;
    return `<p class="tf-p">${t}</p>`;
  }).join('') : `<div class="empty">${err?'التفسير ده مش متاح دلوقتي (محتاج نت أول مرة).':'مفيش تفسير متاح لهذا الإصحاح في المصدر.'}</div>`;
  view.innerHTML = `
    <div class="reader-head">
      <button class="iconbtn" id="back">→</button>
      <div class="rh-title">تفسير ${esc(meta.n)} · إصحاح ${c}</div>
      <button class="iconbtn" id="fsminus">أ-</button>
      <button class="iconbtn" id="fsplus">أ+</button>
    </div>
    <div class="row wrap" style="margin-bottom:12px; gap:6px">
      <button class="pill gold" id="toText" style="cursor:pointer">📖 نص الإصحاح</button>
      <span class="pill">تفسير القمص أنطونيوس فكري</span>
    </div>
    <div class="reader tafsir" style="font-size:${size}px">${body}</div>
    <div class="note" style="margin-top:14px">المصدر: موقع الأنبا تكلاهيمانوت (st-takla.org) - تفسير القمص أنطونيوس فكري.</div>
    <div class="row" style="margin-top:18px">
      ${c>1?`<button class="btn ghost sm" id="prev">‹ إصحاح ${c-1}</button>`:'<span></span>'}
      <span class="spacer"></span>
      ${c<meta.ch?`<button class="btn ghost sm" id="next">إصحاح ${c+1} ›</button>`:''}
    </div>`;
  $('#back').onclick=()=>go('read',{b,c});
  $('#toText').onclick=()=>go('read',{b,c});
  $('#fsminus').onclick=()=>{ LS.set('fontsize', Math.max(16, size-2)); V.tafsir({b,c}); };
  $('#fsplus').onclick=()=>{ LS.set('fontsize', Math.min(32, size+2)); V.tafsir({b,c}); };
  const p=$('#prev'); if(p) p.onclick=()=>go('tafsir',{b,c:c-1});
  const n=$('#next'); if(n) n.onclick=()=>go('tafsir',{b,c:c+1});
};

const COPTIC_MONTHS=['توت','بابه','هاتور','كيهك','طوبة','أمشير','برمهات','برمودة','بشنس','بؤونة','أبيب','مسرى','النسيء'];
function copticToday(dt){
  dt = dt || new Date();
  const t = Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate());
  const ny = y => Date.UTC(y, 8, ((y+1)%4===0 || (y+1)%100===0 && (y+1)%400!==0 && false) ? 12 : 11);
  const nyOf = y => Date.UTC(y, 8, ((y+1)%4===0) ? 12 : 11);
  let y = dt.getFullYear(); let start = nyOf(y); if(t < start){ y--; start = nyOf(y); }
  const days = Math.round((t-start)/86400000);
  return {m: Math.floor(days/30)+1, d: days%30+1};
}
const synCache = {};
async function loadSyn(m){ if(!synCache[m]) synCache[m] = await (await fetch(`data/synaxarium/${m}.json`)).json(); return synCache[m]; }

V.synax = async (p)=>{
  p = p || {};
  const size = LS.get('fontsize', 21);
  if(!p.m){
    const ct = copticToday();
    view.innerHTML = `
      <div class="card"><h2>📜 السنكسار</h2>
        <div class="note">سنكسار الكنيسة القبطية: قصص القديسين والشهداء وتذكارات كل يوم. كله جوه التطبيق.</div>
        <button class="btn sm" id="syToday" style="margin-top:10px">سنكسار النهارده (${ct.d} ${COPTIC_MONTHS[ct.m-1]})</button>
      </div>
      <div class="chgrid" style="grid-template-columns:repeat(3,1fr)">${COPTIC_MONTHS.map((n,i)=>`<button data-m="${i+1}">${n}</button>`).join('')}</div>`;
    $('#syToday').onclick=()=>go('synax',{m:ct.m,d:ct.d});
    document.querySelectorAll('[data-m]').forEach(x=>x.onclick=()=>go('synax',{m:+x.dataset.m}));
    return;
  }
  const data = await loadSyn(p.m);
  const nd = Object.keys(data).length;
  if(!p.d){
    view.innerHTML = `
      <div class="reader-head"><button class="iconbtn" id="back">→</button><div class="rh-title">شهر ${COPTIC_MONTHS[p.m-1]}</div></div>
      <div class="chgrid">${Array.from({length:nd},(_,i)=>`<button data-d="${i+1}">${i+1}</button>`).join('')}</div>`;
    $('#back').onclick=()=>go('synax');
    document.querySelectorAll('[data-d]').forEach(x=>x.onclick=()=>go('synax',{m:p.m,d:+x.dataset.d}));
    return;
  }
  const items = data[p.d] || [];
  const prev = p.d>1 ? {m:p.m,d:p.d-1} : (p.m>1 ? {m:p.m-1,d:p.m-1===13?6:30} : {m:13,d:6});
  const next = p.d<nd ? {m:p.m,d:p.d+1} : (p.m<13 ? {m:p.m+1,d:1} : {m:1,d:1});
  view.innerHTML = `
    <div class="reader-head">
      <button class="iconbtn" id="back">→</button>
      <div class="rh-title">${p.d} ${COPTIC_MONTHS[p.m-1]}</div>
      <button class="iconbtn" id="fsminus">أ-</button><button class="iconbtn" id="fsplus">أ+</button>
    </div>
    <div class="reader tafsir" style="font-size:${size}px">
      ${items.map(it=>`<h3 class="tf-h">${esc(it.t)}</h3>${it.p.map(x=>`<p class="tf-p">${esc(x)}</p>`).join('')}`).join('') || '<div class="empty">لا توجد بيانات لهذا اليوم.</div>'}
    </div>
    <div class="note" style="margin-top:14px">المصدر: السنكسار القبطي الأرثوذكسي (copticchurch.net).</div>
    <div class="row" style="margin-top:18px">
      <button class="btn ghost sm" id="prev">‹ اليوم السابق</button><span class="spacer"></span><button class="btn ghost sm" id="next">اليوم التالي ›</button>
    </div>`;
  $('#back').onclick=()=>go('synax',{m:p.m});
  $('#prev').onclick=()=>go('synax',prev); $('#next').onclick=()=>go('synax',next);
  $('#fsminus').onclick=()=>{ LS.set('fontsize', Math.max(16, size-2)); V.synax(p); };
  $('#fsplus').onclick=()=>{ LS.set('fontsize', Math.min(32, size+2)); V.synax(p); };
};

/* ---------------- router ---------------- */
let CURRENT = 'home';
function go(v, params){
  CURRENT = v;
  document.querySelectorAll('.navbtn').forEach(b=> b.classList.toggle('on', b.dataset.v===v || (v==='book'&&b.dataset.v==='bible') || (v==='read'&&b.dataset.v==='bible') || (v==='tafsir'&&b.dataset.v==='bible') || (v==='synax'&&b.dataset.v==='synax') || (v==='favs'&&b.dataset.v==='home') || ((v==='prayers'||v==='prayer'||v==='agpeyaHour')&&b.dataset.v==='agpeya') || (v==='search'&&b.dataset.v==='bible') || (v==='priests'&&b.dataset.v==='church') || ((v==='login'||v==='register'||v==='dash')&&b.dataset.v==='services')));
  window.scrollTo(0,0);
  view.innerHTML = '<div class="empty">...</div>';
  (V[v]||V.home)(params).catch(e=>{ console.error(e); view.innerHTML = `<div class="empty">حصلت مشكلة في التحميل.<br><button class="btn ghost sm" onclick="location.reload()">حدّث الصفحة</button></div>`; });
}
document.querySelectorAll('.navbtn').forEach(b=> b.onclick=()=>go(b.dataset.v));
$('#tb-search').onclick=()=>go('search');
$('#tb-user').onclick=async()=>{ if(ME===null) await refreshMe().catch(()=>{}); go(ME&&ME.session?'dash':'login'); };

/* ---------------- boot ---------------- */
(async function boot(){
  // splash: first time per session, min 2.6s
  const t0 = Date.now();
  await loadIndex().catch(()=>{});
  refreshMe().catch(()=>{});
  const wait = Math.max(0, 2600-(Date.now()-t0));
  setTimeout(()=> $('#splash').classList.add('hide'), wait);
  notifyPermission();
  go('home');
  if('serviceWorker' in navigator){ try{ await navigator.serviceWorker.register('sw.js'); }catch(e){} }
})();
})();

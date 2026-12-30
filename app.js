{
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const r1=n=>Math.round((+n||0)*100)/100;
const fmt=n=>r1(n).toLocaleString('he-IL',{maximumFractionDigits:2});
const money=n=>`<span class="num">${fmt(n)} ₪</span>`;
const signed=(n,cur=1)=>{n=r1(n);const c=n>0?'pos':n<0?'neg':'mut';return `<span class="num ${c}">${n>0?'+':n<0?'−':''}${fmt(Math.abs(n))}${cur?' ₪':''}</span>`};
const nm=n=>`<span class="num">${fmt(n)}</span>`;
const sn=n=>signed(n,0);
const plainSigned=n=>{n=r1(n);return (n>0?'+':n<0?'-':'')+fmt(Math.abs(n))+' ₪'};
const sum=a=>a.reduce((s,x)=>s+(+x||0),0);
const TOL=15, SEATS=9, AMTS=[50,60,100];
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
const DAYS=['א','ב','ג','ד','ה','ו','ש'];
const fdate=(s,wd)=>{if(!s)return '';const [y,m,d]=s.split('-').map(Number);const t=`${d}.${m}.${String(y).slice(2)}`;return wd?`יום ${DAYS[new Date(y,m-1,d).getDay()]}׳ ${t}`:t};
const S={players:{},games:[],live:null,admin:false,db:null,ld:{p:0,g:0,l:0},ready:false,failed:'',period:'all',chartSel:null,tab:'game'};
const pname=(id,fb)=>S.players[id]?.name||fb||'שחקן שנמחק';
const byName=(a,b)=>a.name.localeCompare(b.name,'he');
const activeP=()=>Object.values(S.players).filter(p=>!p.archived).sort(byName);
const allP=()=>Object.values(S.players).sort(byName);
const toast=m=>{const t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(toast.h);toast.h=setTimeout(()=>t.classList.remove('on'),2200)};
const setSync=s=>{$('#sync').className='sync '+s};

/* ---------- writes (serial queue) ---------- */
let q=Promise.resolve(),pend=0,pendLive=0;
function W(fn){pend++;setSync('saving');q=q.then(fn).then(()=>setSync(pend>1?'saving':''),e=>{console.error(e);setSync('err');toast('השמירה נכשלה – בדוק חיבור ונסה שוב')}).finally(()=>{pend--});return q}
function rowOf(t,d){if(t==='games')return {id:d.id,date:d.date,loc:d.loc,loc_name:d.locName||null,entries:d.entries||[],created:d.created||Date.now(),started:d.started||null,ended:d.ended||null};return {id:d.id,name:d.name,archived:!!d.archived,created:d.created||Date.now()}}
const chk=r=>{if(r.error)throw r.error;return r};
const setDoc=(p,d)=>{const [t]=p.split('/');return W(async()=>chk(await S.sb.from(t).upsert(rowOf(t,d))))};
const delDoc=p=>{const [t,id]=p.split('/');return W(async()=>chk(await S.sb.from(t).delete().eq('id',id)))};
function setLive(o){S.live=o;pendLive++;render();W(async()=>chk(o?await S.sb.from('live').upsert({id:1,data:o,updated_at:new Date().toISOString()}):await S.sb.from('live').delete().eq('id',1))).finally(()=>{pendLive--})}
const L=()=>JSON.parse(JSON.stringify(S.live));
const uid=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,6);

/* ---------- sheet ---------- */
function sheet(html,bind){$('#sb').innerHTML=`<button class="sh-x" data-close aria-label="סגור">×</button>`+html;$('#sheet').classList.add('on');$('#shade').classList.add('on');bind&&bind($('#sb'))}
function closeSheet(){$('#sheet').classList.remove('on');$('#shade').classList.remove('on');S.sheetFn=null}
$('#shade').onclick=closeSheet;
$('#sheet').addEventListener('click',e=>{if(e.target.closest('[data-close]'))closeSheet()});
function confirmSheet(title,text,label,fn,danger=true){sheet(`<h3>${esc(title)}</h3><p class="note">${esc(text)}</p><div class="stack2"><button class="btn ${danger?'danger':'gold'}" id="ok">${esc(label)}</button><button class="btn ghost" data-close>ביטול</button></div>`,b=>b.querySelector('#ok').onclick=()=>{closeSheet();fn()})}
const opts=(list,sel,blank)=>(blank?`<option value="">${esc(blank)}</option>`:'')+list.map(p=>`<option value="${esc(p.id)}"${p.id===sel?' selected':''}>${esc(p.name)}${p.archived?' (ארכיון)':''}</option>`).join('');

/* ---------- tabs ---------- */
function go(t){try{history.replaceState(null,'','#'+t)}catch{}setTab(t);scrollTo(0,0)}
function setTab(h){const t=h||(location.hash||'#game').slice(1);S.tab=['game','history','stats','players'].includes(t)?t:'game';document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('on',x.id==='tab-'+S.tab));document.querySelectorAll('.nav a').forEach(a=>a.classList.toggle('on',a.dataset.t===S.tab));if(S.tab==='stats')requestAnimationFrame(drawChart)}
addEventListener('hashchange',()=>{setTab();scrollTo(0,0)});

/* ---------- live game ---------- */
const seatTot=s=>sum(s.buys||[]);
const hm=ms=>{const m=Math.max(0,Math.floor(ms/60000));return `${Math.floor(m/60)}:${String(m%60).padStart(2,'0')}`};
const clockOf=t=>{const d=new Date(t);return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`};
const durTxt=(a,b)=>`<span class="num">${hm(b-a)}</span> שעות`;
const perHour=(tot,a,b)=>(b-a)>=30*60000?Math.round(tot/((b-a)/3600000)):null;
function clockHtml(g){if(!g.started)return '';return `<span class="clock"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg><b class="num" id="clk">${hm(Date.now()-g.started)}</b><span>מאז ${clockOf(g.started)}</span></span>`}
setInterval(()=>{const c=document.getElementById('clk');if(c&&S.live?.started)c.textContent=hm(Date.now()-S.live.started)},15000);
function seatPos(i){const a=(90+i*(360/SEATS))*Math.PI/180;return {x:50-46*Math.cos(a),y:50+44*Math.sin(a)}}
/* ---------- rotating facts ---------- */
const bd=x=>`<bdi dir="ltr">${esc(x)}</bdi>`;
const nmB=id=>`<b>${esc(pname(id))}</b>`;
const ORD=['','ראשונה','שנייה','שלישית','רביעית','חמישית','שישית','שביעית','שמינית','תשיעית','עשירית'];
const pick=a=>a[Math.floor(Math.random()*a.length)];
function buildFacts(){
  const F=[],add=(cat,who,html)=>F.push({cat,who:who||'',html});
  const act=id=>S.players[id]&&!S.players[id].archived;
  const gs=[...S.games].sort((a,b)=>a.date.localeCompare(b.date)||(a.created||0)-(b.created||0));
  const P=agg(gs).filter(p=>act(p.id)).sort((a,b)=>b.net-a.net);
  const ents=gs.flatMap(g=>g.entries.filter(e=>act(e.p)).map(e=>({...e,net:r1(e.out-e.in),g})));
  const pots=gs.map(g=>({g,t:gTot(g).tin})),bigPot=pots.reduce((a,b)=>!a||b.t>a.t?b:a,null);
  const timed=gs.filter(g=>g.started&&g.ended),longest=timed.reduce((a,b)=>!a||b.ended-b.started>a.ended-a.started?b:a,null);
  const hostCount={};gs.forEach(g=>hostCount[g.loc]=(hostCount[g.loc]||0)+1);
  const L=S.live;
  if(L){
    const seats=L.seats.filter(s=>s&&act(s.p)),now=Date.now(),pot=sum(L.seats.filter(Boolean).map(seatTot));
    const playing=seats.filter(s=>!s.left),mx=Math.max(0,...playing.map(s=>(s.buys||[]).length));
    const top=playing.filter(s=>(s.buys||[]).length===mx);
    if(mx>=2&&top.length===1)add('live-buys',top[0].p,`${nmB(top[0].p)} כבר בכניסה ה${ORD[mx]||'מספר '+mx} שלו הערב: הכי הרבה כניסות על השולחן`);
    if(bigPot&&pot>0){if(pot>bigPot.t)add('live-pot','',`שיא קופה! כבר ${bd(fmt(pot)+' ₪')} על השולחן, הכי הרבה אי פעם`);
      else if(pot>=bigPot.t*0.5)add('live-pot','',`כבר ${bd(fmt(pot)+' ₪')} על השולחן. עוד ${bd(fmt(bigPot.t-pot)+' ₪')} ונשבור את שיא הקופה (${bd(fmt(bigPot.t)+' ₪')})`);
      else add('live-pot','',`כרגע ${bd(fmt(pot)+' ₪')} על השולחן מ-${bd(playing.length)} שחקנים פעילים`)}
    if(L.started){const el=now-L.started;
      if(longest&&el>longest.ended-longest.started)add('live-time','',`זה כבר הערב הארוך ביותר שלנו: ${bd(hm(el))} שעות ועדיין משחקים`);
      else if(longest&&el>=3600000)add('live-time','',`הערב נמשך כבר ${bd(hm(el))} שעות. השיא הוא ${bd(hm(longest.ended-longest.started))} (${bd(fdate(longest.date))})`);
      if(el>=3600000){const one=playing.filter(s=>(s.buys||[]).length===1);if(one.length&&one.length<playing.length){const s=pick(one);add('live-first',s.p,`${nmB(s.p)} עדיין על הכניסה הראשונה שלו, ${bd(fmt(seatTot(s))+' ₪')} בלבד`)}}}
    seats.filter(s=>s.left&&(+s.out||0)>seatTot(s)).forEach(s=>add('live-left',s.p,`${nmB(s.p)} פרט מוקדם ויצא עם ${bd(plainSigned(s.out-seatTot(s)))}`));
    if(L.loc&&act(L.loc))add('live-host',L.loc,`הערב משחקים אצל ${nmB(L.loc)}. זה הערב ה-${bd((hostCount[L.loc]||0)+1)} שמתקיים אצלו`);
    const sp=seats.map(s=>P.find(p=>p.id===s.p)).filter(Boolean);
    if(sp.length>=2){const lead=sp[0];add('live-leader',lead.id,`המוביל בטבלה הכללית מבין היושבים הערב: ${nmB(lead.id)} עם ${bd(plainSigned(lead.net))}`)}
  }
  if(gs.length){
    const gl=gs[gs.length-1],le=gl.entries.filter(e=>act(e.p)).map(e=>({...e,net:r1(e.out-e.in)})).sort((a,b)=>b.net-a.net);
    const ctx=`בערב האחרון (${bd(fdate(gl.date))} אצל ${esc(pname(gl.loc,gl.locName))})`;
    if(le[0]?.net>0)add('last-win',le[0].p,`${ctx} ${nmB(le[0].p)} לקח הכי הרבה: ${bd(plainSigned(le[0].net))}`);
    const lo=le[le.length-1];if(lo&&lo.net<0)add('last-loss',lo.p,`${ctx} ${nmB(lo.p)} השאיר על השולחן ${bd(fmt(-lo.net)+' ₪')}. לא הערב שלו`);
    if(!L){const [y,m,d]=gl.date.split('-').map(Number),days=Math.round((new Date().setHours(0,0,0,0)-new Date(y,m-1,d))/864e5);
      add('since','',days<=0?'הערב האחרון היה היום':days===1?'הערב האחרון היה אתמול. מתי הבא?':`עברו ${bd(days)} ימים מאז הערב האחרון`)}
  }
  const best=ents.reduce((a,b)=>!a||b.net>a.net?b:a,null);
  if(best&&best.net>0)add('rec-win',best.p,`ב-${bd(fdate(best.g.date))} ${nmB(best.p)} נכנס עם ${bd(fmt(best.in)+' ₪')} ויצא עם ${bd(fmt(best.out)+' ₪')}: הזכייה הגדולה בתולדות הקבוצה (${bd(plainSigned(best.net))})`);
  const worst=ents.reduce((a,b)=>!a||b.net<a.net?b:a,null);
  if(worst&&worst.net<0)add('rec-loss',worst.p,`הערב הכי יקר: ${nmB(worst.p)} השאיר ${bd(fmt(-worst.net)+' ₪')} ב-${bd(fdate(worst.g.date))}. מאז הוא כבר שכח מזה`);
  if(bigPot&&!L)add('rec-pot','',`הקופה הגדולה הייתה ב-${bd(fdate(bigPot.g.date))} אצל ${esc(pname(bigPot.g.loc,bigPot.g.locName))}: ${bd(fmt(bigPot.t)+' ₪')}`);
  if(longest&&!L)add('rec-time','',`הערב הארוך ביותר נמשך ${bd(hm(longest.ended-longest.started))} שעות (${bd(fdate(longest.date))} אצל ${esc(pname(longest.loc,longest.locName))})`);
  if(P.length>=2){const [a,b]=P,gap=r1(a.net-b.net);
    add('race',a.id,gap<=100?`קרב צמוד על הפסגה: רק ${bd(fmt(gap)+' ₪')} מפרידים בין ${nmB(a.id)} (${bd(plainSigned(a.net))}) ל${nmB(b.id)} (${bd(plainSigned(b.net))})`
      :`${nmB(a.id)} מוביל בטבלה הכללית עם ${bd(plainSigned(a.net))}, פער של ${bd(fmt(gap)+' ₪')} מהמקום השני`);
    const z=P[P.length-1];if(z.net<0)add('bottom',z.id,`${nmB(z.id)} סוגר את הטבלה עם ${bd(plainSigned(z.net))}. יש עוד הרבה ערבים לתקן`)}
  P.forEach(p=>{if(p.cur>=2&&p.cs>0)add('streak-w',p.id,`${nmB(p.id)} ב-${bd(p.cur)} ערבים רצופים ברווח`);
    if(p.cur>=2&&p.cs<0)add('streak-l',p.id,pick([`${nmB(p.id)} ב-${bd(p.cur)} ערבים רצופים בהפסד. אולי הערב זה ישתנה?`,`${nmB(p.id)} בסדרה של ${bd(p.cur)} הפסדים רצופים. הקלפים חייבים לו אחד`]))});
  if(P.length){const bigIn=[...P].sort((a,b)=>b.in-a.in)[0];add('most-in',bigIn.id,`${nmB(bigIn.id)} הכניס הכי הרבה כסף מכולם: ${bd(fmt(bigIn.in)+' ₪')} ב-${bd(bigIn.n)} ערבים`);
    const wr=P.filter(p=>p.n>=3).sort((a,b)=>b.wins/b.n-a.wins/a.n||b.n-a.n)[0];if(wr&&wr.wins)add('winrate',wr.id,`${nmB(wr.id)} ברווח ב-${bd(wr.wins)} מתוך ${bd(wr.n)} ערבים: אחוז ההצלחה הגבוה בקבוצה`);
    const loyal=[...P].sort((a,b)=>b.n-a.n)[0];add('loyal',loyal.id,loyal.n===gs.length?`${nmB(loyal.id)} השתתף בכל ${bd(gs.length)} הערבים: הנאמן של הקבוצה`:`${nmB(loyal.id)} השתתף ב-${bd(loyal.n)} מתוך ${bd(gs.length)} ערבים, יותר מכולם`);
    P.filter(p=>p.home.length>=2).forEach(p=>{const h=sum(p.home)/p.home.length;if(h>0)add('home',p.id,`${nmB(p.id)} מרוויח בממוצע ${bd(plainSigned(Math.round(h)))} כשהוא מארח. יתרון הבית?`)})}
  const hk=Object.entries(hostCount).filter(([id])=>act(id)).sort((a,b)=>b[1]-a[1])[0];
  if(hk&&hk[1]>=2)add('host',hk[0],`${nmB(hk[0])} המארח הקבוע: ${bd(hk[1])} מתוך ${bd(gs.length)} הערבים היו אצלו`);
  if(gs.length)add('total','',`עד היום שוחקו ${bd(fmt(sum(pots.map(x=>x.t)))+' ₪')} ב-${bd(gs.length)} ערבים`);
  if(!F.length)add('hello','','ברוכים הבאים לפוקר בנופי');
  return F;
}
const TK={hist:[],html:'',t:null};
function nextFact(){
  const F=buildFacts(),live=F.filter(f=>f.cat.startsWith('live-')),recent=TK.hist.slice(-6),seen=TK.hist.slice(-10).map(h=>h.html);
  const fresh=f=>!seen.includes(f.html)&&!recent.some(h=>h.cat===f.cat||(f.who&&h.who===f.who));
  let pool=F.filter(fresh);
  if(live.length&&TK.hist.length%2===0){const lp=live.filter(fresh);if(lp.length)pool=lp}
  if(!pool.length)pool=F.filter(f=>f.html!==TK.html);
  if(!pool.length)pool=F;
  const f=pick(pool);TK.hist.push(f);if(TK.hist.length>12)TK.hist.shift();TK.html=f.html;return f.html;
}
function tickerHtml(){if(!TK.html)TK.html=nextFact();return `<div class="tick" id="tick" aria-live="polite"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.4 5.3 5.6.6-4.2 3.8 1.2 5.6L12 15.4 7 18.3l1.2-5.6L3 8.9l5.6-.6z"/></svg><span id="tk">${TK.html}</span></div>`}
TK.t=setInterval(()=>{const el=document.getElementById('tick');if(!el||!S.ready)return;el.classList.add('f');setTimeout(()=>{const s=document.getElementById('tk');if(s)s.innerHTML=nextFact();const e2=document.getElementById('tick');e2&&e2.classList.remove('f')},300)},15000);
function renderGame(){
  const el=$('#game');
  if(!S.ready){el.innerHTML=`<div class="state">${S.failed||'טוען נתונים…'}</div>`;return}
  const g=S.live;
  if(!g){
    el.innerHTML=`<div class="hero"><div class="tbl"><div class="rim"><div class="felt"><div class="line"></div><div class="pot"><small>השולחן פנוי</small><div class="chips"><i></i><i></i><i></i></div></div></div></div></div>
    ${tickerHtml()}
    ${S.admin?`<p>מוכנים לערב? בחר תאריך ומיקום ופתח את השולחן.</p><div class="acts"><button class="btn gold" id="newg">משחק חדש</button></div>`:`<p>אין משחק פעיל כרגע. כשייפתח ערב חדש, השולחן יופיע כאן בזמן אמת.</p>`}</div>`;
    S.admin&&(el.querySelector('#newg').onclick=()=>startSheet());return}
  const seated=g.seats.filter(Boolean),pot=sum(seated.map(seatTot)),out=sum(seated.filter(s=>s.left).map(s=>+s.out||0));
  const seats=g.seats.map((s,i)=>{const p=seatPos(i),st=`right:${p.x}%;top:${p.y}%`;
    if(!s)return S.admin?`<button class="seat empty" style="${st}" data-seat="${i}" aria-label="הושב שחקן במושב ${i+1}">+</button>`:`<div class="seat empty ro" style="${st}"></div>`;
    const nm=pname(s.p,s.n).split(' '),b=s.buys||[];const bk=b.length>4?`…${b.slice(-3).join('·')}`:b.join('·');
    return `<button class="seat${s.left?' left':''}" style="${st}" data-seat="${i}"><span class="nm">${esc(nm[0])}<br>${esc(nm.slice(1).join(' '))}</span><span class="tot num">${fmt(seatTot(s))} ₪</span>${s.left?`<span class="lf num">פרט ${fmt(s.out)} ₪</span>`:`<span class="bk num">${esc(bk)||'—'}</span>`}</button>`}).join('');
  el.innerHTML=`<div class="ghead"><div class="meta"><b>${esc(fdate(g.date,1))}</b><span class="mut">אצל ${esc(pname(g.loc))}</span>${clockHtml(g)}</div>${S.admin?`<button class="btn sm ghost" id="edl">שינוי תאריך / מיקום</button>`:''}</div>
  ${tickerHtml()}
  <div class="tbl"><div class="rim"><div class="felt"><div class="line"></div><div class="pot"><small>על השולחן</small><b class="num">${fmt(pot-out)} ₪</b><small>${seated.filter(s=>!s.left).length} משחקים · סה״כ נכנס ${fmt(pot)} ₪</small></div></div></div>${seats}</div>
  ${S.admin?`<div class="acts"><button class="btn gold" id="sum">סיכום משחק</button><div class="row"><button class="btn sm" id="one">פריטת שחקן בודד</button><button class="btn sm danger" id="cancel">ביטול משחק</button></div></div>`:`<p class="note" style="text-align:center">צפייה בלבד – השולחן מתעדכן בזמן אמת</p>`}`;
  el.querySelectorAll('[data-seat]').forEach(b=>b.onclick=()=>{const i=+b.dataset.seat;g.seats[i]?seatSheet(i):pickSheet(i)});
  if(S.admin){el.querySelector('#edl').onclick=()=>startSheet(true);el.querySelector('#sum').onclick=summarySheet;el.querySelector('#one').onclick=()=>cashSheet();
    el.querySelector('#cancel').onclick=()=>confirmSheet('לבטל את המשחק?','כל הנתונים של הערב הנוכחי יימחקו ולא יישמרו בהיסטוריה.','כן, בטל משחק',()=>{setLive(null);toast('המשחק בוטל')})}
}
function startSheet(edit){
  const g=S.live,list=edit?allP():activeP();
  sheet(`<h3>${edit?'עדכון פרטי הערב':'משחק חדש'}</h3><div class="stack2"><label class="field">תאריך<input type="date" id="d" value="${esc(edit?g.date:today())}"></label>
  <label class="field">מיקום – אצל מי משחקים?<select id="l">${opts(list,edit?g.loc:'','בחר שחקן')}</select></label>${edit?`<label class="field">שעת התחלה<input type="time" id="t" value="${esc(g.started?clockOf(g.started):'')}"></label>`:''}<button class="btn gold" id="go">${edit?'עדכון':'פתח שולחן'}</button></div>`,b=>{
    b.querySelector('#go').onclick=()=>{const d=b.querySelector('#d').value,l=b.querySelector('#l').value;if(!d||!l){toast('צריך לבחור תאריך ומיקום');return}
      if(edit){const n=L();n.date=d;n.loc=l;const tv=b.querySelector('#t').value;if(tv){const [hh,mi]=tv.split(':').map(Number),st=new Date(n.started||Date.now());st.setHours(hh,mi,0,0);if(st.getTime()>Date.now())st.setDate(st.getDate()-1);n.started=st.getTime()}setLive(n)}else setLive({date:d,loc:l,seats:Array(SEATS).fill(null),started:Date.now()});closeSheet()}})
}
function pickSheet(i){
  if(!S.admin)return;const used=new Set(S.live.seats.filter(Boolean).map(s=>s.p));
  const free=activeP().filter(p=>!used.has(p.id)),arch=allP().filter(p=>p.archived&&!used.has(p.id));
  sheet(`<h3>מושב ${i+1}</h3><p class="note">בחר שחקן שיישב כאן</p><div class="pick" style="margin-top:12px">${free.map(p=>`<button class="btn" data-p="${esc(p.id)}">${esc(p.name)}</button>`).join('')||'<p class="note">כל השחקנים כבר יושבים.</p>'}</div>
  ${arch.length?`<details class="arch"><summary>שחקנים מהארכיון (${arch.length})</summary><div class="pick">${arch.map(p=>`<button class="btn" data-p="${esc(p.id)}">${esc(p.name)}</button>`).join('')}</div></details>`:''}`,b=>
  b.querySelectorAll('[data-p]').forEach(x=>x.onclick=()=>{const n=L();n.seats[i]={p:x.dataset.p,n:pname(x.dataset.p),buys:[],left:false,out:null};setLive(n);seatSheet(i)}))
}
function seatSheet(i){
  const s=S.live?.seats[i];if(!s){closeSheet();return}
  const b=s.buys||[],tot=seatTot(s);
  const head=`<h3>${esc(pname(s.p,s.n))}</h3><div>סה״כ נכנס: <b style="color:var(--gold2);font-size:22px">${money(tot)}</b>${s.left?` · פרט ${money(s.out)} · ${signed((+s.out||0)-tot)}`:''}</div><div class="buys">${b.map(x=>`<span class="num">${fmt(x)}</span>`).join('')||'<span class="mut" style="background:none;border:0;padding:0">עוד אין כניסות</span>'}</div>`;
  if(!S.admin){sheet(head);return}
  sheet(head+`<div class="stack2">${s.left?`<p class="note">השחקן עזב ופרט. כדי להוסיף לו כניסה, החזר אותו לשולחן.</p><button class="btn" id="back">החזר לשולחן</button>`:`
  <div class="amts">${AMTS.map(a=>`<button class="btn gold" data-a="${a}"><span class="num">+${a}</span></button>`).join('')}</div>
  <div style="display:flex;gap:8px"><input class="inp" id="cu" type="number" inputmode="decimal" min="0" placeholder="סכום אחר"><button class="btn" id="cua">הוסף</button></div>
  <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" id="undo" ${b.length?'':'disabled'}>ביטול כניסה אחרונה${b.length?` (${fmt(b[b.length-1])})`:''}</button><button class="btn sm" id="co">פריטה</button></div>`}
  <button class="btn sm danger" id="rm">הסרה מהכיסא</button></div>`,x=>{
    const add=a=>{a=r1(a);if(!(a>0)){toast('סכום לא תקין');return}const n=L();n.seats[i].buys.push(a);setLive(n);closeSheet();toast(`נוסף ${fmt(a)} ₪ ל${pname(s.p,s.n)}`)};
    x.querySelectorAll('[data-a]').forEach(k=>k.onclick=()=>add(+k.dataset.a));
    const cu=x.querySelector('#cua');cu&&(cu.onclick=()=>add(+x.querySelector('#cu').value));
    const u=x.querySelector('#undo');u&&(u.onclick=()=>{const n=L();const v=n.seats[i].buys.pop();setLive(n);seatSheet(i);toast(`בוטלה כניסה של ${fmt(v)} ₪`)});
    const co=x.querySelector('#co');co&&(co.onclick=()=>cashSheet(i));
    const bk=x.querySelector('#back');bk&&(bk.onclick=()=>{const n=L();n.seats[i].left=false;n.seats[i].out=null;setLive(n);seatSheet(i)});
    x.querySelector('#rm').onclick=()=>{const go=()=>{const n=L();n.seats[i]=null;setLive(n);closeSheet()};b.length?confirmSheet('להסיר מהכיסא?',`ל${pname(s.p,s.n)} רשומות כניסות בסך ${fmt(tot)} ₪. הן יימחקו מהערב.`,'הסר',go):go()}
  })
}
function cashSheet(pre){
  const g=S.live,cands=g.seats.map((s,i)=>({s,i})).filter(o=>o.s&&!o.s.left);
  if(!cands.length){toast('אין שחקנים פעילים בשולחן');return}
  const sel=pre??cands[0].i;
  sheet(`<h3>פריטת שחקן בודד</h3><p class="note">לשחקן שעוזב מוקדם. אחרי הפריטה הכיסא שלו יסומן כמי שעזב, ואפשר להמשיך את הערב כרגיל.</p><div class="stack2">
  <label class="field">שחקן<select id="w">${cands.map(o=>`<option value="${o.i}"${o.i===sel?' selected':''}>${esc(pname(o.s.p,o.s.n))}</option>`).join('')}</select></label>
  <label class="field">סכום שלקח בסוף (₪)<input id="o" type="number" inputmode="decimal" min="0" placeholder="0"></label><div class="bal" id="inf"></div>
  <button class="btn gold" id="ok">אישור פריטה</button></div>`,b=>{
    const inf=()=>{const s=g.seats[+b.querySelector('#w').value],o=+b.querySelector('#o').value||0;b.querySelector('#inf').innerHTML=`נכנס ${money(seatTot(s))} · לוקח ${money(o)} · נטו ${signed(o-seatTot(s))}`};
    b.querySelector('#w').onchange=inf;b.querySelector('#o').oninput=inf;inf();
    b.querySelector('#ok').onclick=()=>{const i=+b.querySelector('#w').value,o=r1(+b.querySelector('#o').value||0);if(o<0){toast('סכום לא תקין');return}const n=L();n.seats[i].left=true;n.seats[i].out=o;setLive(n);closeSheet();toast(`${pname(n.seats[i].p)} פרט ${fmt(o)} ₪`)}})
}
function summarySheet(){
  const g=S.live,rows=g.seats.map((s,i)=>({s,i})).filter(o=>o.s);
  if(!rows.length){toast('אין שחקנים בשולחן');return}
  sheet(`<h3>סיכום משחק</h3><p class="note">הזן כמה כל שחקן לקח בסוף הערב (אפשר 0). שחקנים שכבר פרטו מופיעים עם הסכום שלהם.</p>
  <div style="margin-top:10px">${rows.map(o=>`<div class="srow"><b>${esc(pname(o.s.p,o.s.n))}</b><span class="mut num" style="font-size:14px">נכנס ${fmt(seatTot(o.s))}</span><input class="inp" type="number" inputmode="decimal" min="0" placeholder="0" data-i="${o.i}" value="${o.s.left?esc(o.s.out):''}"></div>`).join('')}</div>
  ${g.started?(()=>{const now=Date.now(),tin=sum(rows.map(o=>seatTot(o.s))),ph=perHour(tin,g.started,now);return `<p class="note" style="margin-top:12px">משך הערב: <b>${durTxt(g.started,now)}</b> (<span class="num">${clockOf(g.started)}–${clockOf(now)}</span>)${ph?` · נכנסו בממוצע <b class="num">${fmt(ph)} ₪</b> לשעה`:''}</p>`})():''}
  <div class="stack2"><div class="bal" id="bal"></div><button class="btn gold" id="save">שמירת הערב</button></div>`,b=>{
    let force=false;
    const calc=()=>{const tin=sum(rows.map(o=>seatTot(o.s))),tout=sum([...b.querySelectorAll('[data-i]')].map(x=>+x.value||0)),d=r1(tout-tin),bad=Math.abs(d)>TOL;
      const bl=b.querySelector('#bal');bl.className='bal '+(bad?'bad':'good');
      bl.innerHTML=`כניסות ${money(tin)} · משיכות ${money(tout)}<br>${d===0?'הקופה מאוזנת':`פער של ${money(Math.abs(d))} (${d>0?'יצא יותר ממה שנכנס':'חסר כסף בקופה'}) ${bad?'– גדול מ-15 ₪, כדאי לבדוק':'– בטווח התקין'}`}`;
      return bad};
    b.querySelectorAll('[data-i]').forEach(x=>x.oninput=()=>{force=false;b.querySelector('#save').textContent='שמירת הערב';calc()});calc();
    b.querySelector('#save').onclick=()=>{if(calc()&&!force){force=true;b.querySelector('#save').textContent='שמירה למרות הפער';toast('הפער גדול מ-15 ₪. לחץ שוב כדי לשמור בכל זאת');return}
      const outs={};b.querySelectorAll('[data-i]').forEach(x=>outs[x.dataset.i]=r1(+x.value||0));
      const entries=rows.map(o=>({p:o.s.p,n:pname(o.s.p,o.s.n),in:seatTot(o.s),out:outs[o.i],buys:o.s.buys})).filter(e=>e.in||e.out);
      const id=uid('g');setDoc('games/'+id,{id,date:g.date,loc:g.loc,locName:pname(g.loc),entries,created:Date.now(),started:g.started||null,ended:g.started?Date.now():null});setLive(null);closeSheet();toast('הערב נשמר בהיסטוריה');go('history')};
  })
}

/* ---------- history ---------- */
const gTot=g=>({tin:sum(g.entries.map(e=>e.in)),tout:sum(g.entries.map(e=>e.out))});
const sortedG=()=>[...S.games].sort((a,b)=>b.date.localeCompare(a.date)||(b.created||0)-(a.created||0));
function shareText(g){const es=[...g.entries].sort((a,b)=>(b.out-b.in)-(a.out-a.in));const t=gTot(g);
  return `פוקר – ${fdate(g.date,1)}, אצל ${pname(g.loc,g.locName)}\n\n`+es.map((e,i)=>`${i+1}. ${pname(e.p,e.n)}: ${plainSigned(e.out-e.in)} (נכנס ${fmt(e.in)}, יצא ${fmt(e.out)})`).join('\n')+`\n\nסה״כ בקופה: ${fmt(t.tin)} ₪`}
function balBadge(g){const t=gTot(g),d=r1(t.tout-t.tin);if(d===0)return `<span class="badge ok">מאוזן</span>`;return `<span class="badge ${Math.abs(d)>TOL?'warn':'ok'}">פער ${fmt(Math.abs(d))} ₪</span>`}
function renderHistory(){
  const el=$('#history');if(!S.ready){el.innerHTML=`<div class="state">${S.failed||'טוען…'}</div>`;return}
  const gs=sortedG();
  el.innerHTML=`<div class="sec-h"><h2>משחקי עבר</h2>${S.admin?`<button class="btn sm gold" id="addg">+ הוספת ערב ידנית</button>`:''}</div>
  ${gs.length?`<div class="games">${gs.map(g=>{const es=[...g.entries].sort((a,b)=>(b.out-b.in)-(a.out-a.in)),t=gTot(g);
    return `<article class="card gcard"><h3>${esc(fdate(g.date,1))}</h3><div class="sub"><span>אצל ${esc(pname(g.loc,g.locName))}</span><span>${es.length} שחקנים</span>${g.started&&g.ended?`<span>${durTxt(g.started,g.ended)}${perHour(t.tin,g.started,g.ended)?` · <span class="num">${fmt(perHour(t.tin,g.started,g.ended))} ₪</span> לשעה`:''}</span>`:''}<span>קופה ${money(t.tin)}</span>${balBadge(g)}</div>
    <div class="scroll"><table><thead><tr><th></th><th>שחקן</th><th class="n">כניסות ₪</th><th class="n">משיכות ₪</th><th class="n">נטו ₪</th></tr></thead><tbody>
    ${es.map((e,i)=>`<tr><td class="rk">${i+1}</td><td>${esc(pname(e.p,e.n))}</td><td class="n">${nm(e.in)}</td><td class="n">${nm(e.out)}</td><td class="n"><b>${sn(e.out-e.in)}</b></td></tr>`).join('')}
    </tbody><tfoot><tr><td></td><td>סה״כ</td><td class="n">${nm(t.tin)}</td><td class="n">${nm(t.tout)}</td><td class="n">${sn(t.tout-t.tin)}</td></tr></tfoot></table></div>
    <div class="foot"><a class="btn sm" href="https://wa.me/?text=${encodeURIComponent(shareText(g))}" target="_blank" rel="noopener" style="text-decoration:none;display:inline-flex;align-items:center">שיתוף בווטסאפ</a><button class="btn sm ghost" data-copy="${esc(g.id)}">העתקה</button>
    ${S.admin?`<button class="btn sm ghost" data-ed="${esc(g.id)}">עריכה</button><button class="btn sm danger" data-del="${esc(g.id)}">מחיקה</button>`:''}</div></article>`}).join('')}</div>`:`<div class="state">עוד אין ערבים שמורים.</div>`}`;
  el.querySelector('#addg')?.addEventListener('click',()=>editSheet());
  el.querySelectorAll('[data-ed]').forEach(b=>b.onclick=()=>editSheet(S.games.find(g=>g.id===b.dataset.ed)));
  el.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{const g=S.games.find(x=>x.id===b.dataset.del);confirmSheet('למחוק את הערב?',`הערב מ-${fdate(g.date)} אצל ${pname(g.loc,g.locName)} יימחק מההיסטוריה ומהסטטיסטיקות.`,'מחק ערב',()=>{S.games=S.games.filter(x=>x.id!==g.id);render();delDoc('games/'+g.id);toast('הערב נמחק')})});
  el.querySelectorAll('[data-copy]').forEach(b=>b.onclick=async()=>{const g=S.games.find(x=>x.id===b.dataset.copy);try{await navigator.clipboard.writeText(shareText(g));toast('הסיכום הועתק')}catch{sheet(`<h3>העתקה</h3><textarea class="inp" style="min-height:220px" readonly>${esc(shareText(g))}</textarea>`)}});
}
function editSheet(g){
  const rows=g?g.entries.map(e=>({...e})):[{p:'',in:'',out:''},{p:'',in:'',out:''}];
  sheet(`<h3>${g?'עריכת ערב':'הוספת ערב ידנית'}</h3><div class="stack2"><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><label class="field">תאריך<input type="date" id="d" value="${esc(g?.date||today())}"></label><label class="field">מיקום<select id="l">${opts(allP(),g?.loc,'בחר')}</select></label></div>
  <div class="erow ehead"><span>שחקן</span><span>כניסות ₪</span><span>משיכות ₪</span><span></span></div><div id="rows" style="display:grid;gap:6px"></div>
  <button class="btn sm ghost" id="addr">+ הוספת שחקן</button><div class="bal" id="bal"></div><button class="btn gold" id="save">שמירה</button></div>`,b=>{
    const R=b.querySelector('#rows');let force=false;
    const draw=()=>{R.innerHTML=rows.map((r,i)=>`<div class="erow"><select class="inp" data-k="p" data-i="${i}">${opts(allP(),r.p,'בחר')}</select><input class="inp" type="number" inputmode="decimal" data-k="in" data-i="${i}" value="${esc(r.in)}" placeholder="0"><input class="inp" type="number" inputmode="decimal" data-k="out" data-i="${i}" value="${esc(r.out)}" placeholder="0"><button class="x" data-rm="${i}" aria-label="הסר שורה">×</button></div>`).join('');
      R.querySelectorAll('[data-k]').forEach(x=>{x.oninput=x.onchange=()=>{rows[+x.dataset.i][x.dataset.k]=x.value;force=false;b.querySelector('#save').textContent='שמירה';calc()}});
      R.querySelectorAll('[data-rm]').forEach(x=>x.onclick=()=>{rows.splice(+x.dataset.rm,1);draw()});calc()};
    const calc=()=>{const tin=sum(rows.map(r=>r.in)),tout=sum(rows.map(r=>r.out)),d=r1(tout-tin),bad=Math.abs(d)>TOL;const bl=b.querySelector('#bal');bl.className='bal '+(bad?'bad':'good');bl.innerHTML=`כניסות ${money(tin)} · משיכות ${money(tout)} · ${d===0?'מאוזן':`פער ${money(Math.abs(d))}${bad?' – גדול מ-15 ₪':' – תקין'}`}`;return bad};
    b.querySelector('#addr').onclick=()=>{rows.push({p:'',in:'',out:''});draw()};draw();
    b.querySelector('#save').onclick=()=>{const d=b.querySelector('#d').value,l=b.querySelector('#l').value,rs=rows.filter(r=>r.p);
      if(!d||!l){toast('צריך תאריך ומיקום');return}if(rs.length<2){toast('צריך לפחות שני שחקנים');return}
      if(new Set(rs.map(r=>r.p)).size!==rs.length){toast('אותו שחקן מופיע פעמיים');return}
      if(calc()&&!force){force=true;b.querySelector('#save').textContent='שמירה למרות הפער';toast('הפער גדול מ-15 ₪. לחץ שוב כדי לשמור');return}
      const id=g?.id||uid('g');const doc={...(g||{}),id,date:d,loc:l,locName:pname(l),entries:rs.map(r=>{const o={p:r.p,n:pname(r.p),in:r1(r.in),out:r1(r.out)};const old=g?.entries.find(e=>e.p===r.p);if(old?.buys&&sum(old.buys)===o.in)o.buys=old.buys;return o}),created:g?.created||Date.now()};
      S.games=[...S.games.filter(x=>x.id!==id),doc];render();setDoc('games/'+id,doc);closeSheet();toast(g?'הערב עודכן':'הערב נוסף')}})
}

/* ---------- stats ---------- */
function periodGames(){const t=today();return [...S.games].filter(g=>S.period==='all'||(S.period==='year'?g.date.slice(0,4)===t.slice(0,4):g.date.slice(0,7)===t.slice(0,7))).sort((a,b)=>a.date.localeCompare(b.date)||(a.created||0)-(b.created||0))}
function agg(gs){const P={};
  gs.forEach(g=>g.entries.forEach(e=>{const p=P[e.p]||(P[e.p]={id:e.p,name:pname(e.p,e.n),n:0,in:0,out:0,nets:[],home:[],away:[]});const net=r1(e.out-e.in);p.n++;p.in+=+e.in;p.out+=+e.out;p.nets.push({net,date:g.date});(g.loc===e.p?p.home:p.away).push(net)}));
  Object.values(P).forEach(p=>{p.net=r1(p.out-p.in);p.wins=p.nets.filter(x=>x.net>0).length;p.avg=p.net/p.n;p.roi=p.in?p.net/p.in*100:0;
    let cur=0,cs=0,bw=0,bl=0,run=0,rs=0;p.nets.forEach(x=>{const s=Math.sign(x.net);if(s&&s===rs)run++;else{run=s?1:0;rs=s}if(rs>0)bw=Math.max(bw,run);if(rs<0)bl=Math.max(bl,run)});cur=run;cs=rs;p.cur=cur;p.cs=cs;p.bw=bw;p.bl=bl});
  return Object.values(P)}
function tbl(head,rows){return `<div class="scroll"><table><thead><tr>${head.map(h=>`<th${h[1]?' class="n"':''}>${h[0]}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`}
let chartData=null;
const EXCL={has:id=>!!S.players[id]?.archived};
const profitTbl=(title,list)=>`<div class="card st"><h3>${title}</h3><p class="note">מהרווחי ביותר להפסדי ביותר</p>${tbl([['#'],['שחקן'],['ערבים',1],['כניסות ₪',1],['משיכות ₪',1],['רווח נקי ₪',1]],list.map((p,i)=>`<tr><td class="rk">${i+1}</td><td><b>${esc(p.name)}</b></td><td class="n num">${p.n}</td><td class="n">${nm(p.in)}</td><td class="n">${nm(p.out)}</td><td class="n"><b>${sn(p.net)}</b></td></tr>`))}</div>`;
function renderStats(){
  const el=$('#stats');if(!S.ready){el.innerHTML=`<div class="state">${S.failed||'טוען…'}</div>`;return}
  const gs=periodGames(),PA=agg(gs).sort((a,b)=>b.net-a.net),P=PA.filter(p=>!EXCL.has(p.id));
  const seg=`<div class="seg">${[['all','כל הזמנים'],['year','השנה'],['month','החודש']].map(([k,t])=>`<button data-pr="${k}" class="${S.period===k?'on':''}">${t}</button>`).join('')}</div>`;
  if(!gs.length){el.innerHTML=`<div class="sec-h"><h2>סטטיסטיקות</h2>${seg}</div><div class="state">אין ערבים בתקופה הזו.</div>`;bindSeg(el);return}
  const pots=gs.map(g=>({g,t:gTot(g).tin})),big=pots.reduce((a,b)=>b.t>a.t?b:a);
  const all=gs.flatMap(g=>g.entries.filter(e=>!EXCL.has(e.p)).map(e=>({name:pname(e.p,e.n),net:r1(e.out-e.in),date:g.date})));
  const wins=[...all].filter(x=>x.net>0).sort((a,b)=>b.net-a.net).slice(0,5),loss=[...all].filter(x=>x.net<0).sort((a,b)=>a.net-b.net).slice(0,5);
  const hosts={};gs.forEach(g=>{const h=hosts[g.loc]||(hosts[g.loc]={id:g.loc,name:pname(g.loc,g.locName),n:0,pot:0});h.n++;h.pot+=gTot(g).tin});
  const H=Object.values(hosts).sort((a,b)=>b.n-a.n||b.pot-a.pot);
  const avgS=a=>a.length?sn(sum(a)/a.length):'<span class="mut">—</span>';
  const streak=p=>p.cs>0?`<span class="pos">${p.cur} ברווח</span>`:p.cs<0?`<span class="neg">${p.cur} בהפסד</span>`:'<span class="mut">—</span>';
  el.innerHTML=`<div class="sec-h"><h2>סטטיסטיקות</h2>${seg}</div>
  <div class="tiles"><div class="tile"><small>ערבים</small><b class="num">${gs.length}</b>${(()=>{const tm=gs.filter(g=>g.started&&g.ended);return tm.length?`<span>ערב ממוצע: <span class="num" style="display:inline">${hm(sum(tm.map(g=>g.ended-g.started))/tm.length)}</span> שעות</span>`:''})()}</div><div class="tile"><small>סה״כ כסף ששוחק</small><b>${money(sum(pots.map(x=>x.t)))}</b></div><div class="tile"><small>קופה ממוצעת לערב</small><b>${money(sum(pots.map(x=>x.t))/gs.length)}</b></div><div class="tile"><small>הקופה הגדולה</small><b>${money(big.t)}</b><span>${esc(fdate(big.g.date))} אצל ${esc(pname(big.g.loc,big.g.locName))}</span></div></div>
  ${profitTbl('טבלת רווחים כללית',P)}
  <div class="card st"><h3>הרווח המצטבר לאורך הזמן</h3><p class="note">בחר שחקנים כדי להדגיש את הקו שלהם</p><div class="legend" id="lg">${P.map(p=>`<button data-c="${esc(p.id)}" class="${(S.chartSel||[]).includes(p.id)?'on':''}">${esc(p.name)}</button>`).join('')}</div><div class="fig"><svg id="ch" role="img" aria-label="גרף רווח מצטבר"></svg></div></div>
  <div class="card st"><h3>ביצועים לערב</h3><p class="note">ממוצע לערב ועקביות. תשואה = רווח נקי ביחס לסך הכניסות.</p>${tbl([['שחקן'],['רווח ממוצע ₪',1],['ערבים ברווח',1],['כניסה ממוצעת ₪',1],['תשואה',1]],[...P].sort((a,b)=>b.avg-a.avg).map(p=>`<tr><td>${esc(p.name)}</td><td class="n">${sn(p.avg)}</td><td class="n num">${Math.round(p.wins/p.n*100)}% <span class="mut">(${p.wins}/${p.n})</span></td><td class="n">${nm(p.in/p.n)}</td><td class="n num ${p.roi>0?'pos':p.roi<0?'neg':''}">${p.roi>0?'+':''}${Math.round(p.roi)}%</td></tr>`))}</div>
  <div class="two"><div class="card st"><h3>הזכיות הגדולות</h3><p class="note">ערב בודד</p>${tbl([['שחקן'],['תאריך'],['רווח ₪',1]],wins.map(x=>`<tr><td>${esc(x.name)}</td><td class="num mut">${esc(fdate(x.date))}</td><td class="n">${sn(x.net)}</td></tr>`))}</div>
  <div class="card st"><h3>ההפסדים הגדולים</h3><p class="note">ערב בודד</p>${tbl([['שחקן'],['תאריך'],['הפסד ₪',1]],loss.map(x=>`<tr><td>${esc(x.name)}</td><td class="num mut">${esc(fdate(x.date))}</td><td class="n">${sn(x.net)}</td></tr>`))}</div></div>
  <div class="card st"><h3>רצפים</h3><p class="note">רצף נוכחי, והרצף הארוך ביותר של ערבים ברציפות</p>${tbl([['שחקן'],['רצף נוכחי'],['שיא ברווח',1],['שיא בהפסד',1]],[...P].sort((a,b)=>b.cs*b.cur-a.cs*a.cur).map(p=>`<tr><td>${esc(p.name)}</td><td>${streak(p)}</td><td class="n num">${p.bw}</td><td class="n num">${p.bl}</td></tr>`))}</div>
  <div class="two"><div class="card st"><h3>מארחים</h3><p class="note">כמה ערבים התקיימו אצל כל אחד</p>${tbl([['מארח'],['ערבים',1],['קופה ממוצעת ₪',1]],H.map(h=>`<tr><td>${esc(h.name)}</td><td class="n num">${h.n}</td><td class="n">${nm(h.pot/h.n)}</td></tr>`))}</div>
  <div class="card st"><h3>יתרון הבית?</h3><p class="note">רווח ממוצע כשמארחים לעומת כשמשחקים אצל אחרים</p>${tbl([['שחקן'],['בבית ₪',1],['בחוץ ₪',1]],P.filter(p=>p.home.length).map(p=>`<tr><td>${esc(p.name)} <span class="mut">(${p.home.length})</span></td><td class="n">${avgS(p.home)}</td><td class="n">${avgS(p.away)}</td></tr>`))}</div></div>
  ${profitTbl('טבלת רווחים כללית-מורחבת',PA)}`;
  bindSeg(el);
  const ids=P.map(p=>p.id),cum={};ids.forEach(id=>cum[id]=[0]);
  gs.forEach(g=>{const m={};g.entries.forEach(e=>m[e.p]=r1(e.out-e.in));ids.forEach(id=>{const a=cum[id];a.push(a[a.length-1]+(m[id]||0))})});
  if(!S.chartSel)S.chartSel=P.slice(0,1).map(p=>p.id).concat(P.slice(-1).map(p=>p.id));
  chartData={dates:gs.map(g=>g.date),series:P.map(p=>({id:p.id,name:p.name,v:cum[p.id]}))};
  el.querySelectorAll('[data-c]').forEach(b=>b.onclick=()=>{const id=b.dataset.c,s=S.chartSel;S.chartSel=s.includes(id)?s.filter(x=>x!==id):[...s,id];b.classList.toggle('on');drawChart()});
  const svg=el.querySelector('#ch');if(svg){chartRO.disconnect();chartRO.observe(svg)}
}
function bindSeg(el){el.querySelectorAll('[data-pr]').forEach(b=>b.onclick=()=>{S.period=b.dataset.pr;S.chartSel=null;renderStats();drawChart()})}
const COLS=['#e2b54a','#47d08f','#f0605d','#6fb7ff','#c792ea','#ff9f5a','#5fd3d3','#f27bb0'];
function drawChart(){const s=$('#ch');if(!s||!chartData)return;const W=s.clientWidth,Hh=s.clientHeight;if(!W)return;
  const {dates,series}=chartData,n=dates.length,vals=series.flatMap(x=>x.v),mn=Math.min(0,...vals),mx=Math.max(0,...vals),pad={l:12,r:56,t:14,b:28},sm=W<520;
  const X=i=>pad.l+(i/(Math.max(n,1)))*(W-pad.l-pad.r),Y=v=>pad.t+(mx-v)/((mx-mn)||1)*(Hh-pad.t-pad.b);
  const ticks=[mn,mn/2,0,mx/2,mx].filter((v,i,a)=>a.indexOf(v)===i);
  let h=ticks.map(v=>`<line x1="${pad.l}" x2="${W-pad.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="${v===0?'#4d6d5c':'#1e3428'}" stroke-dasharray="${v===0?'':'3 4'}"/><text x="${W-pad.r+6}" y="${Y(v)+4}" fill="#9db4a7" font-size="12" text-anchor="start" direction="ltr">${esc(Math.round(v))}</text>`).join('');
  const step=sm?Math.ceil(n/3):Math.ceil(n/7);
  h+=dates.map((d,i)=>(i%step===0||i===n-1)?`<text x="${X(i+1)}" y="${Hh-8}" fill="#9db4a7" font-size="12" text-anchor="middle">${esc(fdate(d))}</text>`:'').join('');
  const sel=S.chartSel||[],path=v=>v.map((y,i)=>`${i?'L':'M'}${X(i).toFixed(1)},${Y(y).toFixed(1)}`).join('');
  series.filter(x=>!sel.includes(x.id)).forEach(x=>h+=`<path d="${path(x.v)}" fill="none" stroke="#3a5648" stroke-width="1.5"/>`);
  series.filter(x=>sel.includes(x.id)).forEach(x=>{const c=COLS[sel.indexOf(x.id)%COLS.length],last=x.v[x.v.length-1];h+=`<path d="${path(x.v)}" fill="none" stroke="${c}" stroke-width="3" stroke-linejoin="round"/><circle cx="${X(n)}" cy="${Y(last)}" r="4.5" fill="${c}"/>`});
  s.innerHTML=h;
  document.querySelectorAll('#lg [data-c]').forEach(b=>{const k=sel.indexOf(b.dataset.c);b.style.borderColor=k>=0?COLS[k%COLS.length]:'';b.style.color=k>=0?COLS[k%COLS.length]:''})}
const chartRO=new ResizeObserver(()=>drawChart());

/* ---------- players ---------- */
function renderPlayers(){
  const el=$('#players');if(!S.ready){el.innerHTML=`<div class="state">${S.failed||'טוען…'}</div>`;return}
  const st={};agg(S.games).forEach(p=>st[p.id]=p);
  const row=p=>{const s=st[p.id];return `<div class="prow"><div class="pn">${esc(p.name)}<small>${s?`${s.n} ערבים · `:'עוד לא שיחק · '}${s?signed(s.net):''}</small></div>${S.admin?`<button class="btn sm ghost" data-rn="${esc(p.id)}">שינוי שם</button><button class="btn sm ghost" data-ar="${esc(p.id)}">${p.archived?'החזרה':'לארכיון'}</button><button class="btn sm danger" data-dl="${esc(p.id)}" aria-label="מחיקת ${esc(p.name)}">מחיקה</button>`:''}</div>`};
  const act=activeP(),arc=allP().filter(p=>p.archived);
  el.innerHTML=`<div class="sec-h"><h2>שחקנים</h2><span class="note">${act.length} פעילים</span></div>
  ${S.admin?`<form class="addp" id="addf"><input class="inp" id="nn" placeholder="שם מלא של שחקן חדש" autocomplete="off"><button class="btn gold">הוספה</button></form>`:''}
  <div class="plist">${act.map(row).join('')||'<div class="state">אין שחקנים פעילים</div>'}</div>
  ${arc.length?`<details class="arch"><summary>ארכיון (${arc.length}) – לא מופיעים ברשימות הבחירה, ההיסטוריה שלהם נשמרת</summary><div class="plist">${arc.map(row).join('')}</div></details>`:''}`;
  if(!S.admin)return;
  el.querySelector('#addf').onsubmit=e=>{e.preventDefault();const v=el.querySelector('#nn').value.trim();if(!v)return;if(allP().some(p=>p.name===v)){toast('השחקן כבר קיים');return}const id=uid('p'),d={id,name:v,archived:false,created:Date.now()};S.players[id]=d;render();setDoc('players/'+id,d);toast(`${v} נוסף`)};
  const upd=(id,ch)=>{const d={...S.players[id],...ch};S.players[id]=d;render();setDoc('players/'+id,d)};
  el.querySelectorAll('[data-ar]').forEach(b=>b.onclick=()=>{const p=S.players[b.dataset.ar];upd(p.id,{archived:!p.archived});toast(p.archived?`${p.name} חזר לרשימה`:`${p.name} הועבר לארכיון`)});
  el.querySelectorAll('[data-rn]').forEach(b=>b.onclick=()=>{const p=S.players[b.dataset.rn];sheet(`<h3>שינוי שם</h3><div class="stack2"><input class="inp" id="v" value="${esc(p.name)}"><button class="btn gold" id="ok">שמירה</button></div>`,x=>x.querySelector('#ok').onclick=()=>{const v=x.querySelector('#v').value.trim();if(v){upd(p.id,{name:v});closeSheet()}})});
  el.querySelectorAll('[data-dl]').forEach(b=>b.onclick=()=>{const p=S.players[b.dataset.dl];if(S.live?.seats.some(s=>s?.p===p.id)){toast('השחקן יושב עכשיו בשולחן');return}const s=st[p.id];
    confirmSheet(`למחוק את ${p.name}?`,s?`ל${p.name} יש ${s.n} ערבים בהיסטוריה. הם יישארו, והשם שלו יוצג בהם כפי שנשמר. אם רק רוצים להסתיר אותו מהרשימות, עדיף להעביר לארכיון.`:'השחקן יימחק מהמערכת.','מחק שחקן',()=>{delete S.players[p.id];render();delDoc('players/'+p.id);toast('השחקן נמחק')})});
}

/* ---------- boot ---------- */
function render(){renderGame();renderHistory();renderStats();renderPlayers();if(S.tab==='stats')requestAnimationFrame(drawChart);
  if(S.sheetFn)S.sheetFn()}
function fail(m){if(S.ready)return;S.failed=m;render()}
function check(){if(!S.ready&&S.ld.p&&S.ld.g&&S.ld.l){S.ready=true;clearTimeout(boot.t)}if(S.ready)render()}
const REC=/type=recovery/.test(location.hash);
const SB_URL='https://rxefuopqpurxhwswmzng.supabase.co',SB_KEY='sb_publishable_1ybz053kKipuCmeFNB0_8Q_s7OC3oC0',ADMIN='edry.ariel@gmail.com';
async function load(){
  const [p,g,l]=await Promise.all([S.sb.from('players').select('*'),S.sb.from('games').select('*'),S.sb.from('live').select('*').eq('id',1)]);
  if(p.error||g.error||l.error)throw (p.error||g.error||l.error);
  const o={};p.data.forEach(x=>o[x.id]=x);S.players=o;
  S.games=g.data.map(x=>({...x,locName:x.loc_name,entries:x.entries||[]}));
  if(!pendLive)S.live=l.data[0]?.data||null;
  S.ld={p:1,g:1,l:1};check();
}
let rl;const reload=()=>{clearTimeout(rl);rl=setTimeout(()=>load().then(()=>setSync(pend?'saving':''),e=>{console.error(e);setSync('err')}),250)};
function setRole(sess){const em=(sess?.user?.email||'').toLowerCase();S.admin=em===ADMIN;S.email=em;
  const r=$('#role');r.textContent=S.admin?'מנהל':em?'מחובר (צפייה)':'צפייה · כניסה';r.classList.toggle('admin',S.admin);if(S.ready)render()}
function loginSheet(){
  if(S.email){sheet(`<h3>${S.admin?'מחובר כמנהל':'מחובר'}</h3><p class="note num">${esc(S.email)}</p>${S.admin?'':'<p class="note">רק המנהל יכול לערוך נתונים.</p>'}<div class="stack2">${S.admin?'<button class="btn gold" id="cp">שינוי סיסמה</button>':''}<button class="btn" id="out">התנתקות</button></div>`,b=>{b.querySelector('#out').onclick=async()=>{await S.sb.auth.signOut();closeSheet();toast('התנתקת')};const cp=b.querySelector('#cp');cp&&(cp.onclick=()=>newPassSheet())});return}
  sheet(`<h3>כניסת מנהל</h3><p class="note">הצפייה פתוחה לכולם. כניסה נדרשת רק כדי לערוך.</p><form class="stack2" id="lf"><label class="field">מייל<input type="email" id="em" autocomplete="username" dir="ltr" value="${esc(ADMIN)}"></label><label class="field">סיסמה<input type="password" id="pw" autocomplete="current-password" dir="ltr" minlength="6"></label><div class="bal" id="lm" style="display:none"></div><button class="btn gold">כניסה</button><button class="btn ghost" type="button" id="fg">שכחתי סיסמה</button><button class="btn ghost" type="button" id="su">פעם ראשונה? יצירת סיסמה</button></form>`,b=>{
    const msg=(t,bad)=>{const m=b.querySelector('#lm');m.style.display='';m.className='bal '+(bad?'bad':'good');m.textContent=t};
    const vals=()=>[b.querySelector('#em').value.trim().toLowerCase(),b.querySelector('#pw').value];
    b.querySelector('#lf').onsubmit=async e=>{e.preventDefault();const [em,pw]=vals();const {error}=await S.sb.auth.signInWithPassword({email:em,password:pw});
      if(error)msg(/confirm/i.test(error.message)?'המייל עוד לא אושר. פתח את מייל האישור שנשלח אליך ולחץ על הקישור.':'מייל או סיסמה שגויים.',1);else{closeSheet();toast('נכנסת בהצלחה')}};
    b.querySelector('#fg').onclick=async()=>{const [em]=vals();if(!em){msg('הזן את המייל שלך.',1);return}
      const {error}=await S.sb.auth.resetPasswordForEmail(em,{redirectTo:location.origin+location.pathname});
      msg(error?'השליחה נכשלה: '+error.message:'נשלח אליך מייל לאיפוס סיסמה. לחץ על הקישור שבו, והאפליקציה תיפתח עם חלון לבחירת סיסמה חדשה.',!!error)};
    b.querySelector('#su').onclick=async()=>{const [em,pw]=vals();if(pw.length<6){msg('בחר סיסמה של 6 תווים לפחות.',1);return}
      const {data,error}=await S.sb.auth.signUp({email:em,password:pw,options:{emailRedirectTo:location.origin+location.pathname}});
      if(error)msg(/registered/i.test(error.message)?'כבר קיים חשבון למייל הזה. נסה להיכנס.':'ההרשמה נכשלה: '+error.message,1);
      else if(data.session){closeSheet();toast('נכנסת בהצלחה')}else msg('נשלח אליך מייל אישור. לחץ על הקישור שבו, ואז חזור לכאן והיכנס.',0)}})
}
function newPassSheet(){
  sheet(`<h3>סיסמה חדשה</h3><p class="note">בחר סיסמה חדשה לכניסת המנהל.</p><form class="stack2" id="nf"><label class="field">סיסמה חדשה<input type="password" id="p1" autocomplete="new-password" dir="ltr" minlength="6"></label><label class="field">שוב, לאימות<input type="password" id="p2" autocomplete="new-password" dir="ltr" minlength="6"></label><div class="bal" id="nm" style="display:none"></div><button class="btn gold">שמירת הסיסמה</button></form>`,b=>{
    const msg=t=>{const m=b.querySelector('#nm');m.style.display='';m.className='bal bad';m.textContent=t};
    b.querySelector('#nf').onsubmit=async e=>{e.preventDefault();const a=b.querySelector('#p1').value,c=b.querySelector('#p2').value;
      if(a.length<6){msg('הסיסמה צריכה להיות לפחות 6 תווים.');return}if(a!==c){msg('הסיסמאות לא זהות.');return}
      const {error}=await S.sb.auth.updateUser({password:a});if(error){msg('השמירה נכשלה: '+error.message);return}closeSheet();toast('הסיסמה עודכנה, ואתה מחובר')}})
}
async function boot(){
  setTab();render();
  boot.t=setTimeout(()=>fail('לא הצלחנו לטעון את הנתונים. בדוק את החיבור לאינטרנט ונסה לפתוח מחדש.'),12000);
  if(!window.supabase?.createClient){fail('לא הצלחנו לטעון את האפליקציה. בדוק חיבור לאינטרנט ורענן.');return}
  const recovery=REC;
  S.sb=supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  $('#role').onclick=loginSheet;
  const {data:{session}}=await S.sb.auth.getSession();setRole(session);
  S.sb.auth.onAuthStateChange((ev,sess)=>{setRole(sess);if(ev==='PASSWORD_RECOVERY')newPassSheet()});
  if(recovery&&session){newPassSheet();try{history.replaceState(null,'','#game')}catch{}}
  try{await load()}catch(e){console.error(e);fail('החיבור לשרת נכשל. נסה לרענן.');return}
  if(recovery&&!$('#sheet').classList.contains('on')){const {data:{session:s2}}=await S.sb.auth.getSession();if(s2)newPassSheet()}
  S.sb.channel('poker').on('postgres_changes',{event:'*',schema:'public'},reload).subscribe();
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)reload()});
}
document.querySelectorAll('.nav a').forEach(a=>a.addEventListener('click',e=>{e.preventDefault();closeSheet();go(a.dataset.t)}));
boot();
}

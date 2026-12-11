// Net-Net research page logic. Reads window.NETNET_DATA (research-data.js, built by build.mjs). No holdings or account data.
{
const DATA=window.NETNET_DATA;
const EMBED=new URLSearchParams(location.search).get('embed')==='1';
if(EMBED){document.documentElement.classList.add('embed');document.documentElement.dataset.theme='dark';
 if(parent!==window&&'ResizeObserver' in window){let last=0;new ResizeObserver(()=>{const h=Math.ceil(document.documentElement.scrollHeight);if(h!==last){last=h;parent.postMessage({type:'netnet-height',h},'*')}}).observe(document.body)}}
const D=DATA.rows,COV=DATA.cov;
const L={confirmed:'עוברות את ארבעת החוקים על המספרים המדווחים',interesting:'מעניינות',near:'כמעט עוברות',classic:'גרהם קלאסי עם FCF או רווח חיובי'};
const LS={all:'הכול',confirmed:'עוברות 4 חוקים',interesting:'מעניינות',near:'כמעט',classic:'גרהם'};
const RGN={us:'ארה״ב',ca:'קנדה',eu:'אירופה',il:'ישראל'};
const ST={C:'אושר',F:'נכשל',U:'לא הוכרע'};
const CUR={USD:'$',CAD:'C$',EUR:'€',SEK:'SEK ',NOK:'NOK ',DKK:'DKK ',ISK:'ISK ',ILA:'אג׳ ',ILS:'₪',GBp:'פני '};
const S={list:'all',region:'all',q:'',sort:null,dir:1,sel:null};
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const N=(v,d=1)=>v==null?'<span class="dim">—</span>':`<span class="num${v<0?' neg':''}">${(+v).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d})}</span>`;
const P=v=>v==null?'<span class="dim">—</span>':`<span class="num${v<0?' neg':''}">${Math.round(v*100)}%</span>`;
const yld=d=>d.fcfN==null||!d.cap?null:d.fcfN/d.cap, cn=d=>d.ncav==null||d.ncav<=0||!d.cap?null:d.cap/d.ncav;
const pips=s=>`<span class="pips">${[...s].map((c,i)=>`<span class="pip ${c}" title="כלל ${i+1}: ${ST[c]}">${i+1}</span>`).join('')}</span>`;
const lb=x=>`<span class="badge ${x}">${ST[x]}</span>`;
const fmtD=s=>s?s.split('-').reverse().map(x=>+x).join('.'):'';
const chkB=d=>(d.rg==='il'&&d.list==='confirmed'?' <span class="chip syn" title="עברה במסך על נתוני Yahoo, עוד לא אושרה מול הדוח">התאמה ראשונית, לא אושרה</span>':'')+(d.chk==='ok'?' <span class="chip pri" title="מחיר ומספר מניות נבדקו ידנית">נבדק ידנית</span>':d.chk==='fail'?' <span class="chip bad" title="לא עמדה בבדיקה ידנית">לא עמדה בבדיקה</span>':'');
const srcB=d=>(d.sc==='SEC'?'<span class="chip pri" title="דוחות SEC">SEC</span>':'<span class="chip sec" title="מקור משני">Yahoo</span>')+chkB(d);
$('meta').innerHTML=`<span class="chip">סגירה <span class="num">${fmtD(DATA.priceDate)}</span></span><span class="chip">שער ECB <span class="num">${fmtD(DATA.fxDate)}</span></span>`+
 Object.entries(COV).map(([k,c])=>{const s=c.v.some(v=>v.scr),f=x=>`<span class="num">${(x||0).toLocaleString('en-US')}</span>`;
 return `<span class="chip${!s||k==='il'?' syn':''}">${RGN[k]}: ${!s?'לא נסרקה':k==='il'?`כיסוי חלקי, ${f(c.n)} מתוך ${f(c.iss)} ברשימה חיצונית`:`${f(c.n)} הוערכו מתוך ${f(c.iss)}`}</span>`}).join('');
$('cov').innerHTML=Object.entries(COV).map(([k,c])=>{const a=c.v.filter(v=>v.scr).length,b=c.v.length;
 return `<div class="cv"><b>${RGN[k]}</b><div class="bar"><i style="width:${b?100*a/b:0}%"></i></div><small><span class="num">${a}/${b}</span> בורסות נסרקו · <span class="num">${(c.iss||0).toLocaleString('en-US')}</span> מנפיקים ברשימה · <span class="num">${c.n.toLocaleString('en-US')}</span> הוערכו (מתחת לתקרה)</small><small><span class="num">${c.u}</span> לא הוכרעו (נתון ישן או חסר) · <span class="num">${c.m}</span> בלי נתונים כלל, לא כוסו</small><small>${k==='us'?'מקור: דוחות SEC':a?'מקור: Yahoo, משני':'לא נסרקה'}</small>${c.src?`<small>${esc(c.src)}</small>`:''}</div>`}).join('');
$('venues').innerHTML=`<table class="vtbl"><thead><tr><th>בורסה</th><th>אזור</th><th>נסרקה</th><th class="r">מנפיקים</th></tr></thead><tbody>${Object.entries(COV).flatMap(([k,c])=>c.v.map(v=>`<tr><td>${esc(v.venue)}${v.why?`<span class="sub">${esc(v.why)}</span>`:''}</td><td>${RGN[k]}</td><td>${v.scr?'כן':'<span class="neg">לא</span>'}</td><td class="r">${v.ord==null?'':N(v.ord,0)}</td></tr>`)).join('')}</tbody></table>
<p class="note">לא נסרקו כלל, כי לא נמצאה רשימת ניירות חינמית שאפשר לקרוא: לונדון (כולל AIM), Xetra ופרנקפורט, שוויץ, ספרד, וינה, ורשה ואתונה.</p>`;
const seg=(el,key,opts)=>{el.innerHTML=opts.map(([v,t])=>`<button type="button" data-v="${v}" aria-pressed="${S[key]===v}">${t}</button>`).join('');
 el.onclick=e=>{const b=e.target.closest('button');if(!b)return;S[key]=b.dataset.v;seg(el,key,opts);render()}};
seg($('fList'),'list',Object.entries(LS).map(([k,v])=>[k,`${v} <span class="num dim">${k==='all'?D.length:D.filter(d=>d.list===k).length}</span>`]));
seg($('fRegion'),'region',[['all','כל האזורים'],...Object.entries(RGN)]);
$('q').oninput=e=>{S.q=e.target.value.trim().toLowerCase();render()};
const COLS=[['t','חברה'],['cap','שווי','r'],['yld','FCF מנורמל / שווי','r'],['peN','P/E מנורמל','r'],['cn','שווי / NCAV','r hide-s'],['liq','מחזור יומי','r hide-s'],['rules','חוקים 1–4']];
const val=(d,k)=>k==='yld'?yld(d):k==='cn'?cn(d):d[k];
function filtered(){let r=D.filter(d=>(S.list==='all'||d.list===S.list)&&(S.region==='all'||d.rg===S.region)&&(!S.q||(d.t+' '+d.n).toLowerCase().includes(S.q)));
 if(S.sort){r=[...r].sort((a,b)=>{const x=val(a,S.sort),y=val(b,S.sort);if(x==null)return 1;if(y==null)return -1;return(x>y?1:x<y?-1:0)*S.dir})}return r}
function render(){
 $('hd').innerHTML=COLS.map(([k,t,c=''])=>`<th class="${c}" data-k="${k}" ${S.sort===k?`aria-sort="${S.dir>0?'ascending':'descending'}"`:''}>${t}${S.sort===k?(S.dir>0?' ↑':' ↓'):''}</th>`).join('');
 const rows=filtered(),keys=Object.keys(L).filter(k=>S.list==='all'||k===S.list);
 const tr=d=>`<tr class="row${S.sel===d.ex+'|'+d.t?' sel':''}" tabindex="0" data-k="${esc(d.ex+'|'+d.t)}"><td><span class="tk">${esc(d.t)}</span> ${srcB(d)}<span class="sub">${esc(d.n)} · ${esc(d.ex)}</span>${d.flags[0]?`<span class="flag">${esc(d.flags[0])}</span>`:''}</td>
  <td class="r">${N(d.cap)}</td><td class="r">${P(yld(d))}</td><td class="r">${N(d.peN,1)}</td><td class="r hide-s">${N(cn(d),2)}</td><td class="r hide-s">${d.liq==null?'<span class="dim">—</span>':`<span class="num">$${Math.round(d.liq/1000)}k</span>`}</td><td>${pips(d.rules)}</td></tr>`;
 const card=d=>`<div class="card" tabindex="0" data-k="${esc(d.ex+'|'+d.t)}"><div class="l1"><span><span class="tk">${esc(d.t)}</span> ${srcB(d)}</span>${pips(d.rules)}</div><div class="sub">${esc(d.n)} · ${esc(d.ex)}</div>
  <div class="l2"><span><small>שווי</small>${N(d.cap)}</span><span><small>FCF / שווי</small>${P(yld(d))}</span><span><small>P/E מנורמל</small>${N(d.peN,1)}</span></div>${d.flags[0]?`<div class="flag">${esc(d.flags[0])}</div>`:''}</div>`;
 $('tb').innerHTML=keys.map(k=>{const g=rows.filter(d=>d.list===k);const nz=k==='confirmed'?` · <span class="dim">עוברות גם על מספרים מנורמלים: <span class="num">${g.filter(d=>d.rulesN==='CCCC').length}</span></span>`:'';return `<tr class="grp"><td colspan="7"><b>${L[k]}</b> · <span class="num">${g.length}</span>${nz}</td></tr>`+(g.length?g.map(tr).join(''):`<tr><td colspan="7" class="empty">אין חברות ברשימה הזו</td></tr>`)}).join('');
 $('cards').innerHTML=keys.map(k=>{const g=rows.filter(d=>d.list===k);const nz=k==='confirmed'?`<div class="dim small">עוברות גם על מספרים מנורמלים: <span class="num">${g.filter(d=>d.rulesN==='CCCC').length}</span></div>`:'';return `<div class="ghead"><b>${L[k]}</b> · <span class="num">${g.length}</span>${nz}</div>`+(g.length?g.map(card).join(''):'<div class="empty">אין חברות ברשימה הזו</div>')}).join('');
}
$('hd').onclick=e=>{const th=e.target.closest('th');if(!th)return;const k=th.dataset.k;S.dir=S.sort===k?-S.dir:1;S.sort=k;render()};
const rule=(i,c,title,calc)=>`<div class="rule"><span class="pip ${c}">${i}</span><div><b>${title}</b> · ${ST[c]}${calc?`<div class="calc">${calc}</div>`:''}</div></div>`;
function open(key){S.sel=key;const d=D.find(x=>x.ex+'|'+x.t===key);if(!d)return;render();const dr=$('dr');dr.hidden=false;$('wrap').classList.add('open');
 const pxs=d.px==null?'—':`${CUR[d.cur]??d.cur+' '}${d.px}`;
 const capCalc=d.sh&&d.px!=null&&d.fx!=null?`${(+d.sh).toLocaleString('en-US')} מניות (${fmtD(d.sha)}) × ${esc(pxs)} × ${d.fx} $ ליחידת מחיר = <span class="num">${N(d.cap)}</span> מ׳$${d.cur==='ILA'?'<br>המחיר באגורות: 100 אגורות = שקל אחד, והשער הוא דולר לאגורה.':''}`:'חסר נתון';
 dr.innerHTML=`<div class="dh"><div><h2>${esc(d.t)} ${srcB(d)}</h2><div class="dim">${esc(d.n)} · ${esc(d.ex)} · ${RGN[d.rg]}</div></div><button class="x" id="cls" aria-label="סגירה">×</button></div>
 <div class="verdict"><div class="vd"><small>המסך שלנו, מדווח</small>${pips(d.rules)}</div><div class="vd"><small>אותו מסך, מנורמל</small>${pips(d.rulesN)}</div><div class="vd"><small>גרהם קלאסי</small>${lb(d.classic)}<small>${esc(d.cw)}</small></div><div class="vd"><small>דילול בשנה</small>${d.dil==null?'<span class="dim">—</span>':`<span class="num">${d.dil}%</span>`}</div></div>
 <h3>החשבון</h3>
 ${rule(1,d.rules[0],'מניה רגילה','')}${rule(2,d.rules[1],'שווי שוק מתחת ל-200 מ׳$',capCalc)}
 ${rule(3,d.rules[2],'FCF גדול משווי השוק',`מדווח ${N(d.fcf)} · מנורמל ${N(d.fcfN)} · שחרור הון חוזר ${N(d.wc)}`)}${rule(4,d.rules[3],'מכפיל רווח בין 0 ל-10',`מדווח ${N(d.pe,2)} · מנורמל ${N(d.peN,2)} · רווח ${N(d.e)} / מנורמל ${N(d.eN)}`)}
 <h3>מאזן</h3><div class="kv"><span>מזומן והשקעות קצרות</span><span></span>${N(d.cash)}<span>חוב</span><span></span>${N(d.debt)}<span>סך התחייבויות</span><span></span>${N(d.liab)}<span>NCAV</span><span></span>${N(d.ncav)}<span>NNWC</span><span></span>${N(d.nnwc)}</div>
 <div class="note">תקופה: ${esc(d.per)} · מאזן ${fmtD(d.bsd)} · מחיר ${fmtD(d.pd)} · שער ${fmtD(d.fxd)}</div>
 ${d.flags.length?`<h3>דגלים</h3><ul class="t">${d.flags.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}
 ${d.note?`<h3>שורה תחתונה</h3><p>${esc(d.note)}</p>`:''}
 ${d.he?`<h3>בדיקה חיצונית</h3><p>${esc(d.he)}${d.hs?` <a href="${esc(d.hs)}" target="_blank" rel="noopener">מקור</a>`:''}</p>`:''}
 <h3>מקור הנתונים</h3><ul class="t">${d.src.map(u=>`<li><a href="${esc(u)}" target="_blank" rel="noopener">${d.sc==='SEC'?'דוח SEC':'Yahoo Finance'}</a></li>`).join('')}</ul>
 <h3>לא אומת</h3><ul class="t">${d.sc==='SEC'?'':'<li>המספרים מ-Yahoo ולא מהדוח עצמו</li>'}${d.open.map(x=>`<li>${esc(x)}</li>`).join('')}<li>זמינות בפסגות</li></ul>`;
 $('cls').onclick=close;
 if(EMBED){if(innerWidth<760){dr.style.marginTop='';dr.scrollIntoView({block:'start'})}else{const row=document.querySelector('#tb tr.sel'),w=$('wrap');
  dr.style.marginTop=row?Math.max(0,Math.min(row.getBoundingClientRect().top-w.getBoundingClientRect().top,w.offsetHeight-dr.offsetHeight))+'px':''}}}
function close(){S.sel=null;$('dr').hidden=true;$('wrap').classList.remove('open');render()}
for(const id of ['tb','cards']){$(id).onclick=e=>{const r=e.target.closest('[data-k]');if(r)open(r.dataset.k)};
 $(id).onkeydown=e=>{const r=e.target.closest('[data-k]');if(r&&(e.key==='Enter'||e.key===' ')){e.preventDefault();open(r.dataset.k)}}}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&S.sel)close()});
render();
const h=location.hash.slice(1);if(h)open(decodeURIComponent(h));
}

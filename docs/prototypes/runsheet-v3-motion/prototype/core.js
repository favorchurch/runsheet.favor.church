// Core: state, helpers, shell. Prototype only; no production logic.
const qs = new URLSearchParams(location.search);const clone = o => JSON.parse(JSON.stringify(o));
const S = {
  role: qs.get('role') || 'both', railMin: qs.get('rail')==='min', pastHide: qs.get('past')==='hide', net: qs.get('net') || 'online', pstate: qs.get('state') || 'ok', clock: qs.get('clock') || 'during',
  liveEdit:null, sort:null, tip:null, motion:qs.get('motion')||'system', slow:qs.get('slow')==='1', held:[], kb:qs.get('kb')||'auto', lens:'all', open:new Set(), disc:{}, mode:'timeline', edit:null, side:null, sheet:null, pop:null, toast:null,
  plans:{}, queue:[], sync:'synced', lastSync:'9:46 AM', changes:clone(CHANGES), flash:null, remoteField:null,
  asg:clone(ASSIGNMENTS), resp:{}, gate:qs.get('gate')||'out', calFilter:'all', calDay:null, calMonth:'2026-12',
  scen:{saveFail:qs.get('savefail')==='1', respFail:qs.get('respfail')==='1', reconnect:qs.get('reconnect')||'conflicts'},
  kind:'All', campus:null, archived:false, q:'', created:false, deleted:{}, cf:{}, cfState:'open', formErr:false, presence:true,
};
const NOW = {before:7*60+15, during:9*60+47, after:11*60+20};
const me = () => PERSONAS[S.role];
/* ----- revision 6: one workspace per service ----- */
function cid(){ return S.route.name==='live' ? liveService() : S.route.id; }
// lifecycle by campus-local time: template | upcoming | running | past
function phase(id){ const s=svc(id); if(!s||!s.date) return 'template'; if(s.date<TODAY) return 'past'; if(s.date>TODAY) return 'upcoming'; const now=NOW[S.clock], st=s.start||480; return now<st?'upcoming':now<planEnd(id)?'running':'past'; }
function readFirst(id){ return me().canEdit && phase(id)==='running' && S.liveEdit!==id; }
function canEditNow(id){ return me().canEdit && !readFirst(id); }
function touchLike(){ return innerWidth<900 || matchMedia('(pointer:coarse)').matches; }
const person = id => PEOPLE[id] || {name:id, initials:(id||'?').slice(0,2).toUpperCase()};
const esc = s => String(s==null?'':s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const strip = h => String(h||'').replace(/<li>/g,' ').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
function ft(min){ let h=Math.floor(min/60)%24, m=Math.round(min%60); const ap=h>=12?'PM':'AM'; h=h%12||12; return h+':'+String(m).padStart(2,'0')+' '+ap; }
const WD=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'], MO=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'], MOL=['January','February','March','April','May','June','July','August','September','October','November','December'];
function dparts(iso){ const d=new Date(iso+'T00:00:00'); return {w:WD[d.getDay()], d:d.getDate(), mo:MO[d.getMonth()], mol:MOL[d.getMonth()], y:d.getFullYear(), today:iso===TODAY}; }
function dtile(iso){ const p=dparts(iso); return `<div class="dt ${p.today?'today':''}"><div class="w">${p.today?'Today':p.w}</div><div class="d">${p.d}</div><div class="mo">${p.mo}</div></div>`; }
function dlong(iso){ const p=dparts(iso); return `${p.w} ${p.d} ${p.mo}`; }
function svc(id){ return SERVICES.find(s=>s.id===id) || TEMPLATES.find(t=>t.id===id); }
function plan(id){ if(!S.plans[id]){ let p=sundayPlan(); const s=svc(id); if(s&&s.fresh) p=p.map(a=>Object.assign(a,{people:[],songs:[],detail:'',band:'',screens:'',broadcast:'',lighting:'',audio:''})); S.plans[id]=p; } return S.plans[id]; }
function starts(id){ const s=svc(id); let t=(s&&s.start)||8*60; return plan(id).map(a=>{ const r=t; t+=a.dur; return r; }); }
function planEnd(id){ const s=svc(id); return ((s&&s.start)||480)+plan(id).reduce((n,a)=>n+a.dur,0); }
const names = ids => ids.map(i=>person(i).name).join(', ');
function tag(status){
  if(status==='confirmed') return `<span class="tag ok">${icon('check-circle')}Confirmed</span>`;
  if(status==='pending') return `<span class="tag warn">${icon('question-mark-circle')}Needs response</span>`;
  if(status==='declined') return `<span class="tag quiet">${icon('xcircle')}Declined</span>`;
  if(status==='sending') return `<span class="tag quiet">${icon('arrow-path','spin')}Sending<span class="rk"> to Rock</span></span>`;
  if(status==='failed') return `<span class="tag bad">${icon('exclamation-triangle')}Response not sent</span>`;
  return '';
}
const canSee = s => !s.restricted || (S.role==='both' && s.restricted==='Grow');
function visibleServices(){ const p=me(); const campus=S.campus||p.campus; return SERVICES.filter(s=>s.campus===campus && p.campuses.includes(s.campus) && canSee(s) && !S.deleted[s.id] && (!s.fresh || S.created || p.canEdit)); }
function myAsg(){ return S.asg[S.role]||[]; }
function pendingCount(){ if(S.pstate==='empty') return 0; return myAsg().filter(a=>a.status==='pending').length; }

/* ----- shell ----- */
const NAV=[['home','Home','home'],['calendar','Roster','calendar-days','roster'],['services','Services','queue-list'],['live','Runsheet','document-text','runsheet']];
function navLinks(){ const cur = S.route.name==='service' ? (phase(S.route.id)==='template' ? 'services' : 'live') : S.route.name; const pc=pendingCount();
  return NAV.map(([id,label,ic,path])=>`<a class="tab" title="${label}" href="#/${path||id}" ${cur===id?'aria-current="page"':''}>${icon(ic)}<span class="lbl">${label}</span>${id==='calendar'&&pc?`<span class="count" aria-label="${pc} need a response">${pc}</span>`:''}</a>`).join(''); }
function shell(){ const p=me(), who=person(p.person); if(S.route.name==='signin') return SignIn();
  return `<button class="skip" data-act="skip">Skip to content</button><div class="shell ${S.railMin?'rail-min':''}">
  <aside class="rail"><div class="brand-row"><div class="brand">${typeof brandMark==='function'?brandMark('brand-mark',true):''}<span class="lbl">Runsheet</span></div><button class="rail-tog" data-act="rail" data-fid="railtog" aria-expanded="${!S.railMin}" aria-label="${S.railMin?'Expand sidebar':'Collapse sidebar'}" title="${S.railMin?'Expand sidebar':'Collapse sidebar'}">${icon('sidebar')}</button></div><nav aria-label="Main">${navLinks()}</nav>
    <button class="me" data-act="pop" data-arg="acct" aria-haspopup="menu"><span class="avatar">${who.initials}</span><span class="lbl"><span class="n">${esc(who.name)}</span><br><span class="c">${p.campus}</span></span></button></aside>
  <main class="main" id="main">${pageWithStrip()}</main>
  <nav class="tabbar" aria-label="Main">${navLinks()}</nav>
  ${overlays()}</div>`; }
// On a phone the offline notice sits under the top bar, so the bar itself never moves. At 900 and up it stays above the page heading.
function pageWithStrip(){ const v=routeView(); if(!(S.net==='offline'&&S.route.name!=='service'&&S.route.name!=='live')) return v; const s=offlineStrip(); const i=v.indexOf('</header>'); const under=s.replace('class="strip"','class="strip s-under"'), over=s.replace('class="strip"','class="strip s-over"'); return i<0 ? s+v : over+v.slice(0,i+9)+under+v.slice(i+9); }
function offlineStrip(extra){ return `<div class="strip" role="status">${icon('signal-slash','ic-s')}<span>Offline. Showing what was last confirmed at ${S.lastSync}.${extra?' '+extra:''}</span></div>`; }
function pageTop(title, sub, right){ const who=person(me().person);
  return `<header class="top"><div class="top-row"><div class="top-l">${typeof brandMark==='function'?brandMark('top-mark',true):''}<h1>${title}</h1></div><div class="top-r">${right||''}<button class="avatar" data-act="pop" data-arg="acct" aria-label="Account: ${esc(who.name)}" aria-haspopup="menu">${who.initials}</button></div></div>${sub?`<p class="sub">${sub}</p>`:''}</header>`; }
// The first match that is on screen. The reading notice exists twice, one copy per width.
function qVis(sel){ const all=[...document.querySelectorAll(sel)]; return all.find(e=>e.getClientRects().length)||all[0]||null; }
function routeView(){ const r=S.route.name; return r==='home'?Home():r==='calendar'?Calendar():r==='services'?Services():r==='service'?ServicePage(S.route.id):r==='live'?RunsheetTab():Home(); }
function skRows(n){ return `<ul class="rows" aria-busy="true" aria-label="Loading">${Array.from({length:n},(_,i)=>`<li><div class="row"><div class="sk" style="width:48px;height:52px"></div><div><div class="sk" style="height:16px;width:${60-i*7}%"></div><div class="sk" style="height:12px;width:${40+i*5}%;margin-top:8px"></div></div><span></span></div></li>`).join('')}</ul>`; }
function errPanel(what){ return `<div class="note bad" role="alert">${icon('exclamation-triangle')}<div><div class="b">${what} could not be loaded.</div><div>Rock did not respond. Nothing was changed.</div><button class="btn" style="margin-top:12px" data-act="pstate" data-arg="ok">${icon('arrow-path')}Try again</button></div></div>`; }

/* ----- render with focus + reading-position preservation ----- */
function anchor(){ const els=[...document.querySelectorAll('.act[data-id]')]; const top=(document.querySelector('.svc-top')||{offsetHeight:0}).offsetHeight; for(const el of els){ const r=el.getBoundingClientRect(); if(r.bottom>top+4) return {id:el.dataset.id, y:r.top}; } return null; }
function render(opts){ opts=opts||{}; const a = opts.keep ? anchor() : null; const y=window.scrollY; const f=document.activeElement&&document.activeElement.dataset?document.activeElement.dataset.fid:null;
  const snap = M.before(opts); const inner = document.querySelector('.sheet-b'); const iy = inner?inner.scrollTop:0; const gw=document.querySelector('.grid-wrap'); const gx=gw?[gw.scrollLeft,gw.scrollTop]:null;
  document.getElementById('app').innerHTML = shell();
  if(a){ const el=document.querySelector('.act[data-id="'+a.id+'"]'); if(el) window.scrollBy(0, el.getBoundingClientRect().top - a.y); } else if(!opts.top) window.scrollTo(0,y); else window.scrollTo(0,0);
  const inner2=document.querySelector('.sheet-b'); if(inner2&&!opts.sheetTop) inner2.scrollTop=iy; const gw2=document.querySelector('.grid-wrap'); if(gw2&&gx){ gw2.scrollLeft=gx[0]; gw2.scrollTop=gx[1]; }
  if(opts.focus){ const el=qVis(opts.focus); if(el) el.focus({preventScroll:true}); } else if(f){ const el=qVis('[data-fid="'+f+'"]'); if(el) el.focus({preventScroll:true}); }
  placePop(); autosize(); gridInit(); S.flash=null; if(opts.then) opts.then(); M.after(snap, opts); }
function autosize(){ document.querySelectorAll('.grid textarea').forEach(t=>{ t.style.height='auto'; t.style.height=t.scrollHeight+'px'; }); }
function patch(sel, html){ const el=document.querySelector(sel); if(el) el.outerHTML=html; }
function placePop(){ const el=document.querySelector('.pop[data-anchor]'); if(!el||!S.pop||!S.pop.rect) return; const r=S.pop.rect, w=el.offsetWidth, h=el.offsetHeight; let left=Math.min(Math.max(8, r.right-w), innerWidth-w-8); if(S.pop.align==='left') left=Math.min(Math.max(8,r.left), innerWidth-w-8); let top=r.bottom+6; if(top+h>innerHeight-8) top=Math.max(8, r.top-h-6); el.style.left=left+'px'; el.style.top=top+'px'; }
function toast(msg, action){ S.toast={msg, action}; clearTimeout(toast.t); toast.t=setTimeout(()=>{ S.toast=null; const t=document.querySelector('#app .toast'); if(t) M.toastOut(t); }, 5000); }

// First-use tip row for gestures (motion revision). Text equivalent of the animated hint; shown once per person and context.
function tipRow(kind){ if(S.tip!==kind) return ''; return `<div class="tip" role="note" data-k="tip">${icon('arrows-right-left')}<span>${kind==='asg'?'Swipe right to accept. Swipe left to decline.':'Swipe a row for Edit, Duplicate and Delete. Hold a row to reorder.'}</span><button class="btn-q" data-act="tipOk">Got it</button></div>`; }

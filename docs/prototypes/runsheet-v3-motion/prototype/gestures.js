// Gestures for Runsheet V3 (motion and gestures revision): row swipes, long-press reordering, sheet drag, first-use hints.
// Prototype only. Every gesture has a visible control that does the same thing.
const G = {p:null, open:null, lp:null, noClick:0};
const touchSim = () => innerWidth<900;          // prototype convenience: under 900 wide a mouse drag behaves like a finger
const HINT_KEY='rs-motion-hints';
function hintsLoad(){ if(qs.get('hint')==='off') return {asg:true, act:true}; if(qs.get('hint')==='force') return {}; try{ return JSON.parse(localStorage.getItem(HINT_KEY)||'{}'); }catch(e){ return {}; } }
function hintsSave(){ try{ localStorage.setItem(HINT_KEY, JSON.stringify(S.hints)); }catch(e){} }
S.hints=hintsLoad();
function say(msg){ S.say=msg; const el=document.getElementById('ws-live'); if(el) el.textContent=msg; }

/* ---------- swipe rows ---------- */
function swParts(li){ return {c:li.querySelector(':scope > .sw-c'), l:li.querySelector(':scope > .sw-l'), r:li.querySelector(':scope > .sw-r')}; }
function swDims(li){ const asg=li.dataset.sw==='asg', w=li.offsetWidth; return asg ? {wl:104, wr:104, T:Math.max(150, w*.5), W:w, asg, off:li.dataset.off==='1'} : {wl:88, wr:160, W:w, asg:false}; }
function swSet(li, x){ const {c,l,r}=swParts(li); if(!c) return; li._x=x; c.style.translate=x?x+'px 0':''; li.style.setProperty('--sw', Math.abs(x)+'px'); if(x>0) li.dataset.swDir='r'; else if(x<0) li.dataset.swDir='l'; else delete li.dataset.swDir; }
function swShape(li, raw){ const d=swDims(li); if(d.asg){ if(d.off) return Math.max(-28, Math.min(28, raw*.18)); return Math.max(-d.W, Math.min(d.W, raw)); }
  if(raw>d.wl) return d.wl+(raw-d.wl)*.22; if(raw<-d.wr) return -d.wr+(raw+d.wr)*.22; return raw; }
function swArm(li, x){ const d=swDims(li); if(!d.asg||d.off) return; const arm = x>=d.T ? 'r' : x<=-d.T ? 'l' : ''; if((li.dataset.arm||'')===arm) return; if(arm) li.dataset.arm=arm; else delete li.dataset.arm; M.haptic(arm?12:4);
  const lab=li.querySelector(arm==='l'||(!arm&&x<0)?'.sw-r .sw-lab':'.sw-l .sw-lab'); if(lab) lab.textContent = arm==='r'?'Release to accept':arm==='l'?'Release to decline':lab.dataset.rest;
  if(arm){ const ic=li.querySelector((arm==='r'?'.sw-l':'.sw-r')+' .ic'); M.anim(ic,[{scale:.7},{scale:1}],'spatialFast'); } }
function swOpen(li, dir, v){ const d=swDims(li); const to=dir==='r'?d.wl:-d.wr; M.swipeOpen=true; G.open=li; G.openY=scrollY; li.dataset.swOpen=dir; const {l,r}=swParts(li); if(l) l.inert=dir!=='r'; if(r) r.inert=dir!=='l';
  G.spring&&G.spring.stop(); G.spring=M.springTo({from:li._x||0, to, v0:v||0, name:'spatialFast', set:x=>swSet(li,x)}); }
function swClose(li, v, then){ li=li||G.open; if(!li){ then&&then(); return; } const {l,r}=swParts(li); if(l) l.inert=true; if(r) r.inert=true; delete li.dataset.swOpen; delete li.dataset.arm; if(G.open===li) G.open=null; M.swipeOpen=false;
  const sgn=Math.sign(li._x||0);   // a closing row stops at rest: it never overshoots and shows the action on the other side
  G.spring&&G.spring.stop(); G.spring=M.springTo({from:li._x||0, to:0, v0:v||0, name:'spatialFast', set:x=>{ if(li.isConnected) swSet(li, sgn>0?Math.max(0,x):sgn<0?Math.min(0,x):0); }, done:()=>{ then&&then(); M.release(); }}); }
function velocity(s){ if(s.length<2) return [0,0]; const a=s[0], b=s[s.length-1], dt=Math.max(1,b.t-a.t); return [(b.x-a.x)/dt*1000, (b.y-a.y)/dt*1000]; }
function track(p, e){ p.s.push({x:e.clientX, y:e.clientY, t:e.timeStamp}); while(p.s.length>2 && e.timeStamp-p.s[0].t>90) p.s.shift(); }
function swEnd(p, cancel){ const li=p.li, d=swDims(li), x=li._x||0; const [vx]=velocity(p.s); M.swiping=false; const id=li.dataset.id;
  if(cancel){ return li.dataset.swOpen ? swOpen(li, li.dataset.swOpen) : swClose(li); }
  if(d.asg){ if(d.off){ return swClose(li, vx); }
    if(x>=d.T || (vx>900 && x>80)){ M.haptic([8,40,14]); S.resp[id]='sending';   // the row springs back over the green track, then shows Sending. No colour wash.
      return swClose(li, Math.min(vx,0), ()=>{ M.intent={type:'accept', id, flip:true}; A.respond(id+':confirmed'); }); }
    if(x<=-d.T || (vx<-900 && x<-80)){ M.haptic(8); swClose(li, vx); return A.declineAsk(id); } }
  const openR = x>0 && (x>d.wl*.45 ? vx>-250 : vx>350), openL = x<0 && (-x>d.wr*.45 ? vx<250 : vx<-350);
  if(openR && swParts(li).l) return swOpen(li,'r',vx); if(openL && swParts(li).r) return swOpen(li,'l',vx); swClose(li, vx); }

/* ---------- long press and reordering ---------- */
function lpClear(){ clearTimeout(G.lp); clearTimeout(G.lp0); G.lp=null; document.querySelectorAll('.pressing').forEach(el=>el.classList.remove('pressing')); }
function lpStart(li, e){ lpClear(); G.lp0=setTimeout(()=>{ const c=li.querySelector(':scope > .sw-c'); if(c) c.classList.add('pressing'); },140); G.lp=setTimeout(()=>{ lpClear(); lpFire(li, e); }, 450); }
function lpFire(li, e){ if(!li.isConnected||!G.p) return; M.haptic(10); G.noClick=performance.now(); const last=G.p.s[G.p.s.length-1]||e;
  const tl=li.closest('.tl'); if(!tl.classList.contains('sorting')) sortEnterLive(li); dragBegin(li, last.x!==undefined?last.x:e.clientX, last.y!==undefined?last.y:e.clientY, G.p.id); }
function sortState(aid){ return {id:cid(), stack:[], sel:aid||null, was:null}; }
function sortEnterLive(li){ const id=cid(); swClose(); S.sort=sortState(li.dataset.id); S.pop=null; const tl=li.closest('.tl'); const kids=[...tl.children].map(el=>[el, el.getBoundingClientRect()]); const y0=li.getBoundingClientRect().top;
  tl.classList.add('sorting'); const reg=document.getElementById('tl-region'); if(reg) reg.classList.add('is-sorting'); tl.querySelectorAll('.act').forEach(a=>{ a.classList.remove('sw'); a.dataset.open='false'; }); li.classList.add('sel');
  const wb=document.querySelector('.ws-bar'); if(wb) wb.outerHTML=wsBar(id); window.scrollBy(0, li.getBoundingClientRect().top-y0);
  kids.forEach(([el,r])=>{ const dy=r.top-el.getBoundingClientRect().top; if(Math.abs(dy)>.5 && el!==li) M.anim(el,[{translate:'0 '+dy+'px'},{translate:'0 0'}],'spatialFast'); });
  say('Reordering. Drag to move. Release on the header to cancel.'); }
function startsFor(order){ const id=cid(), s=svc(id), p=plan(id); let t=(s&&s.start)||480; const m={}; order.forEach(aid=>{ const a=p.find(x=>x.id===aid); m[aid]=t; t+=a?a.dur:0; }); return m; }
function domOrder(tl, all){ const vis=(all||[...tl.children]).filter(el=>el.classList.contains('act')).map(el=>el.dataset.id); const hidden=plan(cid()).map(a=>a.id).filter(x=>!vis.includes(x)); return hidden.concat(vis); }
function dragBegin(li, x, y, pid){ const tl=li.closest('.tl'); const all=[...tl.children].filter(el=>!el.classList.contains('past-h')); const from=all.indexOf(li); const rects=all.map(el=>{ const r=el.getBoundingClientRect(); return {top:r.top+scrollY, h:r.height}; });
  const pre=startsFor(plan(cid()).map(a=>a.id)); G.p={kind:'drag', li, tl, all, rects, from, to:from, x0:x, y0:y, sy0:scrollY, id:pid, pre, ly:y, s:[{x,y,t:performance.now()}]};
  M.dragging=true; li.classList.add('lifted','sel'); tl.classList.add('dragging'); tl.querySelectorAll('.act.sel').forEach(a=>{ if(a!==li) a.classList.remove('sel'); }); if(S.sort) S.sort.sel=li.dataset.id;
  const top=document.querySelector('.svc-top'); if(top) top.classList.add('cancel-zone'); try{ li.setPointerCapture(pid); }catch(e){}
  G.auto=requestAnimationFrame(autoScroll); }
function dragMove(){ const p=G.p; if(!p||p.kind!=='drag') return; const dy=(p.ly-p.y0)+(scrollY-p.sy0); p.dy=dy; p.li.style.translate='0 '+dy+'px';
  const top=document.querySelector('.svc-top'); const hb=top?top.getBoundingClientRect().bottom:0; const hot=p.ly<hb-4; if(top) top.classList.toggle('hot', hot); p.hot=hot;
  const me=p.rects[p.from], c=me.top+me.h/2+dy; let to=p.from;
  if(!hot){ for(let j=p.from+1;j<p.all.length;j++){ if(c>p.rects[j].top+p.rects[j].h/2) to=j; } for(let j=p.from-1;j>=0;j--){ if(c<p.rects[j].top+p.rects[j].h/2) to=j; } }
  if(to===p.to) return; p.to=to; M.haptic(4);
  p.all.forEach((el,j)=>{ if(j===p.from) return; const sh = (j>p.from&&j<=to) ? -me.h : (j<p.from&&j>=to) ? me.h : 0; el.style.translate=sh?'0 '+sh+'px':''; });
  preview(p); }
function dragOrder(p){ const arr=p.all.slice(); const [x]=arr.splice(p.from,1); arr.splice(p.to,0,x); return domOrder(p.tl, arr); }
function preview(p){ const st=startsFor(dragOrder(p)); p.all.forEach(el=>{ if(!el.classList.contains('act')) return; const aid=el.dataset.id, t=st[aid], was=p.pre[aid]; const s=el.querySelector('.act-time .s'), w=el.querySelector('.act-was'); if(s && s.textContent!==ft(t)){ s.textContent=ft(t); M.anim(s,[{translate:'0 6px'},{translate:'0 0'}],'spatialFast'); }
    const ch=t!==was; el.classList.toggle('t-chg', ch); if(w) w.innerHTML=ch?icon(t>was?'arrow-down':'arrow-up','ic-s')+'Was '+ft(was):''; }); }
function autoScroll(){ const p=G.p; if(!p||p.kind!=='drag') return; const top=document.querySelector('.svc-top'); const hb=top?top.getBoundingClientRect().bottom:0; const tb=document.querySelector('.tabbar'); const fb=innerHeight-(tb&&tb.offsetHeight?tb.offsetHeight:0);
  let v=0; if(p.ly>hb && p.ly<hb+56) v=-(1-(p.ly-hb)/56)*14; else if(p.ly>fb-64) v=Math.min(1,(p.ly-(fb-64))/64)*14; if(v){ const y=scrollY; window.scrollBy(0,v); if(scrollY!==y) dragMove(); } G.auto=requestAnimationFrame(autoScroll); }
function dragEnd(cancel){ const p=G.p; if(!p||p.kind!=='drag') return; G.p=null; cancelAnimationFrame(G.auto); G.noClick=performance.now(); const top=document.querySelector('.svc-top'); if(top) top.classList.remove('cancel-zone','hot');
  if(cancel||p.hot) p.to=p.from; const me=p.rects[p.from]; let target=0; if(p.to>p.from){ for(let j=p.from+1;j<=p.to;j++) target+=p.rects[j].h; } else { for(let j=p.to;j<p.from;j++) target-=p.rects[j].h; }
  if(p.to===p.from) p.all.forEach((el,j)=>{ if(j!==p.from) el.style.translate=''; });
  const [,vy]=velocity(p.s); p.li.classList.remove('lifted'); p.li.classList.add('settling'); M.haptic(8);
  M.springTo({from:p.dy||0, to:target, v0:vy, name:'spatialFast', set:y=>{ p.li.style.translate='0 '+y+'px'; }, done:()=>{ M.dragging=false; const aid=p.li.dataset.id; const moved=p.to!==p.from;
    if(moved){ const order=dragOrder(p), id=cid(), pl=plan(id); const fromI=pl.findIndex(a=>a.id===aid); pl.sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id)); const toI=pl.findIndex(a=>a.id===aid); S.sort.stack.push({aid, from:fromI, to:toI}); S.sort.was=p.pre; S.sort.sel=aid; }
    else if(cancel||p.hot){ if(S.sort) S.sort.was=null; }
    render(); if(moved){ const a=plan(cid()).find(x=>x.id===aid); let n=0; document.querySelectorAll('.act.t-chg .act-time .s').forEach(el=>M.anim(el,[{scale:1.18},{scale:1}],'spatialFast',{delay:Math.min(n++,10)*26})); queueChange(aid,'order'); const i=plan(cid()).indexOf(a); say((a.title||'Untitled activity')+' moved to position '+(i+1)+' of '+plan(cid()).length+'. Starts '+ft(starts(cid())[i])+'.'); }
    else say(cancel||p.hot?'Move cancelled.':'Selected. Drag the handle, or use the move buttons.'); M.release(); }}); }

/* ---------- sheet drag to dismiss (bottom sheets under 600) ---------- */
function sheetMove(p, e){ let dy=e.clientY-p.y0; if(dy<0) dy*=.15; p.dy=dy; p.sheet.style.translate='0 '+dy+'px'; const sc=document.querySelector('#app .scrim:not(.for-full)'); if(sc) sc.style.opacity=String(Math.max(.25, 1-dy/p.sheet.offsetHeight*.8)); }
function sheetEnd(p, cancel){ const [,vy]=velocity(p.s), h=p.sheet.offsetHeight, dy=p.dy||0; const go=!cancel && (dy>h*.3 || vy>700); const sc=document.querySelector('#app .scrim:not(.for-full)');
  M.springTo({from:dy, to:go?h+24:0, v0:vy, name:go?'effectsSlow':'spatialFast', set:y=>{ if(p.sheet.isConnected) p.sheet.style.translate='0 '+y+'px'; }, done:()=>{ if(go){ M.skipSheetGhost=true; if(sc) sc.style.opacity='0'; A.close(); } else if(sc) sc.style.opacity=''; }}); }

/* ---------- pointer plumbing ---------- */
document.addEventListener('pointerdown', e=>{ if(e.button) return; hintAbort();
  if(G.open){ if(e.target.closest('.sw-acts')) return; const same=G.open.contains(e.target); swClose(G.open); if(same) G.noClick=performance.now(); return; }
  if(G.p) return; const finePointer = e.pointerType==='mouse' && !touchSim();   // at 900 and up a mouse only drags the reorder handle
  if(finePointer){ const gz=e.target.closest('.tl.sorting .grip-z'); if(!gz) return; const row=gz.closest('.act'); G.p={kind:'pre', li:row, id:e.pointerId, s:[]}; track(G.p,e); e.preventDefault(); return dragBegin(row, e.clientX, e.clientY, e.pointerId); }
  const sh=e.target.closest('#app .sheet:not(.full) .sheet-h'); if(sh && innerWidth<600 && !e.target.closest('button,a,input,select')){ G.p={kind:'sheet', sheet:sh.parentElement, y0:e.clientY, id:e.pointerId, s:[]}; track(G.p,e); try{ sh.setPointerCapture(e.pointerId); }catch(x){} return; }
  const li=e.target.closest('.tl > .act, .rows > li.sw'); if(!li) return; const tl=li.closest('.tl');
  if(tl && tl.classList.contains('sorting')){ if(e.target.closest('.grip-z')){ G.p={kind:'pre', li, id:e.pointerId, s:[]}; track(G.p,e); e.preventDefault(); return dragBegin(li, e.clientX, e.clientY, e.pointerId); } G.p={kind:'wait', li, x:e.clientX, y:e.clientY, id:e.pointerId, s:[], sorting:true}; track(G.p,e); return lpStart(li, e); }
  if(!li.dataset.sw || e.target.closest('.sw-acts, input, textarea, select')) return;
  G.p={kind:'wait', li, x:e.clientX, y:e.clientY, id:e.pointerId, s:[]}; track(G.p,e);
  if(li.dataset.sw==='act' && e.target.closest('.act-h') && S.mode==='timeline' && !S.edit) lpStart(li, e); }, true);
document.addEventListener('pointermove', e=>{ const p=G.p; if(!p||e.pointerId!==p.id) return; track(p,e);
  if(p.kind==='drag'){ p.ly=e.clientY; return dragMove(); }
  if(p.kind==='sheet') return sheetMove(p,e);
  const dx=e.clientX-p.x, dy=e.clientY-p.y;
  if(p.kind==='wait'){ if(Math.hypot(dx,dy)>8) lpClear(); if(p.sorting){ if(Math.hypot(dx,dy)>10) G.p=null; return; }
    if(Math.abs(dx)>10 && Math.abs(dx)>Math.abs(dy)*1.2){ p.kind='swipe'; p.base=(p.li._x||0)-dx; M.swiping=true; G.spring&&G.spring.stop(); p.li.classList.add('swiping'); try{ p.li.setPointerCapture(p.id); }catch(x){} }
    else if(Math.abs(dy)>10){ G.p=null; return; } }
  if(p.kind==='swipe'){ const x=swShape(p.li, p.base+dx); const parts=swParts(p.li); swSet(p.li, (x>0&&!parts.l)||(x<0&&!parts.r) ? x*.12 : x); swArm(p.li, x); } }, {passive:true});
function pointerDone(e, cancel){ const p=G.p; lpClear(); if(!p||e.pointerId!==p.id) return;
  if(p.kind==='drag') return dragEnd(cancel);
  G.p=null; if(p.kind==='sheet') return sheetEnd(p, cancel);
  if(p.kind==='swipe'){ p.li.classList.remove('swiping'); G.noClick=performance.now(); swEnd(p, cancel); } }
document.addEventListener('pointerup', e=>pointerDone(e,false), true);
document.addEventListener('pointercancel', e=>pointerDone(e,true), true);
document.addEventListener('touchmove', e=>{ if(M.dragging || (G.p && (G.p.kind==='swipe'||G.p.kind==='sheet'))) e.preventDefault(); }, {passive:false});
document.addEventListener('contextmenu', e=>{ if(e.target.closest('.sw-c') && (G.p||M.dragging||performance.now()-G.noClick<600)) e.preventDefault(); });
document.addEventListener('click', e=>{ if(performance.now()-G.noClick<350){ e.stopPropagation(); e.preventDefault(); G.noClick=0; } }, true);
window.addEventListener('scroll', ()=>{ if(G.peekWait){ clearTimeout(G.peekT); G.peekT=setTimeout(()=>{ const k=G.peekWait; if(k && S.tip===k && !G.p && !M.busy()) hintPeek(k); }, 260); } if(G.open && Math.abs(scrollY-G.openY)>12) swClose(G.open); if(G.p && G.p.kind==='wait') lpClear(); }, {passive:true});
document.addEventListener('keydown', e=>{
  if(e.key==='Escape'){ if(G.p&&G.p.kind==='drag'){ e.stopImmediatePropagation(); return dragEnd(true); } if(G.open){ e.stopImmediatePropagation(); return swClose(G.open); } if(S.sort && !S.pop && !S.sheet){ e.stopImmediatePropagation(); return S.sort.sel ? A.sortSel(S.sort.sel) : A.sortDone(); } }
  if(S.sort && (e.key==='ArrowDown'||e.key==='ArrowUp')){ const b=e.target.closest&&e.target.closest('.tl.sorting .act-h'); if(!b) return; e.preventDefault(); const d=e.key==='ArrowDown'?1:-1; const aid=b.closest('.act').dataset.id;
    if(S.sort.sel===aid) return A.sortStep(String(d)); const rows=[...document.querySelectorAll('.tl.sorting .act-h')]; const n=rows[rows.indexOf(b)+d]; if(n) n.focus(); } }, true);

/* ---------- actions ---------- */
Object.assign(A, {
  sortStart(aid){ const id=cid(); if(!canEditNow(id)) return; S.sort=sortState(aid||null); S.pop=null; S.edit=null; S.mode='timeline'; M.intent={type:'sort', flip:true, spring:'spatialFast'}; render({keep:true, focus:aid?'[data-fid="act-'+aid+'"]':'[data-fid=srtdone]'}); say('Reordering. Select an activity, then use the move buttons or arrow keys.'); },
  sortSel(aid){ if(!S.sort) return; S.sort.sel = S.sort.sel===aid ? null : aid; render({focus:'[data-fid="act-'+aid+'"]'}); },
  sortMove(aid, to, undo){ const id=cid(), p=plan(id), i=p.findIndex(a=>a.id===aid); if(i<0||to<0||to>=p.length||to===i) return false; const pre=startsFor(p.map(a=>a.id)); const [x]=p.splice(i,1); p.splice(to,0,x); if(!undo) S.sort.stack.push({aid, from:i, to}); S.sort.was=pre; S.sort.sel=aid;
    M.intent={type:'sortMove', flip:true, spring:'spatialFast'}; render({focus:'[data-fid="act-'+aid+'"]'}); const el=document.querySelector('.act[data-id="'+aid+'"]'); if(el){ const r=el.getBoundingClientRect(); if(r.top<140||r.bottom>innerHeight-90) el.scrollIntoView({block:'center', behavior:M.mode()==='reduced'?'auto':'smooth'}); }
    queueChange(aid,'order'); say((x.title||'Untitled activity')+' moved to position '+(to+1)+' of '+p.length+'. Starts '+ft(starts(id)[to])+'.'); return true; },
  sortStep(d){ if(!S.sort||!S.sort.sel) return; const p=plan(cid()), i=p.findIndex(a=>a.id===S.sort.sel); A.sortMove(S.sort.sel, i+Number(d)); },
  sortUndo(){ if(!S.sort||!S.sort.stack.length) return; const m=S.sort.stack.pop(); A.sortMove(m.aid, m.from, true); say('Move undone.'); },
  sortDone(){ if(!S.sort) return; const n=S.sort.stack.length, sel=S.sort.sel; S.sort=null; M.intent={type:'sortDone', flip:true, spring:'spatialFast'}; render({keep:true, focus:sel?'[data-fid="act-'+sel+'"]':null}); say(n?'Reordering finished. '+n+' move'+(n===1?'':'s')+'.':'Reordering finished.'); runHeld(); },
  tipOk(){ S.tip=null; M.intent={type:'tip', flip:true}; render({keep:true}); },
  motion(v){ S.motion=v; render(); }, slowmo(){ S.slow=!S.slow; render(); },
  hintReset(){ S.hints={}; hintsSave(); S.sheet=null; toast('Gesture hints will show again.'); render(); hintMaybe(); },
  tick(){ NOW[S.clock]+=5; S.sheet=null; M.intent={type:'tick', flip:true}; render({keep:true}); },
  remoteMove(){ S.sheet=null; if(!(S.route.name==='service'&&S.route.id==='sun9') && !(S.route.name==='live'&&cid()==='sun9')){ toast('Open Sunday Service 9:00 AM first, then use this control.'); return render(); }
    const apply=()=>{ const p=plan('sun9'), i=p.findIndex(a=>a.id==='a10'); if(i<0) return; const [x]=p.splice(i,1); const j=p.findIndex(a=>a.id==='a9'); p.splice(j,0,x); S.changes=Object.assign({a10:{when:'just now', who:'hannah', text:'Moved before MC2'}}, S.changes); S.flash='a10'; toast('Hannah Lim moved Just A Minute.'); render({keep:true}); };
    if(S.sort || M.busy()){ S.held=S.held||[]; S.held.push(apply); const h=document.querySelector('.srt-held'); if(h){ h.hidden=false; h.textContent=' · '+S.held.length+' update'+(S.held.length===1?'':'s')+' waiting'; } else render({keep:true}); } else apply(); },
  pose(arg){ const [k,id,n]=String(arg).split(':'); if(k==='drop') return dragEnd(false); if(k==='hot'){ if(G.p){ G.p.ly=20; dragMove(); } return; } const li=document.querySelector('.sw[data-id="'+id+'"]')||document.querySelector('.act[data-id="'+id+'"]'); if(!li) return;
    if(k==='swR') swOpen(li,'r'); else if(k==='swL') swOpen(li,'l'); else if(k==='part'){ swSet(li, Number(n)); swArm(li, Number(n)); }
    else if(k==='press'){ li.querySelector('.sw-c').classList.add('pressing'); }
    else if(k==='drag'){ const tl=li.closest('.tl'); if(!tl.classList.contains('sorting')) sortEnterLive(li); const r=li.getBoundingClientRect(); dragBegin(li, r.left+40, r.top+20, 1); G.p.ly=G.p.y0+Number(n); dragMove(); cancelAnimationFrame(G.auto); }
    else if(k==='drop'){ dragEnd(false); } else if(k==='hot'){ G.p.ly=20; dragMove(); } } });
function runHeld(){ const h=(S.held||[]).splice(0); h.forEach(fn=>fn()); }

/* ---------- first-use hints ---------- */
function hintAbort(){ G.peekWait=null; clearTimeout(G.peekT); if(G.hint){ clearTimeout(G.hint.t); G.hint.dead=true; const li=G.hint.li; G.hint=null; if(li && li.isConnected && !li.dataset.swOpen && !(G.p&&G.p.li===li)){ G.spring&&G.spring.stop(); swSet(li,0); } } clearTimeout(G.hintT); }
function hintKind(){ if(S.sheet||S.pop||S.edit||S.sort||S.pstate!=='ok'||!touchLike()) return null; const r=S.route.name;
  if((r==='home'||r==='calendar') && document.querySelector('.sw[data-sw=asg]:not([data-off])')) return 'asg';
  if(inWs() && S.mode==='timeline' && canEditNow(cid()) && phase(cid())!=='running' && document.querySelector('.sw[data-sw=act]')) return 'act'; return null; }
function hintMaybe(){ clearTimeout(G.hintT); const k=hintKind(); if(!k||S.hints[k]) return; G.hintT=setTimeout(()=>M.whenQuiet(()=>{ if(hintKind()!==k||G.p||M.busy()) return; S.hints[k]=true; hintsSave(); S.tip=k; M.intent={type:'tip', flip:true}; render({keep:true}); hintPeek(k); }), 700); }
function hintPeek(k){ if(M.mode()==='reduced') return; const li=[...document.querySelectorAll('.sw[data-sw='+k+']:not([data-off])')].find(el=>{ const r=el.getBoundingClientRect(); return r.top>110 && r.top<innerHeight-190 && el.dataset.open!=='true'; }); if(!li){ G.peekWait=k; return; } G.peekWait=null;
  const h=G.hint={li}; const go=(to,then)=>{ if(h.dead||!li.isConnected) return; G.spring&&G.spring.stop(); G.spring=M.springTo({from:li._x||0, to, name:'spatial', set:x=>{ if(!h.dead&&li.isConnected) swSet(li, to===0 ? ((li._x||0)>0?Math.max(0,x):Math.min(0,x)) : x); }, done:()=>{ if(!h.dead) h.t=setTimeout(then, to?460:140); }}); };
  const d=swDims(li), a=d.asg?d.wl:88, b=d.asg?d.wr:80; h.t=setTimeout(()=>go(a, ()=>go(0, ()=>go(-b, ()=>go(0, ()=>{ if(G.hint===h) G.hint=null; })))), 350); }
M.onAfter=function(it){ if(it && (it.type==='route'||it.type==='boot'||it.type==='liveEdit'||it.type==='role')) hintMaybe(); };

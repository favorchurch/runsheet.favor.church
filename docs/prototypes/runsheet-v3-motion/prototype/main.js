// Actions, events, routing. Simulated behaviour only.
function parseHash(){ const h=(location.hash||'#/home').slice(2).split('/'); return {name:({roster:'calendar',runsheet:'live'})[h[0]]||h[0]||'home', id:h[1]||null}; }
function inWs(){ return S.route.name==='service'||S.route.name==='live'; }
// Leaving a service workspace, or opening another service, puts a running service back to read-first.
const TAB_ORDER=['home','calendar','services','live'];
function routeIntent(prev, next){ if(!prev) return {type:'route', kind:'fade'}; if(prev.name==='signin') return {type:'route', kind:next.name==='signin'?'fade':'enter'}; if(next.name==='signin'||innerWidth>=900) return {type:'route', kind:'fade'};
  if(next.name==='service' && prev.name!=='service'){ const t=M.lastTap; return {type:'route', kind:'push', rect:t&&performance.now()-t.t<800?t.rect:null}; }
  if(prev.name==='service' && next.name==='services') return {type:'route', kind:'pop', fromId:prev.id};
  if(prev.name==='service' && next.name==='service') return {type:'route', kind:'fade'};
  const pi=prev.name==='service'?3:TAB_ORDER.indexOf(prev.name), ni=TAB_ORDER.indexOf(next.name); if(pi<0||ni<0||pi===ni) return {type:'route', kind:'fade'}; return {type:'route', kind:'tab', dir:ni>pi?1:-1}; }
function route(){ const prev=S.route, next=parseHash(); if(prev&&prev.name===next.name&&prev.id===next.id) return; S.scrollMem=S.scrollMem||{}; if(prev) S.scrollMem[prev.name+'/'+(prev.id||'')]=scrollY;
  if(typeof hintAbort==='function') hintAbort(); if(typeof G!=='undefined'&&G.open){ G.open=null; M.swipeOpen=false; }
  S.route=next; S.pop=null; S.sheet=null; S.edit=null; S.liveEdit=null; S.mode='timeline'; S.tlY=0; S.sort=null; S.tip=null; if(prev&&prev.name==='service'&&prev.id==='sun9'&&S.seenOnLeave) S.changes={}; if(S.route.name==='service'&&S.route.id==='sun9') S.seenOnLeave=true;
  const it=routeIntent(prev, next); if(it.kind==='pop') M.restoreY=S.scrollMem['services/']||0; M.intent=it; render({top:true, then:openAtNow}); }
document.addEventListener('click', e=>{ const a=e.target.closest&&e.target.closest('a[href^="#/service/"]'); if(a){ const li=a.closest('li')||a; M.lastTap={rect:li.getBoundingClientRect(), t:performance.now()}; } }, true);
// A running service opens at the campus time line, with one earlier activity in view. Only on open.
function openAtNow(){ if(!inWs()||S.pstate!=='ok') return; const id=cid(); if(!svc(id)||phase(id)!=='running') return; const el=document.querySelector(S.pastHide?'.past-h':'.now'), top=document.querySelector('.svc-top'); if(!el||!top) return; window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top+scrollY-top.offsetHeight-(S.pastHide?0:56))); }
/* ----- bulk grid: sideways position, team column, cell bar ----- */
function gridInit(){ const w=document.querySelector('.grid-wrap'); if(!w) return; w.addEventListener('scroll', gridSync, {passive:true}); gridSync(); }
function gridSync(){ const w=document.querySelector('.grid-wrap'); if(!w) return; const f=w.closest('.grid-frame'), th=f.querySelector('.grid-pos i'); const max=w.scrollWidth-w.clientWidth; f.classList.toggle('g-scrolled', w.scrollLeft>2); f.classList.toggle('g-end', w.scrollLeft>=max-2); f.classList.toggle('g-fits', max<=2); const gf=f.querySelector('.grid-foot.only-desk'), sh=document.querySelector('.shell'); if(gf&&sh) sh.style.setProperty('--gf-h', gf.offsetHeight+'px'); if(th){ th.style.width=(w.clientWidth/w.scrollWidth*100)+'%'; th.style.left=(w.scrollLeft/w.scrollWidth*100)+'%'; } }
function gridLocate(instant){ const w=document.querySelector('.grid-wrap'); if(!w) return; const th=w.querySelector('th.c-hit'), st=w.querySelector('th.sticky'); if(!th) return; const reduce=matchMedia('(prefers-reduced-motion:reduce)').matches; w.scrollTo({left:Math.max(0, th.offsetLeft-st.offsetWidth), behavior:(instant||reduce)?'auto':'smooth'}); gridSync(); }
function gcell(el){ return el&&el.dataset&&el.dataset.in&&el.dataset.in.startsWith('g:') ? el : null; }
function kbLabel(){ const el=gcell(document.activeElement), c=document.getElementById('cb-col'); if(!el||!c) return; const [,aid,f]=el.dataset.in.split(':'); const id=cid(); const a=plan(id).find(x=>x.id===aid)||{}; const q=qcls(id,aid,f); c.textContent=el.dataset.col; document.getElementById('cb-row').textContent=a.title||'Untitled activity'; const st=document.getElementById('cb-st'); st.textContent=q==='bad'?' · Not saved':q==='dirty'?(S.net==='offline'?' · On this device only':' · Saving'):''; st.className='cb-s '+q; }
// keep the end of a growing cell above the keyboard
function gridCaret(el){ const w=document.querySelector('.grid-wrap'); if(!w) return; const r=el.closest('td').getBoundingClientRect(), b=w.getBoundingClientRect(); if(r.bottom>b.bottom-8) w.scrollTop+=r.bottom-b.bottom+8; }
function kbShow(el){ document.querySelectorAll('.row-f,.col-f').forEach(x=>x.classList.remove('row-f','col-f')); const td=el.closest('td'); el.closest('tr').classList.add('row-f'); const th=document.querySelectorAll('.grid thead th')[td.cellIndex]; if(th) th.classList.add('col-f');
  if(!touchLike()||S.kb==='off') return; const sh=document.querySelector('.shell'), L=document.querySelector('.kb-layer'); if(!L) return; const coarse=matchMedia('(pointer:coarse)').matches;
  L.hidden=false; L.classList.toggle('sim', S.kb==='sim'||(S.kb==='auto'&&!coarse)); L.dataset.kind=el.tagName==='INPUT'?'num':'text'; sh.classList.add('kb-on'); kbLabel(); kbFit(); td.scrollIntoView({block:'nearest',inline:'nearest'}); }
function kbFit(){ const sh=document.querySelector('.shell'), L=document.querySelector('.kb-layer'); if(!sh||!L||L.hidden) return; let inset=0; if(!L.classList.contains('sim')&&window.visualViewport){ inset=Math.max(0, innerHeight-visualViewport.height-visualViewport.offsetTop); L.style.bottom=inset+'px'; } sh.style.setProperty('--kb-h',(L.offsetHeight+inset)+'px'); }
function kbHide(){ const sh=document.querySelector('.shell'), L=document.querySelector('.kb-layer'); document.querySelectorAll('.row-f,.col-f').forEach(x=>x.classList.remove('row-f','col-f')); if(L) L.hidden=true; if(sh){ sh.classList.remove('kb-on'); sh.style.removeProperty('--kb-h'); } }
function kbNav(k){ const el=gcell(document.activeElement); if(!el) return; if(k==='done') return el.blur(); const all=[...document.querySelectorAll('.grid [data-in]')], i=all.indexOf(el); let n=null; if(k==='prev') n=all[i-1]; else if(k==='next') n=all[i+1]; else { const [,aid,f]=el.dataset.in.split(':'); const p=plan(cid()), j=p.findIndex(a=>a.id===aid); if(p[j+1]) n=document.querySelector('[data-fid="g-'+p[j+1].id+'-'+f+'"]'); } if(n) n.focus({preventScroll:true}); }
document.addEventListener('focusin', e=>{ const c=gcell(e.target); if(c) kbShow(c); });
document.addEventListener('focusout', e=>{ if(gcell(e.target)) setTimeout(()=>{ if(!gcell(document.activeElement)) kbHide(); },0); });
['pointerdown','mousedown'].forEach(t=>document.addEventListener(t, e=>{ if(e.target.closest&&e.target.closest('.cellbar button')) e.preventDefault(); }));
document.addEventListener('click', e=>{ const b=e.target.closest('[data-kb]'); if(b) return kbNav(b.dataset.kb); const td=e.target.closest('.grid td[data-cell]'); if(td&&e.target===td){ const i=td.querySelector('textarea,input'); if(i) i.focus(); } });
if(window.visualViewport) visualViewport.addEventListener('resize', kbFit);
function isEditing(){ return S.route.name==='service'||S.route.name==='live'; }
function softTl(){ clearTimeout(softTl.t); const tl=document.getElementById('tl-region'); if(!tl||!inWs()) return; const ae=document.activeElement; const fid=ae&&tl.contains(ae)&&ae.dataset?ae.dataset.fid:null;
  if(!M.quiet()){ softTl.t=setTimeout(softTl,160); return; } tl.outerHTML=timeline(cid());
  if(fid){ const el=document.querySelector('[data-fid="'+fid+'"]'); if(el) el.focus({preventScroll:true}); } }   // the timeline holds buttons only, so focus is restored by id
function softRefresh(){ const id=cid(); const sc0=document.getElementById('syncchip'); const prev=sc0?sc0.className+'|'+sc0.textContent:null; patch('#syncchip', syncChip(id)); M.syncAfter(prev);
  softTl();
  if(S.edit){ patch('#ripple', ripple(id,S.edit)); document.querySelectorAll('.fstate[data-fs]').forEach(el=>{ el.outerHTML=fstate(id,S.edit,el.dataset.fs); }); }
  const st=starts(id); plan(id).forEach((a,i)=>{ const c=document.querySelector('[data-st="'+a.id+'"]'); if(c) c.textContent=ft(st[i]); });
  document.querySelectorAll('td[data-cell]').forEach(td=>{ const [aid,f]=td.dataset.cell.split(':'); const c=qcls(id,aid,f); td.classList.toggle('dirty', c==='dirty'); td.classList.toggle('bad', c==='bad'); });
  document.querySelectorAll('.grid-end').forEach(ge=>{ ge.textContent=plan(id).length+' activities · Planned end '+ft(planEnd(id)); }); kbLabel(); }
function queueChange(aid, field){ const sid=cid(); if(!S.queue.some(x=>x.aid===aid&&x.field===field&&x.sid===sid)) S.queue.push({aid,field,sid,state:'local'});
  if(S.net==='offline'){ softRefresh(); return; } S.sync='saving'; softRefresh(); clearTimeout(queueChange.t); queueChange.t=setTimeout(commit, 900); }
function commit(){ if(S.net==='offline') return; if(S.scen.saveFail){ S.queue.forEach(q=>q.state='failed'); S.sync='failed'; } else { S.queue=[]; S.sync='synced'; S.lastSync=ft(NOW[S.clock]+1); } softRefresh(); }
function setField(aid, f, v){ const a=plan(cid()).find(x=>x.id===aid); if(!a) return; if(f==='dur'){ const n=Math.max(0,Math.min(180,parseInt(v,10)||0)); a.dur=n; } else a[f]=v; if(S.edit) S.editDirty=true; queueChange(aid,f); }
const A={
  pop(arg, el){ if(arg==='acct'){ S.pop=null; S.sheet='acct'; return render({focus:'#sh-h',sheetTop:true}); } const [t,a]=arg.split(':'); if(S.pop&&S.pop.type===t&&S.pop.arg===a){ S.pop=null; return render(); } S.pop={type:t,arg:a,rect:el.getBoundingClientRect(),from:el.dataset.fid,align:el.dataset.align}; render({keep:true}); const f=document.querySelector('.pop .opt[aria-checked=true], .pop .opt'); if(f) f.focus({preventScroll:true}); },
  closePop(){ const from=S.pop&&S.pop.from; S.pop=null; render({keep:true, focus:from?'[data-fid="'+from+'"]':null}); },
  sheet(arg){ S.pop=null; S.formErr=false; S.tf=null; S.sheet=arg; if(arg==='reconcile'&&S.cfState!=='failed') S.cfState='open'; render({focus:'#sh-h',sheetTop:true}); },
  close(){ S.sheet=null; S.formErr=false; render(); },
  say(msg){ if(/copied|download|copy/i.test(msg)&&S.sheet&&!/reconcile/.test(S.sheet)) S.sheet=null; toast(msg); render(); },
  asg(id){ S.sheet='asg:'+id; S.formErr=false; render({focus:'#sh-h',sheetTop:true}); },
  respond(arg, el){ const [id,status]=arg.split(':'); const a=myAsg().find(x=>x.id===id); S.resp[id]='sending'; if(S.sheet&&S.sheet.startsWith('decline')) S.sheet=S.declineFrom==='sheet'?'asg:'+id:null;
    if(!M.intent && status==='confirmed' && el && el.classList && el.classList.contains('sw-a')) M.intent={type:'accept', id, flip:true}; if(!M.intent) M.intent={type:'respond', flip:true}; render();
    setTimeout(()=>{ const fail=S.scen.respFail; if(fail){ S.resp[id]='failed'; } else { delete S.resp[id]; a.status=status; toast(status==='confirmed'?'Accepted. Rock confirmed your response.':'Declined. Rock confirmed your response.'); } M.defer(()=>M.whenQuiet(()=>{ M.intent={type:'resp', flip:true, id, ok:!fail&&status==='confirmed'}; render(); })); }, 1100); },
  retryResp(id){ const a=myAsg().find(x=>x.id===id); S.scen.respFail=false; A.respond(id+':'+(S.lastTry&&S.lastTry[id]||'confirmed')); },
  declineAsk(id){ S.declineFrom=S.sheet&&S.sheet.startsWith('asg')?'sheet':'row'; S.formErr=false; S.reason=''; S.sheet='decline:'+id; render({focus:'#sh-h',sheetTop:true}); },
  declineKeep(id){ if(S.declineFrom==='sheet') return A.asg(id); A.close(); },
  declineGo(id){ const a=myAsg().find(x=>x.id===id); if(a.needsReason&&!S.reason){ S.formErr=true; M.intent={type:'declineErr'}; return render({focus:'[data-fid=reason]'}); } S.lastTry=S.lastTry||{}; S.lastTry[id]='declined'; A.respond(id+':declined'); },
  calMonth(d){ let [y,m]=S.calMonth.split('-').map(Number); m+=Number(d); if(m<1){m=12;y--;} if(m>12){m=1;y++;} S.calMonth=y+'-'+String(m).padStart(2,'0'); S.calDay=null; M.intent={type:'cal', dir:Number(d)}; render(); },
  calDay(d){ S.calDay = S.calDay===d||!d ? null : d; render(); },
  calClear(){ S.calFilter='all'; S.calDay=null; render(); },
  svcClear(){ S.kind='All'; S.q=''; render(); },
  pstate(v){ M.intent={type:'state', dissolve:true}; S.pstate=v; render(); }, role(v){ S.sort=null; S.tip=null; M.intent={type:'role', dissolve:true}; S.role=v; S.campus=null; S.edit=null; S.liveEdit=null; S.mode='timeline'; render(); }, clock(v){ S.clock=v; render(); },
  scen(k){ S.scen[k]=!S.scen[k]; render(); }, scenR(v){ S.scen.reconnect=v; render(); },
  pastTog(){ S.pastHide=!S.pastHide; render(); },
  rail(){ S.railMin=!S.railMin; const sh=document.querySelector('.shell'); if(!sh) return render(); sh.classList.toggle('rail-min',S.railMin); const b=sh.querySelector('.rail-tog'), l=S.railMin?'Expand sidebar':'Collapse sidebar'; b.setAttribute('aria-expanded',String(!S.railMin)); b.setAttribute('aria-label',l); b.title=l; },
  campus(c){ S.campus=c; S.pop=null; render(); }, livePick(x){ S.liveId=x; S.pop=null; S.liveEdit=null; S.mode='timeline'; S.edit=null; M.intent={type:'livePick', dissolve:true}; render({top:true, focus:'[data-fid=svcpick]'}); openAtNow(); },
  toggle(aid){ S.open.has(aid)?S.open.delete(aid):S.open.add(aid); if(S.changes[aid]&&!S.open.has(aid)===false){ S.seenRow=S.seenRow||{}; S.seenRow[aid]=true; } render(); },
  disc(k){ S.disc[k]=!S.disc[k]; render(); },
  lens(l){ S.lens=l; S.pop=null; render({keep:true, focus:'[data-fid=lensfab]'}); gridLocate(); },
  seen(){ S.changes={}; toast('Marked as seen.'); render({keep:true}); },
  mode(m){ if(m===S.mode) return; if(m==='bulk') S.tlY=scrollY; S.mode=m; S.edit=null; S.pop=null; S.sort=null; M.intent={type:'mode', dissolve:true}; render({focus:'[data-fid=seg-'+(m==='bulk'?'bulk':'tl')+']'}); if(m==='bulk'){ window.scrollTo(0,0); gridLocate(true); } else window.scrollTo(0,S.tlY||0); },
  // revision 6: live read-first gate. One tap on, one tap off, held for this visit to this service only.
  liveEdit(v){ const id=cid(); S.pop=null; S.sort=null; M.intent={type:'liveEdit', flip:true}; if(v==='on'){ S.liveEdit=id; S.say='Editing is on.'; return render({keep:true, focus:'[data-fid=wsedit]'}); }
    const was=S.mode; S.liveEdit=null; S.mode='timeline'; S.edit=null; const n=S.queue.filter(q=>q.sid===id).length; S.say='Editing is off.';
    toast(n ? 'Editing is off. '+n+' change'+(n===1?' is':'s are')+(S.sync==='conflict'?' waiting for your decision.':S.net==='offline'?' saved on this device and will sync when you reconnect.':' still saving.') : 'Editing is off. Your changes are saved.');
    render({keep:true, focus:'[data-fid=wsedit]'}); if(was==='bulk') window.scrollTo(0,S.tlY||0); },
  gridMore(){ const w=document.querySelector('.grid-wrap'), st=w.querySelector('th.sticky'); const reduce=matchMedia('(prefers-reduced-motion:reduce)').matches; w.scrollBy({left:Math.max(160,(w.clientWidth-st.offsetWidth)*.8), behavior:reduce?'auto':'smooth'}); },
  roInfo(arg){ toast(arg==='start'?'Start times follow the durations before them. Change Min to move a start.':'People are edited in the timeline.'); render(); },
  edit(aid){ S.edit=aid; S.editDirty=false; S.pop=null; S.sort=null; render({focus:'[data-fid=f-title]',sheetTop:true}); },
  doneEdit(){ const aid=S.edit; S.edit=null; S.remoteField=null; M.intent={type:'doneEdit', aid, changed:!!S.editDirty, flip:true}; render({focus:'[data-fid="act-'+aid+'"]'}); },
  durStep(d){ const a=plan(cid()).find(x=>x.id===S.edit); setField(S.edit,'dur',a.dur+Number(d)); const i=document.getElementById('f-dur'); if(i) i.value=a.dur; },
  newAct(id, at){ const p=plan(id); const n={id:'n'+Date.now(), title:'', dur:5, people:[], detail:'', band:'', screens:'', broadcast:'', lighting:'', audio:'', songs:[]}; p.splice(at,0,n); S.open.add(n.id); if(S.pstate==='empty') S.pstate='ok'; if(S.mode==='bulk'){ render(); queueChange(n.id,'title'); const el=document.querySelector('[data-fid="g-'+n.id+'-title"]'); if(el) el.focus(); return; } S.edit=n.id; render({focus:'[data-fid=f-title]',sheetTop:true}); queueChange(n.id,'title'); },
  addEnd(id){ A.newAct(id, plan(id).length); }, addBelow(aid){ const id=cid(); A.newAct(id, plan(id).findIndex(a=>a.id===aid)+1); },
  move(arg){ const [aid,d]=arg.split(':'); const p=plan(cid()), i=p.findIndex(a=>a.id===aid), j=i+Number(d); if(j<0||j>=p.length) return; const [x]=p.splice(i,1); p.splice(j,0,x); S.pop=null; render({focus:'[data-fid="act-'+aid+'"]'}); queueChange(aid,'order'); if(typeof say==='function') say((x.title||'Untitled activity')+' moved to position '+(j+1)+' of '+p.length+'.'); },
  dupAct(aid){ const p=plan(cid()), i=p.findIndex(a=>a.id===aid); const c=clone(p[i]); c.id='n'+Date.now(); c.title+=' (copy)'; p.splice(i+1,0,c); S.pop=null; toast('"'+(p[i].title||'Untitled activity')+'" duplicated.'); render(); queueChange(c.id,'title'); },
  delActGo(aid){ const id=cid(), p=plan(id), i=p.findIndex(a=>a.id===aid); const [x]=p.splice(i,1); S.undo={id,i,x}; S.sheet=null; S.edit=null; S.queue=S.queue.filter(q=>q.aid!==aid); toast('"'+(x.title||'Untitled activity')+'" deleted.', ['Undo','undoDel']); render(); queueChange('plan','delete'); },
  undoDel(){ const u=S.undo; if(!u) return; plan(u.id).splice(u.i,0,u.x); S.undo=null; S.toast=null; render(); queueChange(u.x.id,'title'); },
  retrySave(){ S.scen.saveFail=false; S.queue.forEach(q=>q.state='local'); S.sync='saving'; softRefresh(); setTimeout(commit,900); },
  net(v){ const was=S.net; S.net=v; S.pop=null;
    if(v==='online'&&was==='offline'&&S.queue.length&&me().canEdit){ const r=S.scen.reconnect; if(r==='clean'){ S.sync='saving'; render(); setTimeout(()=>{ const n=S.queue.length; commit(); if(S.sync==='synced'){ toast('Back online. '+n+' change'+(n===1?'':'s')+' synced.'); render(); } },1100); return; }
      S.sync = r==='access'?'access':'conflict'; S.cf={}; S.cfState='open'; S.sheet=null; if(r!=='access') S.queue=[['a11','lighting'],['a10','audio'],['a9','order']].map(x=>({aid:x[0],field:x[1],sid:'sun9',state:'conflict'})); }
    render(); },
  cfPick(arg){ const [c,v]=arg.split(':'); S.cf[c]=v; render(); },
  cfApply(){ S.cfState='syncing'; render(); setTimeout(()=>{ if(S.scen.saveFail){ S.cfState='failed'; return render(); } S.cfState='open'; S.queue=[]; S.sync='synced'; S.sheet=null; S.lastSync=ft(NOW[S.clock]+1); toast('All changes synced. You are live again.'); render(); },1200); },
  cfDiscard(){ S.cfState='discard'; render(); }, cfBack(){ S.cfState='failed'; render(); },
  cfDiscardGo(){ S.queue=[]; S.sync='synced'; S.cfState='open'; S.sheet=null; toast('Offline changes discarded.'); render(); },
  remote(){ const p=plan('sun9'); const a=p.find(x=>x.id==='a9'); S.sheet=null; const apply=()=>{ if(a){ a.dur+=1; S.changes=Object.assign({a9:{when:'just now', who:'paolo', text:'Duration '+(a.dur-1)+' min to '+a.dur+' min'}}, S.changes); S.flash='a9'; } toast('Paolo Reyes changed MC2.'); render({keep:true}); };
    if(cid()!=='sun9'||!inWs()){ location.hash='#/service/sun9'; return setTimeout(apply, 60); } M.defer(apply); },
  remoteField(){ if(!S.edit){ S.sheet=null; toast('Open an activity in Edit first, then use this control.'); return render(); } S.remoteField=S.edit; S.sheet=null; render(); },
  keepMine(){ S.remoteField=null; render(); queueChange(S.edit,'detail'); },
  useTheirs(){ const a=plan(cid()).find(x=>x.id===S.edit); a.detail='Rooted, part 3: Deep water. One video clip only, after point 2.'; S.remoteField=null; S.queue=S.queue.filter(q=>!(q.aid===S.edit&&q.field==='detail')); render(); },
  addPerson(k){ const a=plan(cid()).find(x=>x.id===S.edit); a.people.push(k); S.pop=null; render(); queueChange(S.edit,'people'); },
  rmPerson(k){ const a=plan(cid()).find(x=>x.id===S.edit); a.people=a.people.filter(x=>x!==k); render(); queueChange(S.edit,'people'); },
  addSong(k){ const a=plan(cid()).find(x=>x.id===S.edit); a.songs.push(k); S.pop=null; render(); queueChange(S.edit,'songs'); },
  rmSong(k){ const a=plan(cid()).find(x=>x.id===S.edit); a.songs=a.songs.filter(x=>x!==k); render(); queueChange(S.edit,'songs'); },
  setRole(arg){ const i=arg.indexOf(':'); const idx=Number(arg.slice(0,i)), who=arg.slice(i+1); const id=cid(); roles(id)[idx].who=who; S.pop=null; toast(svc(id).rock==='linked'?'Saved to the Rock roster.':'Saved on the runsheet.'); render(); },
  fmt(_, el){ el.setAttribute('aria-pressed', el.getAttribute('aria-pressed')!=='true'); },
  skip(){ const m=document.getElementById('main'); m.setAttribute('tabindex','-1'); m.focus(); },
  signIn(){ S.gate='busy'; render(); setTimeout(()=>{ S.gate='out'; location.hash='#/home'; },900); },
  gate(v){ S.gate=v; S.sheet=null; if(location.hash!=='#/signin') location.hash='#/signin'; else render({top:true}); },
  restoreGo(){ S.sheet=null; toast('Version restored. Saved as a new version.'); S.flash='a8'; render(); },
  delSvcGo(){ S.deleted[cid()]=true; S.sheet=null; toast('Runsheet deleted.'); location.hash='#/services'; },
};
Object.assign(A, MANAGE_ACTIONS);
document.addEventListener('click', e=>{ const el=e.target.closest('[data-act]'); if(!el||el.disabled) return; const fn=A[el.dataset.act]; if(!fn) return; if(el.tagName==='A') e.preventDefault(); fn(el.dataset.arg, el, e); });
document.addEventListener('input', e=>{ const el=e.target; const k=el.dataset&&el.dataset.in; if(!k) return;
  if(k.startsWith('f:')) return setField(S.edit, k.slice(2), el.value);
  if(k.startsWith('g:')){ const [,aid,f]=k.split(':'); if(el.tagName==='TEXTAREA'){ el.style.height='auto'; el.style.height=el.scrollHeight+'px'; gridCaret(el); } return setField(aid,f,el.value); }
  if(k==='q'){ S.q=el.value; render(); const n=document.querySelector('[data-fid=sq]'); if(n){ n.focus(); n.setSelectionRange(n.value.length,n.value.length); } return; }
  if(k==='archived'){ S.archived=el.checked; return render(); }
  if(k==='reason'){ S.reason=el.value; if(S.formErr){ S.formErr=false; render({focus:'[data-fid=reason]'}); } return; } if(k==='newSvc'){ S.newSvc=el.value; if(el.type==='radio'){ S.formErr=false; render(); } return; }
  if(k.startsWith('nf:')){ const f=k.slice(3); nf()[f]=el.value; if(f==='type'||f==='date'||f==='campus'){ S.newSvc=''; render(); } else if(f==='rep'||f==='last') render(); return; }
  if(k.startsWith('tf:')){ const f=k.slice(3); S.tf[f]=el.type==='checkbox'?el.checked:el.value; if(f!=='name') render(); return; }
  if(k==='calFilter'||k==='kind'){ S[k]=el.value; return render(); } });
document.addEventListener('keydown', e=>{
  if(e.key==='Escape'){ if(S.pop) return A.closePop(); if(S.sheet) return A.close(); if(S.edit) return A.doneEdit(); }
  const inPop=e.target.closest&&e.target.closest('.pop'); if(inPop&&(e.key==='ArrowDown'||e.key==='ArrowUp')){ e.preventDefault(); const o=[...inPop.querySelectorAll('.opt:not([disabled])')]; const i=o.indexOf(document.activeElement); const n=o[(i+(e.key==='ArrowDown'?1:-1)+o.length)%o.length]; if(n) n.focus(); }
  const cell=e.target.dataset&&e.target.dataset.in&&e.target.dataset.in.startsWith('g:'); if(cell&&e.key==='Enter'&&!e.shiftKey&&!touchLike()){ e.preventDefault(); const [,aid,f]=e.target.dataset.in.split(':'); const p=plan(cid()), i=p.findIndex(a=>a.id===aid); const nx=p[i+1]; if(nx){ const n=document.querySelector('[data-fid="g-'+nx.id+'-'+f+'"]'); if(n) n.focus(); } }
  if(e.key==='Tab'){ const sh=document.querySelector('.sheet[aria-modal=true]'); if(sh){ const f=[...sh.querySelectorAll('button:not([disabled]),a[href],input,select,textarea')]; if(!f.length) return; const first=f[0], last=f[f.length-1]; if(e.shiftKey&&(document.activeElement===first||!sh.contains(document.activeElement))){ e.preventDefault(); last.focus(); } else if(!e.shiftKey&&document.activeElement===last){ e.preventDefault(); first.focus(); } } } });
window.addEventListener('hashchange', route);
window.addEventListener('resize', ()=>{ if(S.pop){ S.pop=null; render(); } gridSync(); kbFit(); });
// motion revision: local actions carry an intent so rows keep their identity and move, instead of jumping
(function(){ const FLIP={toggle:1,disc:1,pastTog:1,lens:1,move:1,dupAct:1,delActGo:1,undoDel:1,addEnd:1,addBelow:1,calDay:1,calClear:1,svcClear:1,seen:1,net:0,cfApply:0};
  Object.keys(FLIP).forEach(k=>{ const fn=A[k]; if(!fn) return; A[k]=function(arg){ let mine=null; if(!M.intent){ mine=M.intent={type:k, flip:!!FLIP[k], id:typeof arg==='string'?arg.split(':')[0]:null}; } const r=fn.apply(A, arguments); if(mine && M.intent===mine) M.intent=null; return r; }; }); })();

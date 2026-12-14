// Motion system for Runsheet V3 (motion and gestures revision). Prototype only; no production logic.
// One language for the whole app: spatial springs move things, effect springs fade things.
// Three modes: full (expressive), calm (a running service: same springs, no overshoot), reduced (no travel, short fades).
const M = (function(){
  // stiffness, damping ratio at mass 1. See SPEC 14.2.
  const SPR = { spatialFast:[800,.6], spatial:[380,.72], spatialSlow:[200,.75], effectsFast:[3800,1], effects:[1600,1], effectsSlow:[800,1] };
  const EXIT = {easing:'cubic-bezier(.3,0,.8,.15)', ms:200};
  const cache = {};
  const q = (s, r) => (r||document).querySelector(s);
  const qa = (s, r) => [...(r||document).querySelectorAll(s)];
  function sim(k, z){ const key=k+':'+z; if(cache[key]) return cache[key];
    const c=2*z*Math.sqrt(k), dt=1/240; let x=0, v=0, t=0, calm=0; const pts=[0];
    while(t<3){ const a=k*(1-x)-c*v; v+=a*dt; x+=v*dt; t+=dt; pts.push(x); if(Math.abs(1-x)<.0015&&Math.abs(v)<.02){ if(++calm>12) break; } else calm=0; }
    const n=Math.min(48, Math.max(12, Math.round(t*60))); const out=[];
    for(let i=0;i<=n;i++){ const p=pts[Math.min(pts.length-1, Math.round(i/n*(pts.length-1)))]; out.push(i===n?1:+p.toFixed(4)); }
    return cache[key]={easing:'linear('+out.join(',')+')', ms:Math.round(t*1000)}; }
  function mode(){ const pref=S.motion||'system';
    if(pref==='reduced' || (pref==='system' && matchMedia('(prefers-reduced-motion:reduce)').matches)) return 'reduced';
    try{ if(typeof inWs==='function' && S.route && inWs() && svc(cid()) && phase(cid())==='running') return 'calm'; }catch(e){}
    return 'full'; }
  const slow = () => S.slow ? 4 : 1;
  function tok(name){ const m=mode(); if(name==='exit') return m==='reduced' ? {easing:'linear', ms:100} : EXIT;
    let [k,z]=SPR[name]; const spatial=/^spatial/.test(name);
    if(m==='reduced') return spatial ? null : {easing:'linear', ms:Math.min(100, sim(k,z).ms)};
    if(m==='calm' && spatial) z=1; return sim(k,z); }
  const NONE = {finished:Promise.resolve(), cancel(){}, none:true};
  // anim(el, keyframes, token, {delay, fill, pseudo}). Spatial tokens are skipped in reduced mode: the element is simply at its end state.
  function anim(el, kf, name, o){ o=o||{}; if(!el||!el.animate) return NONE; const t=tok(name); if(!t) return NONE;
    try{ const a=el.animate(kf, {duration:Math.max(1,t.ms*slow()), easing:t.easing, delay:(o.delay||0)*slow(), fill:o.fill||'backwards', pseudoElement:o.pseudo}); a.finished.catch(()=>{}); return a; }catch(e){ return NONE; } }
  // springTo: a live spring for gesture releases, so the finger's velocity carries into the settle.
  function springTo(o){ const m=mode(); if(m==='reduced'){ o.set(o.to); o.done&&o.done(); return {stop(){}}; }
    let [k,z]=SPR[o.name||'spatialFast']; if(m==='calm') z=1; const c=2*z*Math.sqrt(k); let x=o.from, v=o.v0||0, last=performance.now(), raf=0, dead=false; const sl=slow();
    function step(now){ if(dead) return; const dt=Math.min(.032, Math.max(.001,(now-last)/1000))/sl; last=now;
      for(let i=0;i<4;i++){ const a=k*(o.to-x)-c*v; v+=a*dt/4; x+=v*dt/4; }
      if(Math.abs(o.to-x)<.4 && Math.abs(v)<8){ o.set(o.to); o.done&&o.done(); return; } o.set(x); raf=requestAnimationFrame(step); }
    raf=requestAnimationFrame(step); return {stop(){ dead=true; cancelAnimationFrame(raf); }}; }
  function haptic(p){ if(mode()==='reduced') return; try{ navigator.vibrate && navigator.vibrate(p); }catch(e){} M.lastHaptic=p; }
  function vars(){ const m=mode(), de=document.documentElement; if(de.dataset.motion===m && de.dataset.slow===String(slow())) return; de.dataset.motion=m; de.dataset.slow=String(slow());
    const set=(n,t)=>{ de.style.setProperty('--'+n, t?t.easing:'linear'); de.style.setProperty('--'+n+'-d', (t?t.ms*slow():0)+'ms'); };
    set('sp-fast',tok('spatialFast')); set('sp',tok('spatial')); set('sp-slow',tok('spatialSlow')); set('fx-fast',tok('effectsFast')); set('fx',tok('effects')); set('fx-slow',tok('effectsSlow')); }

  /* ---------- render hooks ---------- */
  function before(opts){ vars(); const it=M.intent; const snap={it, rects:new Map(), times:new Map()};
    if(it && it.flip) qa('[data-k]').forEach(el=>{ const r=el.getBoundingClientRect(); if(r.height||r.width) snap.rects.set(el.dataset.k,{r,el}); });
    qa('.act[data-id] .act-time .s').forEach(el=>snap.times.set(el.closest('.act').dataset.id, el.textContent));
    snap.sheet=q('#app .sheet:not(.full)'); snap.sheetK=snap.sheet&&snap.sheet.dataset.sk; snap.scrim=q('#app .scrim:not(.for-full)'); snap.pop=q('#app .pop'); snap.toast=q('#app .toast'); snap.toastT=snap.toast&&snap.toast.textContent;
    const ed=q('#app .sheet.full'); if(ed){ snap.ed=ed; snap.edHost=innerWidth>=900 ? ed.closest('.svc-side') : ed; snap.edScrim=q('#app .scrim.for-full'); const ti=q('[data-fid=f-title]',ed); if(ti) snap.edTitle={r:ti.getBoundingClientRect(), v:ti.value}; }
    const tb=q('.tabbar .tab[aria-current=page]'); if(tb) snap.tabX=tb.getBoundingClientRect().left; const rt=q('.rail .tab[aria-current=page]'); if(rt) snap.railY=rt.getBoundingClientRect().top;
    const sc=q('#syncchip'); snap.sync=sc?sc.className+'|'+sc.textContent:null;
    if(it && it.type==='route') snap.ghost=makeGhost();
    return snap; }
  function after(snap, opts){ const it=snap.it; M.intent=null; vars();
    overlaysAfter(snap, it);
    if(it && it.type==='route') routeAfter(snap, it); else { if(it && it.flip) flipAfter(snap, it); timesAfter(snap, it); if(it) extras(it); }
    tabAfter(snap); syncAfter(snap.sync);
    if(M.onAfter) M.onAfter(it); }

  /* ---------- keyed FLIP: rows keep their identity across a re-render ---------- */
  function ghostLayer(){ let g=q('#ghosts'); if(!g){ g=document.createElement('div'); g.id='ghosts'; g.setAttribute('aria-hidden','true'); g.inert=true; (q('.main')||document.body).appendChild(g); } else if(!g.isConnected||g.parentElement!==(q('.main')||document.body)) (q('.main')||document.body).appendChild(g); return g; }
  function near(r){ return r.bottom>-300 && r.top<innerHeight+300; }
  function flipAfter(snap, it){ const seen=new Set(), abs=new Map(), name=it.spring||'spatial';
    qa('[data-k]').forEach(el=>{ const k=el.dataset.k; seen.add(k); const o=snap.rects.get(k), r=el.getBoundingClientRect(); const par=el.parentElement.closest('[data-k]');
      if(!o){ if(par && !snap.rects.has(par.dataset.k)) return; if(near(r)) enter(el, it, r); return; }
      let dy=o.r.top-r.top, dx=o.r.left-r.left; abs.set(el,[dx,dy]); if(par && abs.has(par)){ const p=abs.get(par); dx-=p[0]; dy-=p[1]; }
      if((Math.abs(dy)>.5||Math.abs(dx)>.5) && (near(r)||near(o.r))){ el.classList.add('flipping'); const a=anim(el,[{translate:dx+'px '+dy+'px'},{translate:'0 0'}],name); a.finished.then(()=>el.classList.remove('flipping'),()=>el.classList.remove('flipping')); } });
    snap.rects.forEach((o,k)=>{ if(seen.has(k)||!near(o.r)) return; const par=o.el.parentElement&&o.el.parentElement.closest('[data-k]'); if(par && !seen.has(par.dataset.k)) return; leave(o, it); }); }
  function enter(el, it, r){ if(it.type==='dupAct' && el.dataset.k==='a:'+it.id){ anim(el,[{translate:'0 '+(-r.height)+'px'},{translate:'0 0'}],'spatial'); anim(el,[{opacity:.4},{opacity:1}],'effects'); return; }
    anim(el,[{scale:.96},{scale:1}],'spatialFast',{delay:40}); anim(el,[{opacity:0},{opacity:1}],'effects',{delay:40}); }
  function leave(o, it){ const p=o.el.parentElement; const w=document.createElement(p&&/^(UL|OL)$/.test(p.tagName)?'ul':'div'); if(p) w.className=p.className; w.classList.add('ghost-w');
    w.style.cssText='position:fixed;margin:0;border:0;left:'+o.r.left+'px;top:'+o.r.top+'px;width:'+o.r.width+'px;height:'+o.r.height+'px;overflow:hidden;pointer-events:none'; o.el.classList.remove('flash','flipping'); w.appendChild(o.el); ghostLayer().appendChild(w);
    anim(w,[{scale:1},{scale:.96}],'spatialFast',{fill:'both'}); const a=anim(w,[{opacity:1},{opacity:0}],'effects',{fill:'both'}); a.finished.then(()=>w.remove(),()=>w.remove()); if(a.none) w.remove(); }
  function timesAfter(snap, it){ let n=0; qa('.act[data-id] .act-time .s').forEach(el=>{ const id=el.closest('.act').dataset.id, old=snap.times.get(id); if(old===undefined||old===el.textContent) return;
      if(it && it.type!=='remote'){ const d=Math.min(n++,10)*28; anim(el,[{translate:'0 9px'},{translate:'0 0'}],'spatialFast',{delay:d}); anim(el,[{opacity:.15},{opacity:1}],'effects',{delay:d}); }
      else anim(el,[{opacity:.3},{opacity:1}],'effectsSlow'); }); }
  function extras(it){ const t=it.type;
    if(t==='toggle'||t==='disc'){ const host=t==='toggle'?q('.act[data-id="'+it.id+'"]'):q('.disc'); const ch=host&&q('.chev',host); if(ch){ const open=host.dataset.open==='true'; anim(ch,[{rotate:open?'-180deg':'180deg'},{rotate:'0deg'}],'spatialFast'); } }
    if(t==='lens'){ anim(q('.lens-fab b'),[{translate:'0 8px'},{translate:'0 0'}],'spatialFast'); anim(q('.lens-fab b'),[{opacity:0},{opacity:1}],'effects'); qa('.act-lens').forEach(el=>anim(el,[{opacity:0},{opacity:1}],'effects',{delay:60})); }
    if(t==='state'){ qa('.main > .page, .ws > :not(.svc-top)').forEach(el=>anim(el,[{opacity:0},{opacity:1}],'effects')); }
    if(t==='mode'||t==='livePick'){ qa('.ws > :not(.svc-top)').forEach(el=>{ anim(el,[{translate:'0 10px'},{translate:'0 0'}],'spatialFast'); anim(el,[{opacity:0},{opacity:1}],'effects'); }); }
    if(t==='liveEdit'||t==='sort'||t==='sortDone'){ qa('.ws-bar > *').forEach((el,i)=>anim(el,[{opacity:0},{opacity:1}],'effects',{delay:i*20})); }
    if(t==='loaded'){ qa('.rows > li, .tl > li, .next').slice(0,10).forEach((el,i)=>{ anim(el,[{translate:'0 12px'},{translate:'0 0'}],'spatialFast',{delay:i*24}); anim(el,[{opacity:0},{opacity:1}],'effects',{delay:i*24}); }); }
    if(t==='cal'){ const c=q('.only-mob .cal')||q('.cal'); qa('.cal').forEach(c=>{ anim(c,[{translate:(it.dir*24)+'px 0'},{translate:'0 0'}],'spatialFast'); anim(c,[{opacity:0},{opacity:1}],'effects'); }); }
    if(t==='calDay'){ qa('.cal .day[aria-pressed=true]').forEach(d=>anim(d,[{scale:.8},{scale:1}],'spatialFast')); }
    if(t==='net'){ qa('.strip').forEach(s=>{ anim(s,[{clipPath:'inset(0 0 100% 0)'},{clipPath:'inset(0 0 0 0)'}],'spatialFast'); }); }
    if(t==='accept'){ const li=q('[data-k="r:'+it.id+'"]'); if(li){ const w=document.createElement('div'); w.className='wash'; w.setAttribute('aria-hidden','true'); w.innerHTML=icon('check','ic-l')+'<span>Accepting</span>'; li.style.overflow='hidden'; li.style.position='relative'; li.appendChild(w);
        anim(q('.ic',w),[{scale:.5},{scale:1}],'spatialFast'); const a=anim(w,[{translate:'0 0'},{translate:'101% 0'}],'exit',{delay:360, fill:'both'}); a.finished.then(()=>w.remove(),()=>w.remove()); if(a.none) w.remove(); } }
    if(t==='resp' && it.ok){ qa('[data-k="r:'+it.id+'"] .tag .ic, .next .tag.ok .ic').forEach(el=>anim(el,[{scale:.4},{scale:1}],'spatialFast')); }
    if(t==='declineErr'){ const el=q('.reasons'); if(el && tok('spatialFast')) el.animate([{translate:'0 0'},{translate:'-6px 0'},{translate:'5px 0'},{translate:'-3px 0'},{translate:'0 0'}],{duration:280*slow(),easing:'ease-out'}); }
    if(t==='doneEdit' && it.changed){ const row=q('.act[data-id="'+it.aid+'"] .sw-c'); if(row) anim(row,[{backgroundColor:'var(--sunk)'},{backgroundColor:'var(--bg)'}],'effectsSlow',{delay:260}); } }

  /* ---------- sheets, dialogs, popovers, editor, toast ---------- */
  function out(el, kind){ if(!el) return; el.inert=true; el.setAttribute('aria-hidden','true'); el.classList.add('ghost'); el.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id')); document.body.appendChild(el); let a;
    if(kind==='sheet'){ if(innerWidth<600){ a=anim(el,[{translate:'0 0'},{translate:'0 105%'}],'exit',{fill:'both'}); if(mode()==='reduced') a=anim(el,[{opacity:1},{opacity:0}],'effects',{fill:'both'}); } else { anim(el,[{scale:1},{scale:.96}],'spatialFast',{fill:'both'}); a=anim(el,[{opacity:1},{opacity:0}],'effectsFast',{fill:'both'}); } }
    else if(kind==='pop'){ anim(el,[{scale:1},{scale:.94}],'spatialFast',{fill:'both'}); a=anim(el,[{opacity:1},{opacity:0}],'effectsFast',{fill:'both'}); }
    else if(kind==='side'){ a=mode()==='reduced' ? anim(el,[{opacity:1},{opacity:0}],'effects',{fill:'both'}) : anim(el,[{translate:'0 0'},{translate:'105% 0'}],'exit',{fill:'both'}); }
    else if(kind==='toast'){ anim(el,[{translate:'0 0'},{translate:'0 12px'}],'spatialFast',{fill:'both'}); a=anim(el,[{opacity:1},{opacity:0}],'effectsFast',{fill:'both'}); }
    else a=anim(el,[{opacity:1},{opacity:0}],'effects',{fill:'both'});
    const kill=()=>el.remove(); a.finished.then(kill,kill); if(a.none) kill(); }
  function sheetIn(sh, sc){ if(sc) anim(sc,[{opacity:0},{opacity:1}],'effects');
    if(innerWidth<600){ anim(sh,[{translate:'0 100%'},{translate:'0 0'}],'spatial'); if(mode()==='reduced') anim(sh,[{opacity:0},{opacity:1}],'effects'); }
    else { anim(sh,[{scale:.92},{scale:1}],'spatialFast'); anim(sh,[{opacity:0},{opacity:1}],'effectsFast'); } }
  function popIn(p){ const P=S.pop||{}; let origin='bottom center'; if(p.hasAttribute('data-anchor') && P.rect) origin=(p.getBoundingClientRect().top<P.rect.top?'bottom':'top')+' '+(P.align==='left'?'left':'right'); p.style.transformOrigin=origin;
    anim(p,[{scale:.86},{scale:1}],'spatialFast'); anim(p,[{opacity:0},{opacity:1}],'effectsFast'); qa('.opt',p).slice(0,8).forEach((o,i)=>{ anim(o,[{translate:'0 6px'},{translate:'0 0'}],'spatialFast',{delay:20+i*16}); anim(o,[{opacity:0},{opacity:1}],'effects',{delay:20+i*16}); }); }
  function insetFor(box, r){ const t=Math.max(0,r.top-box.top), l=Math.max(0,r.left-box.left), rt=Math.max(0,box.right-r.right), b=Math.max(0,box.bottom-r.bottom); return 'inset('+t+'px '+rt+'px '+b+'px '+l+'px round 12px)'; }
  const FULL='inset(0px 0px 0px 0px round 0px)';
  function fly(text, from, to, cls, then){ const f=document.createElement('span'); f.className='fly '+(cls||''); f.textContent=text; f.style.left=to.left+'px'; f.style.top=to.top+'px'; f.style.maxWidth=Math.max(from.width,to.width)+'px'; document.body.appendChild(f);
    const a=anim(f,[{translate:(from.left-to.left)+'px '+(from.top-to.top)+'px'},{translate:'0 0'}],'spatial'); const end=()=>{ then&&then(); const b=anim(f,[{opacity:1},{opacity:0}],'effectsFast',{fill:'both'}); b.finished.then(()=>f.remove(),()=>f.remove()); if(b.none) f.remove(); }; a.finished.then(end,end); if(a.none) end(); }
  function edIn(ed){ const w=innerWidth; const row=q('.act[data-id="'+S.edit+'"]');
    if(w<600){ const r=row?row.getBoundingClientRect():null; if(r && near(r) && mode()!=='reduced'){ const box={top:0,left:0,right:innerWidth,bottom:innerHeight};
        anim(ed,[{clipPath:insetFor(box,r)},{clipPath:FULL}],'spatial'); [...ed.children].forEach(c=>anim(c,[{opacity:0},{opacity:1}],'effects',{delay:70}));
        const ts=q('.act-title > span:last-child',row), ti=q('[data-fid=f-title]',ed); if(ts && ti && ti.value){ const fr=ts.getBoundingClientRect(), ir=ti.getBoundingClientRect(); ti.style.color='transparent'; fly(ti.value, fr, {left:ir.left+13, top:ir.top+(ir.height-22)/2, width:ir.width-26}, 'fly-title', ()=>{ ti.style.color=''; }); } }
      else anim(ed,[{opacity:0},{opacity:1}],'effects'); return; }
    if(w<1180){ const host=w>=900?ed.closest('.svc-side'):ed; anim(host,[{translate:'100% 0'},{translate:'0 0'}],'spatial'); if(mode()==='reduced') anim(host,[{opacity:0},{opacity:1}],'effects'); const sc=q('.scrim.for-full'); if(sc) anim(sc,[{opacity:0},{opacity:1}],'effects'); return; }
    anim(ed,[{translate:'0 12px'},{translate:'0 0'}],'spatialFast'); anim(ed,[{opacity:0},{opacity:1}],'effects'); }
  function edOut(snap, it){ const w=innerWidth, host=snap.edHost; if(!host) return; if(snap.edScrim) out(snap.edScrim,'fade');
    if(w>=1180){ const c=q('.svc-side.is-ctx'); if(c) anim(c,[{opacity:0},{opacity:1}],'effects'); return; }
    if(w>=600) return out(host,'side');
    const row=it&&it.aid?q('.act[data-id="'+it.aid+'"]'):null; const r=row?row.getBoundingClientRect():null;
    if(!r || !near(r) || mode()==='reduced'){ return out(host,'fade'); }
    host.inert=true; host.setAttribute('aria-hidden','true'); host.classList.add('ghost'); host.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id')); document.body.appendChild(host);
    const box={top:0,left:0,right:innerWidth,bottom:innerHeight}; [...host.children].forEach(c=>anim(c,[{opacity:1},{opacity:0}],'effectsFast',{fill:'both'}));
    const a=anim(host,[{clipPath:FULL},{clipPath:insetFor(box,r)}],'spatial',{fill:'both'}); const kill=()=>host.remove(); a.finished.then(kill,kill);
    anim(host,[{opacity:1},{opacity:0}],'effects',{delay:180, fill:'both'});
    const ts=q('.act-title > span:last-child',row); if(ts && snap.edTitle && snap.edTitle.v){ const ir=snap.edTitle.r, fr=ts.getBoundingClientRect(); ts.style.visibility='hidden'; fly(ts.textContent, {left:ir.left+13, top:ir.top+(ir.height-22)/2, width:ir.width}, {left:fr.left, top:fr.top, width:fr.width}, 'fly-title', ()=>{ ts.style.visibility=''; }); } }
  function overlaysAfter(snap, it){ const sh=q('#app .sheet:not(.full)'), sc=q('#app .scrim:not(.for-full)');
    if(sh){ if(!snap.sheet) sheetIn(sh, sc); else if(snap.sheetK!==sh.dataset.sk) [...sh.children].forEach(c=>anim(c,[{opacity:0},{opacity:1}],'effects')); }
    else if(snap.sheet){ if(M.skipSheetGhost){ M.skipSheetGhost=false; } else { out(snap.sheet,'sheet'); out(snap.scrim,'fade'); } }
    const p=q('#app .pop'); if(p && !snap.pop) popIn(p); else if(!p && snap.pop) out(snap.pop,'pop');
    const ed=q('#app .sheet.full'); if(ed && !snap.ed) edIn(ed); else if(!ed && snap.ed) edOut(snap, it);
    const t=q('#app .toast'); if(t && (!snap.toast || snap.toastT!==t.textContent)){ anim(t,[{translate:'0 20px'},{translate:'0 0'}],'spatialFast'); anim(t,[{scale:.96},{scale:1}],'spatialFast'); anim(t,[{opacity:0},{opacity:1}],'effectsFast'); } else if(!t && snap.toast) out(snap.toast,'toast'); }
  function toastOut(t){ out(t,'toast'); }

  /* ---------- screen transitions ---------- */
  function makeGhost(){ const main=q('.main')||q('.signin'); if(!main) return null; const r=main.getBoundingClientRect(); const st0=q('.svc-top',main), sr=st0?st0.getBoundingClientRect():null;
    const g=document.createElement('div'); g.className='route-ghost'; g.inert=true; g.setAttribute('aria-hidden','true'); const inner=main.cloneNode(true); inner.removeAttribute('id'); inner.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id')); inner.querySelectorAll('.lens-fab,.kb-layer,#ghosts,.route-ghost').forEach(n=>n.remove());
    inner.classList.add('ghost-main'); inner.style.cssText='position:absolute;left:'+r.left+'px;top:'+r.top+'px;width:'+r.width+'px;margin:0'; g.appendChild(inner); g._sr=sr; g._signin=main.classList.contains('signin'); return g; }
  const HEADS=':scope > .top, :scope > .ws > .svc-top', BODIES=':scope > .page, :scope > .ws > :not(.svc-top), :scope > .strip';
  function routeAfter(snap, it){ const g=snap.ghost, main=q('.main'); let kind=it.kind||'fade';
    if(M.restoreY!=null){ window.scrollTo(0, M.restoreY); M.restoreY=null; }
    if(g){ document.body.appendChild(g); const inner=g.firstElementChild; const st=q('.svc-top',inner); if(st && g._sr){ st.style.position='relative'; const d=g._sr.top-st.getBoundingClientRect().top; st.style.translate='0 '+d+'px'; } }
    const done=()=>{ g&&g.remove(); main&&main.classList.remove('lifting'); const w0=main&&q('.ws',main); if(w0) w0.style.background=''; }; let last=NONE;
    if(!main){ if(g){ last=anim(g,[{opacity:1},{opacity:0}],'effects',{fill:'both'}); last.finished.then(done,done); if(last.none) done(); } anim(q('.signin'),[{opacity:0},{opacity:1}],'effects'); return; }
    const nh=qa(HEADS,main), nb=qa(BODIES,main), inner=g&&g.firstElementChild, gh=inner?qa(HEADS,inner):[], gb=inner?qa(BODIES,inner):[];
    const fab=q('.lens-fab',main); if(fab){ anim(fab,[{scale:.6},{scale:1}],'spatialFast',{delay:140}); anim(fab,[{opacity:0},{opacity:1}],'effects',{delay:140}); }
    if(kind==='enter'){ if(g){ anim(g,[{scale:1},{scale:1.04}],'spatialSlow',{fill:'both'}); last=anim(g,[{opacity:1},{opacity:0}],'effectsSlow',{fill:'both'}); }
      nh.forEach(h=>anim(h,[{opacity:0},{opacity:1}],'effectsSlow',{delay:80})); qa('.sec, .panel.only-mob',main).forEach((s,i)=>{ anim(s,[{translate:'0 28px'},{translate:'0 0'}],'spatial',{delay:90+i*50}); anim(s,[{opacity:0},{opacity:1}],'effects',{delay:90+i*50}); });
      anim(q('.tabbar'),[{translate:'0 100%'},{translate:'0 0'}],'spatial',{delay:120}); const rail=q('.rail'); if(rail&&rail.offsetWidth){ anim(rail,[{translate:'-24px 0'},{translate:'0 0'}],'spatial'); anim(rail,[{opacity:0},{opacity:1}],'effects'); } }
    let popR=null; if(kind==='pop'){ const a=q('a.row-link[href="#/service/'+it.fromId+'"]',main); const r=a&&a.getBoundingClientRect(); if(inner && r && r.top>0 && r.bottom<innerHeight && mode()!=='reduced') popR=r; else kind='back'; }
    if(kind==='push' && !(it.rect && mode()!=='reduced')) kind='fwd';
    if(kind==='enter'){}
    else if(kind==='tab'||kind==='back'||kind==='fwd'){ const d=kind==='back'?-1:kind==='fwd'?1:it.dir||1; gh.forEach(h=>{ h.style.background='transparent'; h.style.borderColor='transparent'; [...h.children].forEach(c=>anim(c,[{opacity:1},{opacity:0}],'effectsFast',{fill:'both'})); });
      gb.forEach(b=>{ anim(b,[{translate:'0 0'},{translate:(-d*28)+'px 0'}],'spatialFast',{fill:'both'}); last=anim(b,[{opacity:1},{opacity:0}],'effectsFast',{fill:'both'}); });
      nh.forEach(h=>[...h.children].forEach(c=>anim(c,[{opacity:0},{opacity:1}],'effects',{delay:70}))); nb.forEach(b=>{ anim(b,[{translate:(d*28)+'px 0'},{translate:'0 0'}],'spatialFast'); anim(b,[{opacity:0},{opacity:1}],'effects',{delay:70}); }); }
    else if(kind==='push'){ const ws=q('.ws',main)||main.firstElementChild; const box=ws.getBoundingClientRect(); if(g) g.style.zIndex='0'; main.classList.add('lifting'); ws.style.background='var(--bg)'; ws.style.minHeight='100dvh'; 
      last=anim(ws,[{clipPath:insetFor(box,it.rect)},{clipPath:'inset(0px 0px 0px 0px round 0px)'}],'spatial'); [...ws.children].forEach(c=>anim(c,[{opacity:0},{opacity:1}],'effects',{delay:60})); if(g) anim(g,[{opacity:1},{opacity:.35}],'effectsSlow',{fill:'both'}); }
    else if(kind==='pop'){ const r=popR; { const box=inner.getBoundingClientRect(); g.style.zIndex='25'; inner.style.background='var(--bg)'; last=anim(inner,[{clipPath:'inset(0px 0px '+Math.max(0,box.bottom-innerHeight)+'px 0px round 0px)'},{clipPath:insetFor(box,r)}],'spatial',{fill:'both'}); anim(g,[{opacity:1},{opacity:0}],'effects',{delay:170, fill:'both'}); nb.forEach(b=>anim(b,[{opacity:.5},{opacity:1}],'effects')); } }
    else { if(g) last=anim(g,[{opacity:1},{opacity:0}],'effectsFast',{fill:'both'}); nb.concat(nh).forEach(b=>anim(b,[{opacity:0},{opacity:1}],'effects',{delay:30})); nb.forEach(b=>anim(b,[{translate:'0 8px'},{translate:'0 0'}],'spatialFast',{delay:30})); }
    last.finished.then(done,done); if(last.none) done(); setTimeout(done, 1400*slow()); }
  function tabAfter(snap){ const tb=q('.tabbar .tab[aria-current=page]'); if(tb && snap.tabX!=null){ const dx=snap.tabX-tb.getBoundingClientRect().left; if(Math.abs(dx)>1){ anim(tb,[{translate:dx+'px 0'},{translate:'0 0'}],'spatialFast',{pseudo:'::before'}); anim(q('.ic',tb),[{scale:.8},{scale:1}],'spatialFast'); } }
    const rt=q('.rail .tab[aria-current=page]'); if(rt && snap.railY!=null && rt.offsetHeight){ const dy=snap.railY-rt.getBoundingClientRect().top; if(Math.abs(dy)>1) anim(rt,[{translate:'0 '+dy+'px'},{translate:'0 0'}],'spatialFast',{pseudo:'::before'}); } }
  function syncAfter(prev){ const sc=q('#syncchip'); if(!sc) return; const now=sc.className+'|'+sc.textContent; if(prev===null||prev===undefined||prev===now) return;
    anim(sc,[{translate:'0 5px'},{translate:'0 0'}],'spatialFast'); anim(sc,[{opacity:.2},{opacity:1}],'effects'); if(/Saved/.test(sc.textContent) && /Saving/.test(prev)) anim(q('.ic',sc),[{scale:.3},{scale:1}],'spatialFast'); }

  /* ---------- holding re-renders while a finger is down or a row is open ---------- */
  const held=[]; function busy(){ return !!(M.dragging||M.swiping||M.swipeOpen); }
  function defer(fn){ if(busy()){ held.push(fn); return true; } fn(); return false; }
  function release(){ if(busy()) return; const h=held.splice(0); h.forEach(fn=>{ try{ fn(); }catch(e){ console.error(e); } }); }
  return {SPR, sim, mode, tok, anim, springTo, haptic, vars, before, after, syncAfter, toastOut, busy, defer, release, q, qa, intent:null, near, insetFor};
})();

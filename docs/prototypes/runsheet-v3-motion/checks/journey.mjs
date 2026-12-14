
// Motion and gestures journeys. Run: ego-browser nodejs < journey.mjs   (prototype served on 127.0.0.1:4177)
// Gestures are driven with real pointer input (mouse under 900 wide behaves like a finger in this prototype).
const task = await taskSpace("runsheet motion design");
const page = task.page("p1");
await page.cdp("Network.enable", {}); await page.cdp("Network.setCacheDisabled", {cacheDisabled:true}); await page.cdp("Emulation.setFocusEmulationEnabled", {enabled:true});
const B="http://127.0.0.1:4177/index.html"; const w=ms=>page.waitForTimeout(ms);
const ev=async s=>JSON.parse(await page.evaluate('JSON.stringify((()=>{'+s+'})())'));
const open=async(wd,h,u)=>{ await page.cdp("Emulation.setDeviceMetricsOverride",{width:wd,height:h,deviceScaleFactor:1,mobile:wd<800}); await page.goto("about:blank"); await page.goto(B+u); await w(600); };
const mouse=async(type,x,y)=>page.cdp("Input.dispatchMouseEvent",{type,x,y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
const drag=async(x0,y0,x1,y1,steps)=>{ await mouse('mousePressed',x0,y0); for(let i=1;i<=steps;i++){ await mouse('mouseMoved',x0+(x1-x0)*i/steps,y0+(y1-y0)*i/steps); await w(16); } await mouse('mouseReleased',x1,y1); };
const res=[]; const ok=(n,c,d)=>res.push((c?'PASS ':'FAIL ')+n+(d!==undefined?' ['+JSON.stringify(d)+']':''));
const rc=async sel=>ev("const r=document.querySelector('"+sel+"').getBoundingClientRect(); return {x:r.left,y:r.top,w:r.width,h:r.height}");
const A4="document.querySelector('.act[data-id=a4]')", R2="document.querySelector('[data-id=r2]')";
// ---- activity swipes (planner, upcoming service)
await open(390,844,'?hint=off&role=both#/service/sun9b');
let r=await rc('.act[data-id=a4] .act-h');
await drag(r.x+150,r.y+30,r.x+260,r.y+32,8); await w(700);
let s=await ev("const li="+A4+"; return {open:li.dataset.swOpen,x:Math.round(li._x),edit:S.edit,inert:li.querySelector('.sw-l').inert}");
ok('M1 swipe right reveals Edit and does not run it', s.open==='r'&&s.x===88&&!s.edit&&!s.inert, s);
await mouse('mousePressed',r.x+200,r.y+30); await mouse('mouseReleased',r.x+200,r.y+30); await w(700);
s=await ev("const li="+A4+"; return {open:li.dataset.swOpen||null,x:Math.round(li._x||0),exp:S.open.has('a4')}"); ok('M2 a tap on the open row dismisses it and changes nothing', !s.open&&s.x===0&&!s.exp, s);
await drag(r.x+30,r.y+30,r.x+388,r.y+30,12); await w(700);
s=await ev("const li="+A4+"; return {open:li.dataset.swOpen,x:Math.round(li._x||0),edit:S.edit}"); ok('M3 a full swipe right never opens the editor', s.open==='r'&&s.x===88&&!s.edit, s);
await ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); return 1"); await w(600);
s=await ev("const li="+A4+"; return {open:li.dataset.swOpen||null,x:Math.round(li._x||0)}"); ok('M4 Escape dismisses', !s.open&&s.x===0, s);
await drag(r.x+360,r.y+30,r.x+10,r.y+28,12); await w(700);
s=await ev("const li="+A4+"; return {open:li.dataset.swOpen,x:Math.round(li._x||0),n:plan('sun9b').length,sheet:S.sheet}"); ok('M5 a full swipe left reveals Duplicate and Delete and runs neither', s.open==='l'&&s.x===-160&&s.n===13&&!s.sheet, s);
let b=await rc('.act[data-id=a4] .sw-del'); await mouse('mousePressed',b.x+20,b.y+20); await mouse('mouseReleased',b.x+20,b.y+20); await w(700);
s=await ev("return {sheet:S.sheet,n:plan('sun9b').length}"); ok('M6 Delete asks for confirmation', s.sheet==='delAct:a4'&&s.n===13, s);
await ev("A.delActGo('a4'); return 1"); await w(900); s=await ev("return {n:plan('sun9b').length, undo:/Undo/.test((document.querySelector('.toast')||{}).textContent||''), ghosts:document.querySelectorAll('.ghost,.ghost-w').length}"); ok('M7 confirmed delete removes the row and offers Undo', s.n===12&&s.undo&&s.ghosts===0, s);
await ev("A.undoDel(); return 1"); await w(700); s=await ev("return {n:plan('sun9b').length, at:plan('sun9b').findIndex(a=>a.id==='a4')}"); ok('M8 Undo restores it in place', s.n===13&&s.at===3, s);
await ev("A.dupAct('a4'); return 1"); await w(800); s=await ev("return {n:plan('sun9b').length, t:plan('sun9b')[4].title}"); ok('M9 Duplicate adds a copy below', s.n===14&&/copy/.test(s.t), s);
r=await rc('.act[data-id=a3] .act-h'); await drag(r.x+150,r.y+20,r.x+156,r.y+140,8); await w(400);
s=await ev("const li=document.querySelector('.act[data-id=a3]'); return {open:li.dataset.swOpen||null,x:Math.round(li._x||0),sort:!!S.sort}"); ok('M10 a vertical drag neither swipes nor reorders', !s.open&&s.x===0&&!s.sort, s);
await ev("window.scrollTo(0,0); return 1"); await w(200); r=await rc('.act[data-id=a3] .act-h'); await mouse('mousePressed',r.x+150,r.y+20); await w(60); await mouse('mouseReleased',r.x+150,r.y+20); await w(700);
s=await ev("return {exp:S.open.has('a3'), body:!!document.querySelector('.act[data-id=a3] .act-b')}"); ok('M11 a tap still expands the activity', s.exp&&s.body, s);
// ---- reordering
await open(390,844,'?hint=off&role=both#/service/sun9b');
r=await rc('.act[data-id=a7] .act-h'); const o0=await ev("return plan('sun9b').map(a=>a.id).join(',')");
await mouse('mousePressed',r.x+150,r.y+24); await w(560);
s=await ev("return {sort:!!S.sort, cls:document.querySelector('.tl').className, lifted:!!document.querySelector('.act.lifted'), bar:(document.querySelector('.ws-bar')||{}).dataset.state, cz:document.querySelector('.svc-top').classList.contains('cancel-zone')}");
ok('M12 a long press enters reordering and lifts the row', s.sort&&/sorting/.test(s.cls)&&s.lifted&&s.bar==='sort'&&s.cz, s);
let r2=await rc('.act[data-id=a7]'); for(let i=1;i<=10;i++){ await mouse('mouseMoved',r2.x+150,r2.y+24-i*13); await w(20); } await w(200);
s=await ev("return {to:G.p&&G.p.to, from:G.p&&G.p.from, chg:document.querySelectorAll('.act.t-chg').length, was:document.querySelector('.act[data-id=a7] .act-was').textContent, order:plan('sun9b').map(a=>a.id).join(',')}");
ok('M13 dragging previews new start times without changing the plan', s.to<s.from&&s.chg>=2&&/Was/.test(s.was)&&s.order===o0, s);
await mouse('mouseReleased',r2.x+150,r2.y+24-130); await w(900);
s=await ev("return {order:plan('sun9b').map(a=>a.id).join(','), sort:!!S.sort, stack:S.sort&&S.sort.stack.length, lifted:!!document.querySelector('.act.lifted,.act.settling'), sync:S.sync}");
ok('M14 the drop commits the order, durations kept, sync starts; still reordering', s.order!==o0&&s.sort&&s.stack===1&&!s.lifted&&s.sync!=='synced', s); const o1=s.order;
r2=await rc('.act[data-id=a2] .grip-z'); await mouse('mousePressed',r2.x+30,r2.y+20); await w(50); for(let i=1;i<=8;i++){ await mouse('mouseMoved',r2.x+30,r2.y+20-i*((r2.y-30)/8)); await w(20); } await w(150);
s=await ev("return {hot:document.querySelector('.svc-top').classList.contains('hot'), drag:!!(G.p&&G.p.kind==='drag')}"); await mouse('mouseReleased',r2.x+30,30); await w(800);
let s2=await ev("return {order:plan('sun9b').map(a=>a.id).join(','), stack:S.sort.stack.length}"); ok('M15 releasing on the header cancels the move', s.hot&&s.drag&&s2.order===o1&&s2.stack===1, [s,s2.stack]);
await ev("A.sortUndo(); return 1"); await w(700); s=await ev("return {order:plan('sun9b').map(a=>a.id).join(',')}"); ok('M16 Undo restores the previous order', s.order===o0, s);
await ev("A.sortSel('a5'); return 1"); await w(200); await ev("document.querySelector('[data-fid=act-a5]').focus(); document.querySelector('[data-fid=act-a5]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true})); return 1"); await w(700);
s=await ev("return {i:plan('sun9b').findIndex(a=>a.id==='a5'), focus:document.activeElement.dataset.fid, say:S.say}"); ok('M17 keyboard: select, arrow key moves, focus stays, change announced', s.i===5&&s.focus==='act-a5'&&/moved to position 6/.test(s.say), s);
await ev("A.sortDone(); return 1"); await w(800); s=await ev("return {sort:S.sort, sw:document.querySelectorAll('.act.sw').length, cls:document.querySelector('.tl').className.trim()}"); ok('M18 Done leaves reordering', !s.sort&&s.sw>5&&s.cls==='tl', s);
await ev("A.lens('audio'); A.sortStart('a2'); A.sortStep('1'); return 1"); await w(700); s=await ev("return {quiet:document.querySelectorAll('.tl.sorting .act.quiet').length, i:plan('sun9b').findIndex(a=>a.id==='a2'), lens:S.lens}"); ok('M19 reordering in a team view moves the real order, muted rows included', s.quiet>=1&&s.i===2&&s.lens==='audio', s);
// remote change held while reordering
await open(390,844,'?hint=off&role=both&clock=before&do=sortStart:a11;remoteMove#/service/sun9'); await w(400);
s=await ev("return {held:S.held.length, shown:!document.querySelector('.srt-held').hidden, order:plan('sun9').map(a=>a.id).join(',')}"); await ev("A.sortDone(); return 1"); await w(900);
s2=await ev("return {held:S.held.length, i10:plan('sun9').findIndex(a=>a.id==='a10'), i9:plan('sun9').findIndex(a=>a.id==='a9'), toast:(document.querySelector('.toast')||{}).textContent}");
ok('M20 a remote move waits while reordering and lands after Done', s.held===1&&s.shown&&s2.held===0&&s2.i10<s2.i9&&/Hannah/.test(s2.toast), [s,s2]);
// offline and failure
await open(390,844,'?hint=off&role=both&net=offline&do=sortStart:a9;sortStep:-1;sortDone#/service/sun9b'); await w(700);
s=await ev("return {chip:document.querySelector('#syncchip').textContent, q:S.queue.length, mark:!!document.querySelector('.act[data-id=a9] .fstate.local')}"); ok('M21 offline reorder is queued and says so', /Offline/.test(s.chip)&&s.q===1&&s.mark, s);
await open(390,844,'?hint=off&role=both&savefail=1&do=sortStart:a9;sortStep:-1;sortDone#/service/sun9b'); await w(1700);
s=await ev("return {chip:document.querySelector('#syncchip').textContent, mark:!!document.querySelector('.act[data-id=a9] .fstate.bad')}"); ok('M22 a failed save shows Not saved with Retry, not a success state', /not saved/.test(s.chip)&&s.mark, s);
// ---- permissions and live
await open(390,844,'?hint=off&role=volunteer#/service/sun9'); s=await ev("return {sw:document.querySelectorAll('.sw,.sw-acts,.grip-z').length}"); ok('M23 volunteer: no swipe or reorder parts exist in the page', s.sw===0, s);
r=await rc('.act[data-id=a12] .act-h'); await mouse('mousePressed',r.x+150,r.y+20); await w(600); await mouse('mouseReleased',r.x+150,r.y+20); await w(300); s=await ev("return {sort:!!S.sort}"); ok('M24 volunteer: long press does nothing', !s.sort, s);
await open(390,844,'?hint=off&role=viewer#/service/sun9'); s=await ev("return {sw:document.querySelectorAll('.sw,.sw-acts,.grip-z').length}"); ok('M25 view-only: none either', s.sw===0, s);
await open(390,844,'?hint=off&role=both#/runsheet'); s=await ev("return {sw:document.querySelectorAll('.sw,.sw-acts,.grip-z').length, mode:document.documentElement.dataset.motion, re:/Reorder/.test((A.pop('more',document.querySelector('.ws-more')),document.querySelector('.pop').textContent))}"); ok('M26 planner reading a running service: no gestures, no Reorder, calm motion', s.sw===0&&s.mode==='calm'&&!s.re, s);
await ev("A.closePop(); A.liveEdit('on'); return 1"); await w(400); s=await ev("return {sw:document.querySelectorAll('.act.sw').length}"); ok('M27 with editing turned on, gestures are available', s.sw>5, s);
// ---- assignments
await open(390,844,'?hint=off&role=volunteer#/roster'); await ev("window.scrollTo(0,300); return 1"); await w(200);
r=await rc('[data-id=r2] .sw-c'); await drag(r.x+60,r.y+30,r.x+150,r.y+32,8); await w(700);
s=await ev("const li="+R2+"; return {open:li.dataset.swOpen,x:Math.round(li._x||0),st:S.asg.volunteer[1].status,resp:S.resp.r2||null}"); ok('M28 a partial right swipe reveals Accept only', s.open==='r'&&s.x===104&&s.st==='pending'&&!s.resp, s);
await ev("swClose(); return 1"); await w(500);
await mouse('mousePressed',r.x+40,r.y+30); for(let i=1;i<=10;i++){ await mouse('mouseMoved',r.x+40+i*24,r.y+30); await w(16); } await w(120); s=await ev("const li="+R2+"; return {arm:li.dataset.arm, lab:li.querySelector('.sw-l .sw-lab').textContent}");
await mouse('mouseReleased',r.x+280,r.y+30); await w(450); s2=await ev("return {resp:S.resp.r2||null, sheet:S.sheet, st:S.asg.volunteer[1].status}"); await w(1500);
let s3=await ev("return {st:S.asg.volunteer[1].status, toast:(document.querySelector('.toast')||{}).textContent, sheet:S.sheet}");
ok('M29 a full right swipe accepts at once with no dialog; pending is shown until Rock confirms', s.arm==='r'&&/Release/.test(s.lab)&&s2.resp==='sending'&&s2.st==='pending'&&!s2.sheet&&s3.st==='confirmed'&&/Rock confirmed/.test(s3.toast), [s,s2,s3]);
await ev("document.querySelector('[data-id=r4]').scrollIntoView({block:'center'}); return 1"); await w(300);
r=await rc('[data-id=r4] .sw-c'); await drag(r.x+340,r.y+30,r.x+40,r.y+30,12); await w(900);
s=await ev("return {sheet:S.sheet, st:S.asg.volunteer[3].status}"); ok('M30 a full left swipe opens the confirmation and declines nothing', s.sheet==='decline:r4'&&s.st==='pending', s);
await ev("A.declineGo('r4'); return 1"); await w(500); s=await ev("return {err:!!document.querySelector('#e-reason'), st:S.asg.volunteer[3].status, sheet:S.sheet, focus:document.activeElement.dataset.fid}"); ok('M31 declining without the required reason is refused', s.err&&s.st==='pending'&&s.sheet==='decline:r4'&&s.focus==='reason', s);
await ev("A.declineKeep('r4'); return 1"); await w(600); s=await ev("return {sheet:S.sheet, st:S.asg.volunteer[3].status, resp:S.resp.r4||null}"); ok('M32 Keep assignment leaves it unchanged', !s.sheet&&s.st==='pending'&&!s.resp, s);
await ev("A.declineAsk('r4'); S.reason='Work'; A.declineGo('r4'); return 1"); await w(1700); s=await ev("return {st:S.asg.volunteer[3].status, sheet:S.sheet}"); ok('M33 confirming with a reason declines', s.st==='declined'&&!s.sheet, s);
await open(390,844,'?hint=off&role=volunteer&net=offline#/roster'); await ev("window.scrollTo(0,300); return 1"); await w(200); r=await rc('[data-id=r2] .sw-c'); await drag(r.x+40,r.y+30,r.x+330,r.y+30,10); await w(1500);
s=await ev("return {st:S.asg.volunteer[1].status, resp:S.resp.r2||null}"); ok('M34 offline: the swipe resists and changes nothing', s.st==='pending'&&!s.resp, s);
await open(390,844,'?hint=off&role=volunteer&respfail=1#/roster'); await ev("window.scrollTo(0,300); return 1"); await w(200); r=await rc('[data-id=r2] .sw-c'); await drag(r.x+40,r.y+30,r.x+330,r.y+30,10); await w(2000);
s=await ev("return {st:S.asg.volunteer[1].status, resp:S.resp.r2, tag:document.querySelector('[data-k=\"r:r2\"] .tag').textContent}"); ok('M35 a failed response stays Needs response with Response not sent', s.st==='pending'&&s.resp==='failed'&&/not sent/.test(s.tag), s);
// ---- transitions, hints, reduced motion, desktop
await open(390,844,'?hint=off&role=both#/services'); await ev("document.querySelector('a[href=\"#/service/sun9b\"]').click(); return 1"); await w(1200); await ev("A.edit('a7'); return 1"); await w(900); await ev("A.doneEdit(); return 1"); await w(1100);
await ev("document.querySelector('a[aria-label=\"Back to Services\"]').click(); return 1"); await w(1100); await ev("location.hash='#/home'; return 1"); await w(900);
s=await ev("return {left:document.querySelectorAll('.ghost,.ghost-w,.route-ghost,.fly').length, err:window.__err, lift:document.querySelector('.main').className}"); ok('M36 open service, editor in and out, back, tab switch: nothing left behind, no errors', s.left===0&&!s.err.length&&s.lift==='main', s);
await open(390,844,'?hint=force&role=both#/service/sun9b'); await w(1900); s=await ev("return {tip:S.tip, x:Math.max(...[...document.querySelectorAll('.sw')].map(l=>Math.abs(l._x||0))), n:plan('sun9b').length, edit:S.edit}");
await w(3500); s2=await ev("return {x:Math.max(...[...document.querySelectorAll('.sw')].map(l=>Math.abs(l._x||0))), open:document.querySelectorAll('[data-sw-open]').length}"); ok('M37 first-use hint: tip shows, a row peeks and returns, nothing runs', s.tip==='act'&&s.x>20&&s.n===13&&!s.edit&&s2.x===0&&s2.open===0, [s,s2]);
await open(390,844,'?role=both#/service/sun9b'); await w(1900); s=await ev("return {tip:S.tip}"); ok('M38 the hint does not come back', !s.tip, s);
await open(390,844,'?hint=force&role=both#/runsheet'); await w(1900); s=await ev("return {tip:S.tip}"); ok('M39 no hint during a running service', !s.tip, s);
await open(390,844,'?hint=force&role=both&motion=reduced#/service/sun9b'); await w(2300); s=await ev("return {tip:S.tip, x:Math.max(...[...document.querySelectorAll('.sw')].map(l=>Math.abs(l._x||0))), mode:document.documentElement.dataset.motion, sp:M.tok('spatial'), fx:M.tok('effects').ms}"); ok('M40 reduced motion: the text tip only, no peek, no springs, fades of 100 ms', s.tip==='act'&&s.x===0&&s.mode==='reduced'&&s.sp===null&&s.fx<=100, s);
r=await rc('.act[data-id=a4] .act-h'); await drag(r.x+150,r.y+30,r.x+260,r.y+32,8); await w(300); s=await ev("const li="+A4+"; return {open:li.dataset.swOpen,x:Math.round(li._x)}"); ok('M41 reduced motion keeps the direct swipe', s.open==='r'&&s.x===88, s);
await open(1440,900,'?hint=force&role=both#/service/sun9b'); await w(1700); s=await ev("return {tip:S.tip}"); ok('M42 desktop: no touch hint', !s.tip, s);
r=await rc('.act[data-id=a4] .act-h'); await drag(r.x+150,r.y+30,r.x+300,r.y+32,8); await w(400); s=await ev("const li="+A4+"; return {open:li.dataset.swOpen||null}"); ok('M43 desktop: a mouse drag does not swipe', !s.open, s);
await ev("A.sortStart('a4'); return 1"); await w(500); r2=await rc('.act[data-id=a4] .grip-z'); await mouse('mousePressed',r2.x+30,r2.y+20); await w(40); for(let i=1;i<=8;i++){ await mouse('mouseMoved',r2.x+30,r2.y+20+i*16); await w(20); } await mouse('mouseReleased',r2.x+30,r2.y+150); await w(900);
s=await ev("return {i:plan('sun9b').findIndex(a=>a.id==='a4')}"); ok('M44 desktop: Reorder from the menu, drag by the handle with a mouse', s.i>3, s);
// contrast of new colour pairs
s=await ev("const L=c=>{const v=c.match(/\\d+/g).map(Number).map(x=>{x/=255;return x<=.03928?x/12.92:Math.pow((x+.055)/1.055,2.4)});return .2126*v[0]+.7152*v[1]+.0722*v[2]}; const cr=(a,b)=>{const x=L(a),y=L(b);return +((Math.max(x,y)+.05)/(Math.min(x,y)+.05)).toFixed(2)}; const t=(fg,bg)=>{const d=document.createElement('div'); d.style.color=fg; d.style.background=bg; document.body.appendChild(d); const c=getComputedStyle(d); const r=cr(c.color,c.backgroundColor); d.remove(); return r;}; return {edit:t('#eef3ea','var(--nav-bg)'), dup:t('#eef3ea','#485347'), del:t('#eef3ea','var(--bad)'), ok:t('#eef3ea','var(--ok)'), off:t('var(--muted)','var(--sunk)'), was:t('var(--accent-text)','var(--bg)'), wasSel:t('var(--accent-text)','var(--surface)'), wasWell:t('var(--accent-text)','var(--sunk)'), tip:t('var(--ink)','var(--sunk)'), cancel:t('#fff7f5','var(--bad)')}");
ok('M45 new colour pairs are 4.5:1 or more', Object.values(s).every(v=>v>=4.5), s);
// ---- review changes 2026-12-14: static bars, constant backgrounds, no flicker
const WATCH="window.__w={bars:new Set(),bg:new Set(),over:0,n:0}; (function loop(){ const W=window.__w; W.n++; ['.top','.svc-top > .svc-bar','.tabbar'].forEach(s=>{ const el=document.querySelector('#app '+s); if(!el||!el.offsetHeight) return; const r=el.getBoundingClientRect(), cs=getComputedStyle(el); W.bars.add(s+'|'+Math.round(r.left)+'|'+Math.round(r.top)+'|'+Math.round(r.height)+'|'+cs.opacity+'|'+getComputedStyle(el.closest('.top,.svc-top,.tabbar')).backgroundColor); el.getAnimations({subtree:true}).forEach(a=>{ if(a.playState==='running'&&a.effect&&a.effect.pseudoElement!=='::before'&&a.effect.getTiming().iterations!==Infinity) W.bars.add('ANIM '+s+' '+(a.effect.target.className||a.effect.target.tagName)); }); }); document.getAnimations().forEach(a=>{ if(a.playState!=='running'||!a.effect||!a.effect.getKeyframes) return; const p=a.transitionProperty||''; const k=a.effect.getKeyframes(); if(/background|^color$|border-color/.test(p)||k.some(f=>'backgroundColor' in f||'background' in f||'color' in f)) W.bg.add((a.effect.target.className||a.effect.target.tagName)+':'+(p||'kf')); }); W.over=Math.max(W.over, document.documentElement.scrollWidth-innerWidth); if(W.n<400) requestAnimationFrame(loop); })();";
const seen=async()=>ev("const W=window.__w; return {bars:[...W.bars], bg:[...W.bg], over:W.over, n:W.n}");
const nav=h=>"history.replaceState(null,'','"+h+"'); route();";
await open(390,844,'?hint=off&role=both#/home');
const all={bars:new Set(), bg:new Set(), over:0, hs:new Set()};
const steps=[nav('#/roster'),nav('#/services'),nav('#/home'),nav('#/service/sun9b'),"A.toggle('a5')","A.toggle('a5')","A.edit('a6')","A.doneEdit()","A.sheet('share')","A.close()","A.sortStart('a6')","A.sortStep('-1')","A.sortDone()","A.mode('bulk')","A.mode('timeline')","A.dupAct('a6')","A.delActGo('a4')","A.net('offline')","A.net('online')",nav('#/services'),nav('#/runsheet'),"A.liveEdit('on')","A.liveEdit('off')",nav('#/home')];
for(const st of steps){ await ev(WATCH+st+"; return 1"); await w(900); const o=await seen(); o.bg.forEach(x=>all.bg.add(x)); all.over=Math.max(all.over,o.over); const an=o.bars.filter(x=>x.startsWith('ANIM')); an.forEach(x=>all.bars.add(st.slice(0,24)+' '+x)); const per={}; o.bars.filter(x=>!x.startsWith('ANIM')).forEach(x=>{ const k=x.split('|')[0]; (per[k]=per[k]||[]).push(x); }); Object.keys(per).forEach(k=>{ const step=st.startsWith('A.liveEdit')&&k==='.svc-top > .svc-bar'&&per[k].length===2&&new Set(per[k].map(x=>x.split('|').filter((_,i)=>i!==3).join('|'))).size===1; if(per[k].length>1&&!step) all.bars.add(st.slice(0,24)+' MOVED '+per[k].join(' / ')); per[k].forEach(x=>all.hs.add(k+'|'+x.split('|')[3])); }); }
ok('M46 top bar and tab bar never move, fade, resize or animate during 24 transitions (Edit on a phone changes the workspace bar height in one step, with no tween)', all.bars.size===0, [...all.bars].slice(0,6));
ok('M47 no background or text colour is animated during those transitions', all.bg.size===0, [...all.bg].slice(0,8));
ok('M48 nothing widens the page during those transitions', all.over<=0, all.over);
const hs=[...all.hs]; ok('M49 bar heights: tab pages 104, tab bar 60, workspace bar 127 with its second row and 60 while reading a running service', hs.filter(x=>x.startsWith('.top|')).length===1 && hs.filter(x=>x.startsWith('.tabbar|')).length===1 && hs.filter(x=>x.startsWith('.svc-top > .svc-bar|')).map(x=>x.split('|')[1]).sort().join()==='127,60', hs);
// the active tab mark is the one thing that moves in the tab bar
await open(390,844,'?hint=off&role=both&slow=1#/home'); await ev(nav('#/services')+" return 1"); await w(120);
s=await ev("const tb=document.querySelector('.tabbar .tab[aria-current=page]'); const a=[...new Set(tb.getAnimations({subtree:true}).concat(document.getAnimations().filter(x=>x.effect&&x.effect.target===tb)))]; return {mark:a.filter(x=>x.effect.pseudoElement==='::before'&&x.playState==='running').length, other:document.querySelector('.tabbar').getAnimations({subtree:true}).filter(x=>x.effect.pseudoElement!=='::before'&&x.playState==='running').length}");
ok('M50 the active tab mark slides to the new tab, and it is the only motion in the tab bar', s.mark===1&&s.other===0, s);
// a closing swipe row never crosses rest, so the action on the other side never shows
await open(390,844,'?hint=off&role=both#/service/sun9b'); r=await rc('.act[data-id=a4] .act-h'); await drag(r.x+150,r.y+30,r.x+260,r.y+32,8); await w(600);
await ev("window.__min=0; const li="+A4+"; (function loop(){ window.__min=Math.min(window.__min, li._x||0); if(li.isConnected) requestAnimationFrame(loop); })(); return 1");
await mouse('mousePressed',r.x+300,r.y+30); await mouse('mouseReleased',r.x+300,r.y+30); await w(900);
s=await ev("return {min:window.__min, x:"+A4+"._x||0}"); ok('M51 a closing row stops at rest without overshooting', s.min>=0&&s.x===0, s);
// the old screen and the new one are never readable together
await open(390,844,'?hint=off&role=both&slow=1#/home'); await ev(nav('#/roster')+" window.__ov=0; (function loop(){ const g=document.querySelector('.route-ghost'), p=document.querySelector('.main > .page'); const a=g?Number(getComputedStyle(g).opacity):0, b=p?Number(getComputedStyle(p).opacity):1; window.__ov=Math.max(window.__ov, Math.min(a,b)); if((window.__k=(window.__k||0)+1)<300) requestAnimationFrame(loop); })(); return 1"); await w(2600);
s=await ev("return {ov:+window.__ov.toFixed(2), ghosts:document.querySelectorAll('.route-ghost').length}"); ok('M52 screen change is a fade through: old and new never both above 25 percent', s.ov<=.25&&s.ghosts===0, s);
// ---- review changes 2026-12-15: page bar stays at the top, reading notice scrolls away, Edit in the More menu
const vis="const V=s=>{const e=[...document.querySelectorAll(s)].find(x=>x.getClientRects().length); if(!e) return null; const r=e.getBoundingClientRect(); return {t:Math.round(r.top), b:Math.round(r.bottom), h:Math.round(r.height)}};";
{ const out=[]; for(const [wd,h] of [[390,844],[768,1024],[1440,900]]) for(const pg of ['#/home','#/roster','#/services']){ await open(wd,h,'?hint=off&role=both'+pg); await ev("scrollTo(0,300); return 1"); await w(250); const o=await ev(vis+"const t=document.querySelector('.top'); return {top:V('.top'), pos:getComputedStyle(t).position, y:Math.round(scrollY), sub:(t.querySelector('.sub')||{textContent:''}).textContent.trim(), rail:V('.rail .tab')}"); out.push({k:wd+pg, ...o}); }
  ok('M53 page bar stays at the top of Home, Roster and Services when scrolled, at 390, 768 and 1440', out.every(o=>o.pos==='sticky'&&o.top&&o.top.t===0) && out.filter(o=>o.y>0).length>=5 && out.filter(o=>o.k.startsWith('1440')).every(o=>o.rail&&o.rail.t>0), out.map(o=>o.k+':'+o.top.t+'/'+o.top.h+'/y'+o.y));
  ok('M54 every page bar has its second line, so Services has no empty space under its title', out.every(o=>o.sub.length>0) && new Set(out.filter(o=>o.k.startsWith('390')).map(o=>o.top.h)).size===1, out.filter(o=>o.k.endsWith('services')).map(o=>o.sub)); }
await open(390,844,'?hint=off&role=both#/runsheet'); await ev("scrollTo(0,0); return 1"); await w(250);
s=await ev(vis+"return {note:V('.ws-read'), bar:V('.svc-top'), inbar:V('.svc-bar .ws-bar'), msg:(document.querySelector('.ws-read .ws-msg')||{}).textContent}"); await ev("scrollTo(0,240); return 1"); await w(250);
r=await ev(vis+"return {note:V('.ws-read'), bar:V('.svc-top'), y:Math.round(scrollY)}");
await open(1440,900,'?hint=off&role=both#/runsheet'); const d=await ev(vis+"return {note:V('.ws-read'), edit:V('.svc-bar .ws-edit')}");
ok('M55 under 900 the reading notice sits under the header and scrolls away. The header stays. At 900 and up Edit stays in the header', s.note&&s.note.t===s.bar.b&&!s.inbar&&/Editing is off/.test(s.msg) && r.bar.t===0&&r.note.b<=r.bar.b&&r.y===240 && !d.note&&!!d.edit, {top:s, scrolled:r, wide:d});
await open(390,844,'?hint=off&role=both#/runsheet'); await ev("document.querySelector('.ws-more').click(); return 1"); await w(400);
s=await ev("return {opts:[...document.querySelectorAll('.pop .opt')].filter(e=>e.getClientRects().length).map(e=>e.textContent.trim()).slice(0,3), y:Math.round(scrollY)}");
await ev("document.querySelector('.pop .opt').click(); return 1"); await w(700);
r=await ev("return {le:S.liveEdit, seg:!!document.querySelector('.ws-bar .seg'), note:!!document.querySelector('.ws-read'), foc:document.activeElement&&document.activeElement.dataset.fid, y:Math.round(scrollY), pop:!!S.pop}"); await ev("document.querySelector('.ws-more').click(); return 1"); await w(400);
const m2=await ev("return [...document.querySelectorAll('.pop .opt')].filter(e=>e.getClientRects().length).map(e=>e.textContent.trim()).slice(0,2)");
await open(390,844,'?hint=off&role=volunteer#/runsheet'); await ev("const b=document.querySelector('.ws-more'); if(b) b.click(); return 1"); await w(400);
const m3=await ev("return {role:S.role, can:me().canEdit, opts:[...document.querySelectorAll('.pop .opt')].filter(e=>e.getClientRects().length).map(e=>e.textContent.trim())}");
ok('M56 More menu: Edit is first, before Share, while reading a running service. It turns editing on, keeps the reading position and moves focus to Finish. It is absent while editing and for volunteers', s.opts[0]==='Edit'&&s.opts[1]==='Share' && r.le&&r.seg&&!r.note&&r.foc==='wsedit'&&!r.pop&&Math.abs(r.y-s.y)<=1 && !m2.includes('Edit') && !m3.can&&!m3.opts.includes('Edit'), {menu:s, after:r, editing:m2, vol:m3});
console.log(res.join("\n"));

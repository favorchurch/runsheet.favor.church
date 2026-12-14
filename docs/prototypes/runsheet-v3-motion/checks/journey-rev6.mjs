
const task = await taskSpace("runsheet motion design");
const page = task.page("p1");
await page.cdp("Network.enable", {}); await page.cdp("Network.setCacheDisabled", {cacheDisabled:true}); await page.cdp("Emulation.setFocusEmulationEnabled", {enabled:true});
const B="http://127.0.0.1:4177/index.html"; const res=[]; const ok=(n,c,d)=>res.push((c?'PASS ':'FAIL ')+n+(d!==undefined?' ['+d+']':''));
const ev=async s=>JSON.parse(await page.evaluate('JSON.stringify((()=>{'+s+'})())')); const w=ms=>page.waitForTimeout(ms);
const open=async(wd,h,u)=>{ await page.cdp("Emulation.setDeviceMetricsOverride",{width:wd,height:h,deviceScaleFactor:1,mobile:wd<800}); await page.goto("about:blank"); await page.goto(B+u); await w(500); };
const Q=s=>"document.querySelector('"+s+"')";
// J1 read-first gate, phone
await open(390,844,'?role=both#/runsheet');
let r=await ev("A.toggle('a11'); return {seg:!!"+Q('.ws-bar .seg')+", edit:!!"+Q('.ws-edit')+", acts:!!"+Q('.act-acts')+", add:!!"+Q('.add-row')+", live:!!"+Q('.st-live')+", now:!!"+Q('.now')+", past:!!"+Q('.past-h')+", y:scrollY, role:!!"+Q('.roles button')+"}");
ok('J1 read-first: no segment, no row actions, no add, live context shown', !r.seg&&r.edit&&!r.acts&&!r.add&&r.live&&r.now&&r.past, JSON.stringify(r)); const y0=r.y;
r=await ev("const el="+Q('.act[data-id=a11]')+"; const t0=el.getBoundingClientRect().top; "+Q('.ws-edit')+".click(); const t1="+Q('.act[data-id=a11]')+".getBoundingClientRect().top; return {seg:!!"+Q('.ws-bar .seg')+", done:!!"+Q('.ws-done')+", acts:!!"+Q('.act-acts')+", add:!!"+Q('.add-row')+", now:!!"+Q('.now')+", past:!!"+Q('.past-h')+", pastRows:document.querySelectorAll('.act.past').length, moved:Math.round(t1-t0), focus:document.activeElement.dataset.fid}");
ok('J2 enable editing: controls appear, live context kept, reading position kept, focus on Finish', r.seg&&r.done&&r.acts&&r.add&&r.now&&r.past&&r.pastRows>5&&Math.abs(r.moved)<=1&&r.focus==='wsedit', JSON.stringify(r));
r=await ev("A.lens('audio'); const a=!!"+Q('.ws-done')+"; A.mode('bulk'); const b=!!"+Q('.ws-done')+"&&!!"+Q('table.grid')+"; const hit="+Q('th.c-hit')+"; const sl="+Q('.grid-wrap')+".scrollLeft; A.mode('timeline'); const c=!!"+Q('.ws-done')+"; A.edit('a11'); const d=S.liveEdit; A.doneEdit(); return {a,b,c,d,hit:hit&&hit.textContent.trim().slice(0,5),sl,lens:S.lens}");
ok('J3 editing held across view, bulk, timeline, editor; team view shared and located in grid', r.a&&r.b&&r.c&&r.d==='sun9'&&r.hit==='Audio'&&r.sl>300&&r.lens==='audio', JSON.stringify(r));
r=await ev("A.lens('all'); "+Q('.ws-done')+".click(); return {seg:!!"+Q('.ws-bar .seg')+", edit:!!"+Q('.ws-edit')+", toast:("+Q('.toast')+"||{}).textContent, mode:S.mode}");
ok('J4 finish editing: read-first, toast', !r.seg&&r.edit&&/Editing is off/.test(r.toast), JSON.stringify(r));
// J5 revisit resets
await ev("A.liveEdit('on'); location.hash='#/home'; return 1"); await w(300); await ev("location.hash='#/runsheet'; return 1"); await w(300);
r=await ev("return {edit:!!"+Q('.ws-edit')+", le:S.liveEdit}"); ok('J5 leave and return: read-first restored', r.edit&&r.le===null, JSON.stringify(r));
// J6 another service does not inherit editing
r=await ev("A.liveEdit('on'); A.livePick('sun11'); const up={seg:!!"+Q('.ws-bar .seg')+", done:!!"+Q('.ws-done')+", live:!!"+Q('.st-live')+"}; A.livePick('sun9'); return {up, back:!!"+Q('.ws-edit')+"}");
ok('J6 picker: upcoming service edits without gate; back on running service editing is off', r.up.seg&&!r.up.done&&!r.up.live&&r.back, JSON.stringify(r));
// J7 bulk cannot bypass gate
r=await ev("S.mode='bulk'; render(); const g=!!"+Q('table.grid')+"; S.mode='timeline'; render(); return {g}"); ok('J7 bulk state cannot bypass read-first', !r.g, JSON.stringify(r));
// J8 volunteer: nothing editable, edit=1 ignored
await open(390,844,'?role=volunteer&edit=1&do=open:a11#/runsheet');
r=await ev("return {bar:!!"+Q('.ws-bar')+", acts:!!"+Q('.act-acts')+", add:!!"+Q('.add-row')+", more:0}"); ok('J8 volunteer: no workspace bar, no edit controls, even with edit=1', !r.bar&&!r.acts&&!r.add, JSON.stringify(r));
r=await ev("A.pop('more',"+Q('.ws-more')+"); return [...document.querySelectorAll('.pop .opt')].filter(o=>o.offsetParent).map(o=>o.textContent.trim())"); ok('J9 volunteer menu: Share, Export PDF, Account only', r.join('|')==='Share|Export PDF|Account', r.join('|'));
// J10 grid editing, pending, sync, unsaved kept across switch (phone)
await open(390,844,'?role=both&do=liveEdit:on;mode:bulk#/runsheet');
r=await ev("const t="+Q('[data-fid=g-a7-audio]')+"; t.focus(); t.value='Handheld 2, lectern mic muted'; t.dispatchEvent(new Event('input',{bubbles:true})); return {dirty:t.closest('td').classList.contains('dirty'), chip:"+Q('#syncchip')+".textContent.trim(), kb:"+Q('.shell')+".classList.contains('kb-on'), bar:"+Q('#cb-col')+".textContent+'/'+"+Q('#cb-row')+".textContent+"+Q('#cb-st')+".textContent, tab:getComputedStyle("+Q('.tabbar')+").display, th:getComputedStyle("+Q('.grid th')+").position, over:document.documentElement.scrollWidth-innerWidth}");
ok('J10 type in cell: pending mark, Saving chip, cell bar label, tab bar hidden, no shell overflow', r.dirty&&/Saving/.test(r.chip)&&r.kb&&/Audio\/MC1 · Saving/.test(r.bar)&&r.tab==='none'&&r.th==='sticky'&&r.over===0, JSON.stringify(r));
r=await ev("A.mode('timeline'); const q=S.queue.length; const v=plan('sun9').find(a=>a.id==='a7').audio; return {q,v}"); ok('J11 switch to timeline while saving: change and pending state kept', r.q===1&&/lectern/.test(r.v), JSON.stringify(r));
await w(1300); r=await ev("return {q:S.queue.length, chip:"+Q('#syncchip')+".textContent.trim()}"); ok('J12 saves after switch', r.q===0&&/Saved/.test(r.chip), JSON.stringify(r));
// J13 cell bar navigation
r=await ev("A.mode('bulk'); "+Q('[data-fid=g-a6-band]')+".focus(); kbNav('next'); const n=document.activeElement.dataset.fid; kbNav('down'); const d=document.activeElement.dataset.fid; kbNav('prev'); const p=document.activeElement.dataset.fid; "+Q('[data-fid=g-a9-dur]')+".focus(); const kind="+Q('.kb-layer')+".dataset.kind; kbNav('done'); return {n,d,p,kind,im:"+Q('[data-fid=g-a9-dur]')+".inputMode}"); await w(100);
const r2=await ev("return {kb:"+Q('.shell')+".classList.contains('kb-on'), tab:getComputedStyle("+Q('.tabbar')+").display}");
ok('J13 cell bar: next, down, previous, numeric keyboard, Done hides', r.n==='g-a6-screens'&&r.d==='g-a7-screens'&&r.p==='g-a7-band'&&r.kind==='num'&&r.im==='numeric'&&!r2.kb&&r2.tab!=='none', JSON.stringify(r)+JSON.stringify(r2));
// J14 duration edit moves starts in grid
r=await ev("const i="+Q('[data-fid=g-a9-dur]')+"; i.focus(); i.value='7'; i.dispatchEvent(new Event('input',{bubbles:true})); return {st:"+Q('[data-st=a10]')+".textContent, end:"+Q('.grid-end')+".textContent}"); ok('J14 Min edit recomputes Start and planned end', r.st==='9:45 AM'&&/10:48 AM/.test(r.end), JSON.stringify(r));
// J15 offline: finish editing keeps pending
await open(390,844,'?role=both&net=offline&do=liveEdit:on;mode:bulk#/runsheet');
r=await ev("const t="+Q('[data-fid=g-a11-lighting]')+"; t.focus(); t.value='Preach look, haze off'; t.dispatchEvent(new Event('input',{bubbles:true})); t.blur(); A.liveEdit('off'); return {q:S.queue.length, toast:"+Q('.toast')+".textContent, chip:"+Q('#syncchip')+".textContent.trim(), mark:!!"+Q('.act[data-id=a11] .fstate')+"}");
ok('J15 offline: finish editing keeps the pending change and says so', r.q===1&&/saved on this device/.test(r.toast)&&/1 waiting/.test(r.chip)&&r.mark, JSON.stringify(r));
// J16 desktop keyboard: Tab across, Enter down
await open(1440,900,'?role=both&do=mode:bulk#/service/sun9b');
await ev(Q('[data-fid=g-a6-band]')+".focus(); return 1"); await page.keyboard.press("Tab"); const t1=await ev("return document.activeElement.dataset.fid"); await page.keyboard.press("Enter"); const t2=await ev("return document.activeElement.dataset.fid+'|'+getComputedStyle("+Q('.kb-layer')+").display+'|'+!!"+Q('.ws-done'));
ok('J16 desktop: Tab moves across, Enter moves down, no cell bar, no gate on upcoming', t1==='g-a6-screens'&&t2==='g-a7-screens|none|false', t1+' '+t2);
// J17 entries
await open(390,844,'?role=both#/home'); r=await ev("return [...document.querySelectorAll('a[href^=\"#/service/\"]')].map(a=>a.getAttribute('href')).slice(0,3)"); ok('J17 Home links open the service workspace', r.length>0&&r.every(h=>/^#\/service\//.test(h)), r.join(','));
await ev("location.hash='#/service/sun9'; return 1"); await w(300); r=await ev("return {edit:!!"+Q('.ws-edit')+", back:!!"+Q('.svc-bar a[href=\"#/services\"]')+", cur:"+Q('.tabbar [aria-current]')+".textContent.trim()}"); ok('J18 running service from Home or Services: same workspace, read-first', r.edit&&r.back, JSON.stringify(r));
await open(390,844,'?role=both&clock=after#/runsheet'); r=await ev("return {id:cid(), ph:phase(cid()), nine:phase('sun9'), edit:!!"+Q('.ws-edit')+"}"); ok('J19 clock after: 9:00 service ended', r.nine==='past', JSON.stringify(r));
await open(390,844,'?role=volunteer#/service/kids13'); r=await ev("return document.querySelector('h1').textContent"); ok('J20 restricted runsheet still No access', r==='No access', r);
// reduced motion + contrast
r=await ev("const L=c=>{const v=c.match(/[0-9a-f]{2}/gi).map(x=>parseInt(x,16)/255).map(x=>x<=.03928?x/12.92:Math.pow((x+.055)/1.055,2.4)); return .2126*v[0]+.7152*v[1]+.0722*v[2]}; const C=(a,b)=>{const x=L(a),y=L(b); return Math.round((Math.max(x,y)+.05)/(Math.min(x,y)+.05)*100)/100}; return {msgOnBar:C('a7b9a8','18291f'), finish:C('18291f','eef3ea'), hitHead:C('e8eee5','121411'), dimCell:C('485347','ffffff'), dimHead:C('485347','d8e2d4'), roCell:C('485347','e8eee5'), mutedOnPending:C('485347','ffeacc'), inkOnPending:C('121411','ffeacc'), inkOnFailed:C('121411','fde3df'), badMark:C('a8261c','fde3df'), warnText:C('8a4b00','e8eee5'), liveOnBar:C('eef3ea','18291f'), nowRow:C('485347','d8e2d4')}");
ok('J21 contrast pairs all 4.5 or more', Object.values(r).every(v=>v>=4.5), JSON.stringify(r));
console.log(res.join("\n"));

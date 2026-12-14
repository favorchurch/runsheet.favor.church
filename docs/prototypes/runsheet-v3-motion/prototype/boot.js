// Boot. Loaded last so every action exists before ?do= replays.
// boot: ?do=act:arg;act:arg replays actions so any state can be linked and rendered
(function(){ S.route=parseHash(); if(S.route.name==='service'&&S.route.id==='sun9') S.seenOnLeave=true; if(qs.get('edit')==='1'&&inWs()) S.liveEdit=cid(); M.vars(); M.intent={type:'boot'}; render({top:true, then:openAtNow});
  const steps=(qs.get('do')||'').split(';').filter(Boolean); steps.forEach(st=>{ const i=st.indexOf(':'); const act=i<0?st:st.slice(0,i), arg=i<0?undefined:st.slice(i+1);
    if(act==='queue'){ ['a11:lighting','a10:audio','a9:order','a7:audio','a6:band','a4:lighting'].slice(0,Number(arg)||3).forEach(x=>{ const [aid,f]=x.split(':'); S.queue.push({aid,field:f,sid:'sun9',state:'local'}); }); return render(); }
    if(act==='open'){ S.open.add(arg); return render(); }
    if(act==='cfAll'){ S.cf={c1:'mine',c2:'theirs',c3:'mine'}; return render(); }
    if(act==='instant'){ return; }
    if(act==='tip'){ S.tip=arg; S.hints[arg]=true; return render(); }
    if(act==='focus'){ const f=document.querySelector('[data-fid="'+arg+'"]'); if(f) f.focus(); return; }
    const el=document.querySelector('[data-act="'+act+'"]'+(arg!==undefined?'[data-arg="'+arg+'"]':''))||document.body; if(A[act]) A[act](arg, el, {}); }); })();

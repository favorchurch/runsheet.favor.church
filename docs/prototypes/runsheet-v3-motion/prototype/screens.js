// Home, Roster (Calendar()), Services, Runsheet (Live()).
function asgMeta(a){ return `${esc(a.role)} · ${esc(a.team)}`; }
function respButtons(a, big){ // accept / decline controls for one assignment, honest about Rock confirmation
  const st = S.resp[a.id]; const off = S.net==='offline';
  if(st==='sending') return `<div class="btns"><button class="btn" aria-busy="true" disabled>${icon('arrow-path','spin')}Sending to Rock</button></div>`;
  const dis = off ? 'disabled' : '';
  if(a.status==='pending') return `<div class="btns"><button class="btn ${big?'btn-p':''}" data-act="respond" data-arg="${a.id}:confirmed" ${dis}>${icon('check')}Accept</button><button class="btn" data-act="declineAsk" data-arg="${a.id}" ${dis}>Decline</button></div>`;
  return '';
}
function runsheetLink(a, cls){ return a.runsheet && a.canView ? `<a class="btn ${cls||''}" href="#/service/${a.runsheet}">${icon('list-bullet')}Open runsheet</a>` : ''; }
function nextUp(a){ if(!a) return '';
  const st=S.resp[a.id]; const p=dparts(a.date);
  const primary = a.status==='pending';
  return `<article class="next" aria-label="Your next assignment" data-k="next">
    <div class="k"><span class="b">${p.today?'Today':dlong(a.date)} · ${a.time}</span>${tag(st==='sending'?'sending':a.status)}</div>
    <h3>${esc(a.service)}</h3><p class="role">${asgMeta(a)}</p>
    <div class="meta"><span>${icon('clock','ic-s')}Call time ${a.call}</span><span>${icon('map-pin','ic-s')}${esc(a.venue)}, ${a.campus}</span></div>
    ${st==='failed'?failNote(a):''}${S.net==='offline'&&a.status==='pending'?offlineRespNote():''}
    <div class="btns">${primary?respButtons(a,true).replace('<div class="btns">','').replace(/<\/div>$/,''):''}${runsheetLink(a, primary?'':'btn-p')}<button class="btn btn-q" data-act="asg" data-arg="${a.id}">Details</button></div>
  </article>`; }
function failNote(a){ return `<div class="note bad" role="alert" style="margin-top:12px">${icon('exclamation-triangle')}<div><span class="b">Your response was not sent.</span> Rock did not confirm it, so this assignment still ${a.status==='pending'?'needs a response':'shows your earlier answer'}. <button class="btn-q" style="text-decoration:underline;color:var(--link);min-height:44px;display:inline-flex;align-items:center" data-act="retryResp" data-arg="${a.id}">Try again</button></div></div>`; }
function offlineRespNote(){ return `<p class="small muted" style="margin-top:12px;display:flex;gap:6px">${icon('signal-slash','ic-s')}You can respond when you are back online. Rock has to confirm every response.</p>`; }
function asgRow(a, withActions){ const st=S.resp[a.id]; const acts = withActions && a.status==='pending' && st!=='sending'; const off=S.net==='offline';
  // motion revision: eligible rows swipe. Right reveals Accept (a full swipe accepts). Left reveals Decline (always confirmed in a dialog).
  const tracks = acts ? (off ? `<div class="sw-acts sw-l" inert><span class="sw-a sw-off">${icon('signal-slash')}<span class="sw-lab">Offline</span></span></div><div class="sw-acts sw-r" inert><span class="sw-a sw-off"><span class="sw-lab">Offline</span>${icon('signal-slash')}</span></div>`
    : `<div class="sw-acts sw-l" inert><button class="sw-a sw-ok" data-act="respond" data-arg="${a.id}:confirmed" aria-label="Accept ${esc(a.service)}, ${dlong(a.date)}">${icon('check')}<span class="sw-lab" data-rest="Accept">Accept</span></button></div><div class="sw-acts sw-r" inert><button class="sw-a sw-no" data-act="declineAsk" data-arg="${a.id}" aria-label="Decline ${esc(a.service)}, ${dlong(a.date)}"><span class="sw-lab" data-rest="Decline">Decline</span>${icon('xmark')}</button></div>`) : '';
  return `<li class="${acts?'sw':''}" ${acts?`data-sw="asg" data-id="${a.id}" ${off?'data-off="1"':''}`:''} data-k="r:${a.id}">${tracks}<div class="sw-c"><button class="row row-link ${acts?'has-actions':''}" data-act="asg" data-arg="${a.id}">${dtile(a.date)}<span class="trunc" style="white-space:normal"><span class="t">${esc(a.service)} · ${a.time}</span><br><span class="m">${asgMeta(a)}</span>${acts?`<br>${tag(st==='failed'?'failed':'pending')}`:''}</span>${acts?'<span></span>':tag(st==='sending'?'sending':a.status)}</button>
  ${acts?`<div class="row-actions"><button class="btn" data-act="respond" data-arg="${a.id}:confirmed" ${off?'disabled':''}>Accept</button><button class="btn" data-act="declineAsk" data-arg="${a.id}" ${off?'disabled':''}>Decline</button></div>`:''}</div></li>`; }
function svcRow(s, opts){ opts=opts||{}; const n=plan(s.id).length; const mine=myAsg().find(a=>a.runsheet===s.id && a.status!=='declined');
  const bits=[esc(s.venue)]; if(s.fresh&&!S.created) bits.push('From template, not edited yet'); else bits.push(n+' activities, ends '+ft(planEnd(s.id)));
  const flags=[]; if(mine) flags.push(`<span class="tag quiet">${icon('user','ic-s')}You serve: ${esc(mine.role)}</span>`);
  if(s.changed && Object.keys(S.changes).length) flags.push(`<span class="tag" style="color:var(--accent-text)"><span class="dot"></span>Changed 12 min ago</span>`);
  if(s.unfilled && me().canEdit) flags.push(`<span class="tag warn">${icon('exclamation-circle')}${s.unfilled} key roles unfilled</span>`);
  if(s.restricted) flags.push(`<span class="tag quiet">${icon('lock-closed','ic-s')}${s.restricted} team only</span>`);
  if(s.archived) flags.push(`<span class="tag quiet">Archived</span>`);
  return `<li data-k="s:${s.id}"><a class="row row-link" href="#/service/${s.id}">${dtile(s.date)}<span style="min-width:0"><span class="t">${esc(s.name)} · ${s.time}</span><br><span class="m">${bits.join(' · ')}</span>${flags.length?`<br><span style="display:flex;gap:4px 12px;flex-wrap:wrap;margin-top:2px">${flags.join('')}</span>`:''}</span>${icon('chevron-right','muted')}</a></li>`; }

function Home(){ const p=me(), d=dparts(TODAY); const sub=`Sunday ${d.d} ${d.mol} · ${p.campus}`;
  if(S.pstate==='loading') return pageTop('Home',sub)+`<div class="page"><section class="sec"><div class="sk" style="height:20px;width:160px;margin-bottom:12px"></div>${skRows(3)}</section></div>`;
  const asg=myAsg().filter(a=>a.date>=TODAY); const next=asg.find(a=>a.status!=='declined'); const pend=asg.filter(a=>a.status==='pending'&&a!==next); const coming=asg.filter(a=>a.status==='confirmed'&&a!==next);
  const empty = S.pstate==='empty';
  const serving = `<section class="sec" aria-labelledby="h-serve"><div class="sec-h"><h2 id="h-serve">Your serving</h2><a href="#/roster" class="small">Roster</a></div>
    ${S.pstate==='error'?errPanel('Your roster'): (empty||!asg.length) ? `<div class="empty"><p class="t">No upcoming assignments.</p><p>When a team leader schedules you in Rock, the assignment shows here and in Roster.</p></div>` :
    nextUp(next) + (pend.length?`${tipRow('asg')}<div class="group-h" data-k="g:pend">Needs your response (${pend.length})</div><ul class="rows">${pend.map(a=>asgRow(a,true)).join('')}</ul>`:'') + (coming.length&&!p.canEdit?`<div class="group-h" data-k="g:coming">Coming up</div><ul class="rows">${coming.map(a=>asgRow(a)).join('')}</ul>`:'')}
  </section>`;
  const list=visibleServices().filter(s=>!s.archived&&s.date>=TODAY); const today=list.filter(s=>s.date===TODAY), later=list.filter(s=>s.date>TODAY).slice(0,4);
  const planning = `<section class="sec" aria-labelledby="h-plan" data-k="sec:plan"><div class="sec-h"><h2 id="h-plan">${p.canEdit?'Services you plan':'Services you can view'}</h2>${p.canEdit?`<button class="btn" data-act="sheet" data-arg="create">${icon('plus')}New service</button>`:`<a href="#/services" class="small">All services</a>`}</div>
    ${S.pstate==='error'?errPanel('Services'): empty||!list.length ? `<div class="empty"><p class="t">No upcoming services.</p><p>${p.canEdit?'Create one from a template to start planning.':'Runsheets for your campus show here when a planner creates them.'}</p></div>` :
    (today.length?`<div class="group-h" style="padding-top:4px">Today</div><ul class="rows">${today.map(s=>svcRow(s)).join('')}</ul>`:'')+(later.length?`<div class="group-h">Coming up</div><ul class="rows">${later.map(s=>svcRow(s)).join('')}</ul>`:'')}
  </section>`;
  const changes = (!empty && S.pstate==='ok' && Object.keys(S.changes).length && visibleServices().some(s=>s.id==='sun9')) ? `<section class="sec" aria-labelledby="h-chg" data-k="sec:chg"><div class="sec-h"><h2 id="h-chg">Changed since you last looked</h2></div><ul class="rows">
    <li><a class="row row-link" href="#/service/sun9"><span class="dot" style="margin:0 20px"></span><span><span class="t">Sunday Service · 9:00 AM</span><br><span class="m">Sermon is now 45 min. Ministry Time and Wrap-up start 3 min later. Paolo Reyes, 12 min ago.</span></span>${icon('chevron-right','muted')}</a></li></ul></section>` : '';
  let body;
  if(p.canEdit && p.serves) body=`<div class="cols"><div>${planning}${changes}</div><div class="side">${serving}</div></div>`;
  else if(p.canEdit) body=`<div class="cols"><div>${planning}${changes}</div><div class="side">${serving}</div></div>`;
  else body=`<div class="cols"><div>${serving}${changes}</div><div class="side">${planning}</div></div>`;
  // on phones a planner who serves sees a compact serving strip first, then planning
  if(p.canEdit && p.serves && !empty && S.pstate==='ok' && next){ const strip2=`<a class="panel only-mob" href="#/roster" style="display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;text-decoration:none;color:inherit;margin-top:16px"><span><span class="small muted">Your serving · ${dparts(next.date).today?'Today':dlong(next.date)} ${next.time}</span><br><span class="b">${esc(next.role)}</span> ${tag(next.status)}${pend.length?`<br><span class="tag warn" style="margin-top:2px">${icon('question-mark-circle')}${pend.length} more need${pend.length===1?'s':''} your response</span>`:''}</span>${icon('chevron-right','muted')}</a>`;
    body=`${strip2}<div class="cols"><div>${planning}${changes}</div><div class="side only-desk">${serving}</div></div>`; }
  return pageTop('Home',sub)+`<div class="page">${body}</div>`; }

function Calendar(){ const all=myAsg(); const sub='Your Rock roster assignments';
  if(S.pstate==='loading') return pageTop('Roster',sub)+`<div class="page"><div class="sk" style="height:220px;margin-top:16px"></div><div style="margin-top:24px">${skRows(4)}</div></div>`;
  if(S.pstate==='error') return pageTop('Roster',sub)+`<div class="page"><div class="sec">${errPanel('Your roster')}</div></div>`;
  const [y,m]=S.calMonth.split('-').map(Number); const first=new Date(y,m-1,1), startDow=first.getDay(), dim=new Date(y,m,0).getDate();
  const cells=[]; for(let i=0;i<startDow;i++) cells.push(null); for(let d=1;d<=dim;d++) cells.push(d); while(cells.length%7) cells.push(null);
  const iso=d=>`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
  const src = S.pstate==='empty' ? [] : all;
  const month=`<div class="month"><div class="month-h"><button class="btn btn-i" data-act="calMonth" data-arg="-1" aria-label="Previous month">${icon('chevron-left')}</button><span class="t" aria-live="polite">${MOL[m-1]} ${y}</span><button class="btn btn-i" data-act="calMonth" data-arg="1" aria-label="Next month">${icon('chevron-right')}</button></div>
    <div class="cal" role="grid" aria-label="${MOL[m-1]} ${y}">${['S','M','T','W','T','F','S'].map((w,i)=>`<div class="wd" aria-hidden="true">${w}</div>`).join('')}
    ${cells.map(d=>{ if(!d) return '<div></div>'; const day=iso(d); const as=src.filter(a=>a.date===day); const mk=as.map(a=>`<i class="${a.status==='pending'?'p':a.status==='declined'?'x':''}"></i>`).join('');
      const lab=`${d} ${MOL[m-1]}${as.length?', '+as.map(a=>a.service+' '+(a.status==='pending'?'needs response':a.status)).join(', '):''}`;
      return as.length?`<button class="day ${day===TODAY?'today':''}" data-act="calDay" data-arg="${day}" aria-pressed="${S.calDay===day}" aria-label="${esc(lab)}"><span class="n">${d}</span><span class="mk">${mk}</span></button>`:`<div class="day ${day===TODAY?'today':''}" aria-label="${esc(lab)}"><span class="n">${d}</span><span class="mk"></span></div>`; }).join('')}</div>
    <div class="legend"><span><i class="dot" style="background:var(--ink)"></i>Confirmed</span><span><i class="dot hollow"></i>Needs response</span><span><i class="dot" style="background:var(--rule-2)"></i>Declined</span></div></div>`;
  let list=src.filter(a=>S.calFilter==='all'||a.status===S.calFilter); if(S.calDay) list=list.filter(a=>a.date===S.calDay);
  const counts={pending:src.filter(a=>a.status==='pending').length};
  const filter=`<div class="filterbar"><label class="vh" for="calf">Show</label><select id="calf" class="inp" style="width:auto;flex:1;max-width:260px" data-in="calFilter" data-fid="calf"><option value="all" ${S.calFilter==='all'?'selected':''}>All assignments</option><option value="pending" ${S.calFilter==='pending'?'selected':''}>Needs response (${counts.pending})</option><option value="confirmed" ${S.calFilter==='confirmed'?'selected':''}>Confirmed</option><option value="declined" ${S.calFilter==='declined'?'selected':''}>Declined</option></select>${S.calDay?`<button class="btn" data-act="calDay" data-arg="">${dlong(S.calDay)}${icon('xmark','ic-s')}<span class="vh">Clear day</span></button>`:''}</div>`;
  const groups={}; list.forEach(a=>{ const p=dparts(a.date); (groups[p.mol+' '+p.y]=groups[p.mol+' '+p.y]||[]).push(a); });
  const agenda = !src.length ? `<div class="empty"><p class="t">No roster assignments yet.</p><p>When a team leader schedules you in Rock, the assignment shows here. You can accept or decline it from this page.</p></div>`
    : !list.length ? `<div class="empty"><p class="t">No assignments match this filter.</p><button class="btn" data-act="calClear">Show all assignments</button></div>`
    : tipRow('asg')+Object.entries(groups).map(([g,as])=>`<div class="group-h" data-k="g:${g}">${g}</div><ul class="rows">${as.map(a=>asgRow(a,true)).join('')}</ul>`).join('');
  return pageTop('Roster',sub)+`<div class="page"><div class="cols"><div>${S.net==='offline'?'':''}<div class="only-mob">${month}${filter}</div>${agenda}<p class="small muted" style="margin-top:16px" data-k="rosternote">Rock is the roster. Team leaders see your response there. To swap or change a role, talk to your team leader.</p></div><div class="side only-desk"><div class="panel">${month}</div>${filter}</div></div></div>`; }

function Services(){ const p=me(); const campus=S.campus||p.campus;
  const campusCtl = p.campuses.length>1 ? `<button class="btn" data-act="pop" data-arg="campus" aria-haspopup="menu">${icon('building-office2')}${campus}${icon('chevron-down','ic-s')}</button>` : '';
  const nSvc=visibleServices().filter(s=>!s.archived).length;
  const top=pageTop('Services', p.campuses.length>1?(S.pstate==='ok'?nSvc+(nSvc===1?' service':' services')+' you can open':campus+' campus'):campus+' campus', campusCtl);
  if(S.pstate==='loading') return top+`<div class="page"><div class="sk" style="height:44px;margin-top:16px"></div><div style="margin-top:24px">${skRows(5)}</div></div>`;
  if(S.pstate==='error') return top+`<div class="page"><div class="sec">${errPanel('Services')}</div></div>`;
  let list=S.pstate==='empty'?[]:visibleServices().filter(s=>S.archived||!s.archived).filter(s=>S.kind==='All'||s.kind===S.kind).filter(s=>!S.q||(s.name+' '+s.time).toLowerCase().includes(S.q.toLowerCase()));
  const kinds=['All','Sunday','Youth','Kids','Grow','Other'];
  const tools=`<div class="filterbar" style="margin-top:16px"><label class="vh" for="sq">Search services</label><input id="sq" class="inp" style="flex:1;min-width:160px" type="search" placeholder="Search services" value="${esc(S.q)}" data-in="q" data-fid="sq">
    <label class="vh" for="sk">Type</label><select id="sk" class="inp" style="width:auto" data-in="kind" data-fid="sk">${kinds.map(k=>`<option ${S.kind===k?'selected':''}>${k}</option>`).join('').replace('>All<','>All types<')}</select>
    ${p.canEdit?`<button class="btn btn-p" data-act="sheet" data-arg="create">${icon('plus')}New service</button>`:''}</div>
    ${p.canEdit?`<label style="display:flex;gap:8px;align-items:center;min-height:44px;font-size:var(--t-m)"><input type="checkbox" style="width:20px;height:20px;accent-color:var(--ink)" data-in="archived" ${S.archived?'checked':''}>Show archived services</label>`:''}`;
  const g=[['Today',list.filter(s=>s.date===TODAY)],['This week',list.filter(s=>s.date>TODAY&&s.date<='2026-12-19')],['Later',list.filter(s=>s.date>'2026-12-19')],['Archived',list.filter(s=>s.date<TODAY)]].filter(x=>x[1].length);
  const filtered = S.kind!=='All'||S.q;
  const body = !list.length ? (filtered ? `<div class="empty"><p class="t">No services match.</p><button class="btn" data-act="svcClear">Clear search and type</button></div>` : `<div class="empty"><p class="t">No upcoming services for ${campus}.</p><p>${p.canEdit?'Create one from a template to start planning.':'Runsheets show here when a planner creates them.'}</p></div>`)
    : g.map(([h,ss])=>`<div class="group-h" data-k="g:${h}">${h}</div><ul class="rows">${ss.map(s=>svcRow(s)).join('')}</ul>`).join('');
  const tpl = p.canEdit && S.pstate==='ok' ? `<section class="sec" data-k="sec:tpl"><div class="sec-h"><h2>Templates</h2><button class="btn" data-act="sheet" data-arg="tplNew">${icon('plus')}New template</button></div>${TEMPLATES.some(t=>t.campus===campus)?'':'<div class="empty"><p class="t">No templates for '+campus+'.</p><p>New services start from an empty runsheet until you add one.</p></div>'}<ul class="rows">${TEMPLATES.filter(t=>t.campus===campus).map(t=>`<li><a class="row row-link" href="#/service/${t.id}"><span class="dt">${icon('square2-stack','ic-l')}</span><span><span class="t">${esc(t.name)}</span><br><span class="m">${t.type} · ${t.count} activities · updated ${t.updated}${t.def?' · Default for new '+t.type+' services':''}</span></span>${icon('chevron-right','muted')}</a></li>`).join('')}</ul></section>` : '';
  return top+`<div class="page">${tools}${body}${tpl}</div>`; }

// Default for the Runsheet tab: the service that is running, else the next one today, else the last one.
function liveService(){ if(S.liveId&&todays().includes(S.liveId)) return S.liveId; const t=todays(); return t.find(x=>phase(x)==='running')||t.find(x=>phase(x)==='upcoming')||t[t.length-1]; }
// Runsheet tab: today's service for the campus, in the same workspace as Services. Only the entry differs.
function RunsheetTab(){ if(S.pstate==='empty') return pageTop('Runsheet','No service today')+`<div class="page"><div class="empty"><p class="t">Nothing is scheduled for today.</p><p>This tab shows the runsheet of a service on its day. Your next one is Sunday Service, Sun 20 Dec, 9:00 AM.</p><a class="btn" href="#/services">Browse services</a></div></div>`;
  return Workspace(liveService(), true); }
function skTimeline(){ return `<ul class="tl" aria-busy="true" aria-label="Loading runsheet" style="border-top:1px solid var(--rule)">${Array.from({length:7},(_,i)=>`<li><div class="act-h"><div><div class="sk" style="height:16px;width:56px"></div><div class="sk" style="height:12px;width:40px;margin-top:6px"></div></div><div><div class="sk" style="height:16px;width:${70-i*6}%"></div><div class="sk" style="height:12px;width:${45+i*4}%;margin-top:8px"></div></div><span></span></div></li>`).join('')}</ul>`; }

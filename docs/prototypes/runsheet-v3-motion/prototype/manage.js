// New service (with new Rock schedule) and template management. Mock only: nothing is written to Rock.
const TYPES=qs.get('grow')==='1'?[['Grow','Grow classes']]:[['Sunday','Sunday services'],['Youth','Youth services'],['Kids','Kids services'],['Events','Events']];
const SCHED={Sunday:{0:['Sunday Service · 9:00 AM','Sunday Service · 11:00 AM','Sunday Service · 4:00 PM']},Youth:{5:['Favor Youth Night · 7:00 PM']},Kids:{0:['Kids Church · 9:00 AM']},Events:{}};
const ZONE={Manila:'Asia/Manila',Brisbane:'Australia/Brisbane',Seoul:'Asia/Seoul'};
const DOW=['SU','MO','TU','WE','TH','FR','SA'], DOWL=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
function nf(){ return S.nf||(S.nf={type:TYPES[0][0],date:TYPES[0][0]==='Grow'?'2026-12-19':'2026-12-20',campus:me().campuses[0],rep:'once',name:'',starts:'',ends:'',days:[],last:''}); }
function nfDate(iso){ const d=new Date(iso+'T00:00'); return isNaN(d)?null:d; }
function nfFmt(d){ return ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()]+' '+d.getDate()+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()]; }
function nfScheds(){ const f=nf(), d=nfDate(f.date); if(!d) return []; if(f.type==='Grow') return GROW_DATES.includes(f.date)?['Grow Class · 2:00 PM']:[]; if(f.type==='Events'&&f.date==='2026-12-24') return ['Christmas Eve Candlelight Service · 6:00 PM']; return (SCHED[f.type]||{})[d.getDay()]||[]; }
function nfNext(){ const f=nf(), d=nfDate(f.date); if(!d) return []; if(f.rep==='once') return [nfFmt(d)]; if(!f.days.length) return []; const out=[], last=f.last?nfDate(f.last):null; const c=new Date(d); for(let i=0;i<60&&out.length<4;i++){ if(f.days.includes(c.getDay())&&(!last||c<=last)) out.push(nfFmt(c)); c.setDate(c.getDate()+1); } return out; }
function errLine(id,msg){ return msg?`<p class="err" id="${id}">${icon('exclamation-circle','ic-s')}${msg}</p>`:''; }
function newServiceSheet(dup,id){ if(S.batchRun&&!dup) return batchSheet(); const bi=dup?null:btInfo(), batch=bi&&bi.mode!=='one'; const f=nf(), E=(S.formErr&&typeof S.formErr==='object')?S.formErr:{}, off=S.net==='offline'; const list=nfScheds(), d=nfDate(f.date); const typeL=TYPES.find(t=>t[0]===f.type)[1]; const isNew=S.newSvc==='new'; const mayAdd=qs.get('schedperm')!=='0'; const next=nfNext();
  const radio=(val,label,hint,fid)=>`<label class="pick"><input type="radio" name="sch" value="${esc(val)}" data-in="newSvc" ${fid?'data-fid="'+fid+'"':''} ${S.newSvc===val?'checked':''} ${E.sched?'aria-describedby="e-svc"':''}><span><span class="b">${label}</span>${hint?'<br><span class="small muted">'+hint+'</span>':''}</span></label>`;
  const newBox=!isNew?'':`<div class="subform">
      <label class="field"><span class="lab">Schedule name</span><input class="inp" data-in="nf:name" data-fid="nfname" value="${esc(f.name)}" placeholder="For example, Christmas Eve Candlelight Service" ${E.name?'aria-invalid="true" aria-describedby="e-name"':''}></label>${errLine('e-name',E.name)}
      <fieldset class="field"><legend class="lab">Repeats</legend><div class="pick-row"><label class="pick"><input type="radio" name="rep" value="once" data-in="nf:rep" data-fid="nfrep1" ${f.rep==='once'?'checked':''}><span>One time</span></label><label class="pick"><input type="radio" name="rep" value="weekly" data-in="nf:rep" data-fid="nfrep2" ${f.rep==='weekly'?'checked':''}><span>Weekly</span></label></div></fieldset>
      <div class="two"><label class="field"><span class="lab">Starts</span><input class="inp" type="time" data-in="nf:starts" data-fid="nfst" value="${f.starts}" ${E.time?'aria-invalid="true" aria-describedby="e-time"':''}></label><label class="field"><span class="lab">Ends</span><input class="inp" type="time" data-in="nf:ends" data-fid="nfen" value="${f.ends}" ${E.time?'aria-invalid="true" aria-describedby="e-time"':''}></label></div>${errLine('e-time',E.time)}
      ${f.rep==='weekly'?`<fieldset class="field"><legend class="lab">On these days</legend><div class="days">${DOW.map((x,i)=>`<button type="button" aria-pressed="${f.days.includes(i)}" aria-label="${DOWL[i]}" data-act="nfDay" data-arg="${i}" data-fid="nfd${i}">${x}</button>`).join('')}</div></fieldset>${errLine('e-days',E.days)}
      <label class="field"><span class="lab">Last date (optional)</span><input class="inp" type="date" data-in="nf:last" data-fid="nflast" value="${f.last}"></label><p class="small muted" style="margin-top:4px">Leave empty to repeat with no end date. The date above is the first date.</p>`:''}
      <p class="small muted" style="margin-top:12px">Times are in ${ZONE[f.campus]||'the campus time zone'}, the campus time zone, whatever your device says.</p>
      ${next.length?`<p class="small" style="margin-top:8px"><span class="b">Next dates:</span> ${next.join(', ')}${f.rep==='weekly'&&next.length===4?' and on':''}</p>`:''}
      <p class="note" style="margin-top:12px">${icon('information-circle')}<span>This adds a schedule to Rock under ${typeL} · ${esc(f.campus)}. Other Favor apps that read Rock schedules, such as RSVP, will see it.${f.rep==='weekly'?' The runsheet is created for the first date only.':''}</span></p></div>`;
  const sched=`<fieldset class="field"><legend class="lab">Schedule<span class="hint">From Rock · ${typeL}</span></legend>
      ${list.map((x,i)=>radio(x,esc(x),'',i===0?'newSvc':'nfs'+i)).join('')}
      ${!list.length?`<p class="med muted" style="margin-bottom:8px">No schedule in Rock for ${esc(f.campus)} on ${d?nfFmt(d):'that date'} under ${typeL}.</p>`:''}
      ${mayAdd?radio('new','New schedule',off?'Needs a connection.':'Not in Rock yet. Add it here.',list.length?'nfnew':'newSvc'):`<p class="small muted">To plan a service that is not in Rock yet, ask a Rock administrator to add its schedule.</p>`}
    </fieldset>${errLine('e-svc',E.sched)}${newBox}`;
  const body=`${E.rock?`<div class="note bad" role="alert" style="margin-bottom:16px">${icon('exclamation-triangle')}<div><div class="b">Rock did not accept the new schedule.</div><div>Nothing was created. Your entries are still here.</div></div></div>`:''}
    ${dup?`<p class="med muted">Copies all ${plan(id).length} activities. People and songs are copied. Roster roles are not.</p>`:`<label class="field"><span class="lab">Start from</span><select class="inp">${TEMPLATES.map(x=>`<option>${esc(x.name)} template (${x.campus})</option>`).join('')}<option>Empty runsheet</option></select></label>`}
    <div class="two"><label class="field"><span class="lab">Campus</span><select class="inp" data-in="nf:campus" data-fid="nfcampus">${me().campuses.map(c=>`<option ${f.campus===c?'selected':''}>${c}</option>`).join('')}</select></label>
    <label class="field"><span class="lab">Type</span><select class="inp" data-in="nf:type" data-fid="nftype">${TYPES.map(t=>`<option value="${t[0]}" ${f.type===t[0]?'selected':''}>${t[1]}</option>`).join('')}</select></label></div>
    <label class="field"><span class="lab">Date</span><input class="inp" type="date" data-in="nf:date" data-fid="nfdate" value="${f.date}"></label>
    ${sched}${dup?'':batchBlock(bi,E)}
    <p class="small muted" style="margin-top:12px">${batch?'Each runsheet is visible to people with access as soon as it is created.':'The runsheet is visible to people with access as soon as it is created.'}</p>`;
  const busy=S.creating; const label=busy?icon('arrow-path','spin')+'Creating in Rock':isNew?'Create schedule and runsheet':dup?'Duplicate':batch?(bi.nNew?'Create '+pl(bi.nNew,'runsheet'):'Create runsheets'):'Create runsheet';
  return sheetWrap(dup?'Duplicate this service':'New service', body, `<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="createGo" ${busy?'aria-busy="true" disabled':''} ${(isNew&&off)||(batch&&!bi.nNew)?'disabled':''}>${label}</button>`); }

/* ----- templates ----- */
function tplSheet(t,id){ const E=(S.formErr&&typeof S.formErr==='object')?S.formErr:{}; const s=svc(id)||{};
  if(t==='tplDel') return sheetWrap('Delete this template?', `<p><span class="b">${esc(s.name)} template, ${s.campus}.</span> The template and its activities are removed for every planner.</p><p class="muted med" style="margin-top:8px">Services already created from it keep their runsheets.${s.def?' It is the default for new '+s.type+' services, so new ones will start from an empty runsheet until you choose another default.':''} This cannot be undone here.</p>`, `<button class="btn" data-act="close">Cancel</button><button class="btn btn-d" data-act="tplDelGo">${icon('trash')}Delete template</button>`);
  const edit=t==='tplEdit'; const f=S.tf||(S.tf=edit?{name:s.name,campus:s.campus,type:s.type||'Sunday',def:!!s.def,from:''}:{name:'',campus:S.campus||me().campus,type:'Sunday',def:false,from:'empty'});
  const typeL=(TYPES.find(x=>x[0]===f.type)||TYPES[0])[1]; const other=TEMPLATES.find(x=>x.def&&x.campus===f.campus&&x.type===f.type&&x.id!==id);
  return sheetWrap(edit?'Template settings':'New template', `
    <label class="field"><span class="lab">Name</span><input class="inp" data-in="tf:name" data-fid="tfname" value="${esc(f.name)}" placeholder="For example, Communion Sunday" ${E.name?'aria-invalid="true" aria-describedby="e-tname"':''}></label>${errLine('e-tname',E.name)}
    <div class="two"><label class="field"><span class="lab">Campus</span><select class="inp" data-in="tf:campus" data-fid="tfcampus" ${edit?'disabled':''}>${me().campuses.map(c=>`<option ${f.campus===c?'selected':''}>${c}</option>`).join('')}</select></label>
    <label class="field"><span class="lab">Type</span><select class="inp" data-in="tf:type" data-fid="tftype">${TYPES.map(x=>`<option value="${x[0]}" ${f.type===x[0]?'selected':''}>${x[1]}</option>`).join('')}</select></label></div>
    ${edit?'':`<label class="field"><span class="lab">Start from</span><select class="inp" data-in="tf:from" data-fid="tffrom"><option value="empty">Empty template</option>${TEMPLATES.filter(x=>x.campus===f.campus).map(x=>`<option value="${x.id}">Copy of ${esc(x.name)} template</option>`).join('')}<option value="sun9">Copy of Sunday Service · 9:00 AM, Sun 13 Dec</option></select></label><p class="small muted" style="margin-top:4px">Copying a service keeps its activities, durations and team notes. People, songs and preacher notes are left out.</p>`}
    <label class="pick" style="margin-top:16px"><input type="checkbox" data-in="tf:def" data-fid="tfdef" ${f.def?'checked':''}><span><span class="b">Default for new ${typeL} runsheets at ${esc(f.campus)}</span>${other&&f.def?'<br><span class="small muted">Replaces '+esc(other.name)+' as the default.</span>':''}</span></label>
    ${edit?'<p class="small muted" style="margin-top:12px">Renaming or retyping a template does not change services already created from it.</p>':''}`,
    `<button class="btn" data-act="close">Cancel</button><button class="btn btn-p" data-act="tplSave" data-arg="${edit?id:''}">${edit?'Save':'Create template'}</button>`); }
const MANAGE_ACTIONS={
  batchStep(d){ const bi=btInfo(), b=bt(); b.bad=false; if(S.formErr&&S.formErr.count) S.formErr=false; b.count=Math.max(2,Math.min(bi.av.upDates.length,bi.n+Number(d))); render(); },
  batchOpen(id){ btReset(); S.sheet=null; if(location.hash==='#/service/'+id) render({top:true}); else location.hash='#/service/'+id; },
  batchRetry(){ const R=S.batchRun; S.scen.saveFail=false; R.retried=true; R.items.forEach(x=>{ if(x.state==='fail') x.state='wait'; }); btStart(); },
  close(){ const R=S.batchRun; if(R&&R.phase==='run') return; if(R) btReset(); S.sheet=null; S.formErr=false; render(); },
  nfDay(i){ const f=nf(); i=Number(i); f.days=f.days.includes(i)?f.days.filter(x=>x!==i):f.days.concat(i).sort(); render(); },
  createGo(){ const f=nf(), E={}; const isNew=S.newSvc==='new';
    if(!S.newSvc) E.sched='Choose a schedule'+(qs.get('schedperm')!=='0'?', or add a new one.':'.');
    if(isNew){ if(!f.name.trim()) E.name='Enter a schedule name.'; if(!f.starts||!f.ends) E.time='Enter a start and an end time.'; else if(f.ends<=f.starts) E.time='End time must be after start time.'; if(f.rep==='weekly'&&!f.days.length) E.days='Choose at least one day.'; }
    const bi=btInfo(), batch=bi&&bi.mode!=='one'; if(batch&&bi.mode==='up'&&!bi.av.course&&bt().bad) E.count='Enter a number from 2 to '+bi.av.upDates.length+'.';
    if(Object.keys(E).length){ S.formErr=E; return render({focus:E.sched?'[data-fid=newSvc]':E.name?'[data-fid=nfname]':E.time?'[data-fid=nfst]':E.count?'[data-fid=bn]':'[data-fid=nfd0]'}); }
    if(batch){ if(!bi.nNew) return; S.batchRun={mode:bi.mode,form:{campus:f.campus,type:f.type},items:bi.items.map(x=>Object.assign({},x,{state:x.state==='skip'?'skip':'wait'}))}; S.formErr=false; return btStart(); }
    const done=()=>{ S.creating=false; if(isNew&&S.scen.saveFail){ S.formErr={rock:true}; return render({focus:'#sh-h',sheetTop:true}); } S.created=true; S.sheet=null; S.newSvc=''; S.nf=null; S.formErr=false; toast(isNew?'Schedule added to Rock. Runsheet created.':'Runsheet created. It is visible to people with access.'); if(location.hash==='#/service/youth18') render({top:true}); else location.hash='#/service/youth18'; };
    if(isNew){ S.creating=true; S.formErr=false; render(); setTimeout(done,1100); } else done(); },
  tplSave(id){ const f=S.tf; if(!f.name.trim()){ S.formErr={name:'Enter a template name.'}; return render({focus:'[data-fid=tfname]'}); }
    if(f.def) TEMPLATES.forEach(x=>{ if(x.campus===f.campus&&x.type===f.type) x.def=false; });
    if(id){ const t=svc(id); t.name=f.name.trim(); t.type=f.type; t.def=f.def; S.sheet=null; S.tf=null; toast('Template saved.'); return render(); }
    const nid='t'+(TEMPLATES.length+10); TEMPLATES.push({id:nid,name:f.name.trim(),campus:f.campus,type:f.type,def:f.def,count:f.from==='empty'?0:13,updated:'just now',fresh:f.from==='empty',blank:f.from==='empty'}); if(f.from==='empty') S.plans[nid]=[];
    S.sheet=null; S.tf=null; toast('Template created. Add its activities here.'); location.hash='#/service/'+nid; },
  tplDup(){ const s=svc(cid()); const nid='t'+(TEMPLATES.length+10); TEMPLATES.push({id:nid,name:s.name+' (copy)',campus:s.campus,type:s.type,def:false,count:plan(cid()).length,updated:'just now'}); S.pop=null; toast('Template duplicated.'); location.hash='#/service/'+nid; },
  tplDelGo(){ const i=TEMPLATES.findIndex(x=>x.id===cid()); if(i>=0) TEMPLATES.splice(i,1); S.sheet=null; toast('Template deleted.'); location.hash='#/services'; },
};

/* ----- batch create (addition to revision 5). Mock only: nothing is written to Rock. ----- */
const GROW_DATES=['2026-12-19','2027-01-09','2027-01-16','2027-01-23'];
const pl=(n,w)=>n+' '+w+(n===1?'':'s');
function bt(){ return S.batch||(S.batch={mode:'one',count:4}); }
function btIso(c){ return c.getFullYear()+'-'+String(c.getMonth()+1).padStart(2,'0')+'-'+String(c.getDate()).padStart(2,'0'); }
function schParts(x){ const i=x.lastIndexOf(' · '); return {name:x.slice(0,i), time:x.slice(i+3)}; }
function btExists(name,time,date,campus){ return SERVICES.find(s=>!S.deleted[s.id]&&s.date===date&&s.time===time&&s.campus===campus&&(s.name===name||(s.kind==='Grow'&&/^Grow/.test(name)))); }
function btAvail(){ const f=nf(), sel=S.newSvc; if(!sel||sel==='new') return null; const d=nfDate(f.date); if(!d) return null; const p=schParts(sel);
  const sessions=nfScheds().map(schParts).filter(x=>x.name===p.name); const course=f.type==='Grow';
  const upDates=course?GROW_DATES.filter(x=>x>=f.date):f.type==='Events'?[f.date]:Array.from({length:8},(_,i)=>{ const c=new Date(d); c.setDate(c.getDate()+7*i); return btIso(c); });
  return {p, sessions, upDates, course, date:sessions.length>=2, up:upDates.length>=2}; }
function btInfo(){ const av=btAvail(); if(!av) return null; const b=bt(), f=nf(); let mode=b.mode; if(S.net==='offline'||(mode==='date'&&!av.date)||(mode==='up'&&!av.up)) mode='one'; if(mode==='one') return {av,mode,items:[]};
  const n=av.course?av.upDates.length:Math.max(2,Math.min(b.count,av.upDates.length));
  const raw=mode==='date'?av.sessions.map(x=>({name:x.name,time:x.time,date:f.date})):av.upDates.slice(0,n).map(x=>({name:av.p.name,time:av.p.time,date:x}));
  const items=raw.map(x=>{ const e=btExists(x.name,x.time,x.date,f.campus); return Object.assign(x,{state:e?'skip':'new',id:e?e.id:null}); });
  return {av,mode,n,items,nNew:items.filter(x=>x.state==='new').length,nSkip:items.filter(x=>x.state==='skip').length}; }
const BT_TAG={
  new:()=>`<span class="tag">${icon('plus')}New</span>`, skip:()=>`<span class="tag quiet">${icon('document-text')}Has a runsheet</span>`,
  wait:()=>`<span class="tag quiet">${icon('clock')}Waiting</span>`, busy:()=>`<span class="tag quiet">${icon('arrow-path','spin')}Creating in Rock</span>`,
  done:()=>`<span class="tag ok">${icon('check-circle')}Created</span>`, fail:()=>`<span class="tag bad">${icon('exclamation-triangle')}Not created</span>`,
  skipped:()=>`<span class="tag quiet">${icon('document-text')}Skipped</span>` };
function btRow(x,mode,result){ const dt=nfFmt(nfDate(x.date)); const lab=mode==='date'?`<span class="b">${x.time}</span> · ${dt}`:`<span class="b">${dt}</span> · ${x.time}`; const tg=BT_TAG[result&&x.state==='skip'?'skipped':x.state]();
  if(result&&x.id) return `<li class="bl-${x.state}"><button class="bl-go" data-act="batchOpen" data-arg="${x.id}" data-fid="bo-${x.id}"><span class="bl-t"><span class="vh">Open </span>${lab}</span><span class="bl-r">${tg}${icon('chevron-right','muted')}</span></button></li>`;
  return `<li class="bl-${x.state}"><span class="bl-t">${lab}</span>${tg}</li>`; }
function batchBlock(bi,E){ if(!bi) return ''; const av=bi.av; if(!av.date&&!av.up) return ''; const f=nf(), d=nfDate(f.date), off=S.net==='offline', b=bt(), max=av.upDates.length;
  const r=(val,label,hint,dis)=>`<label class="pick"><input type="radio" name="bm" value="${val}" data-in="batchMode" data-fid="bm-${val}" ${bi.mode===val?'checked':''} ${dis?'disabled':''}><span><span class="b">${label}</span><br><span class="small muted">${hint}</span></span></label>`;
  const opts=r('one','This service only',esc(S.newSvc)+', '+nfFmt(d))
    +(av.date?r('date','All sessions on this date',off?'Needs a connection.':av.sessions.length+' '+esc(av.p.name)+' sessions on '+nfFmt(d)+': '+av.sessions.map(x=>x.time).join(', '),off):'')
    +(av.up?(av.course?r('up','All remaining sessions of this course',off?'Needs a connection.':max+' sessions, '+nfFmt(nfDate(av.upDates[0]))+' to '+nfFmt(nfDate(av.upDates[max-1])),off):r('up','Upcoming dates',off?'Needs a connection.':'This date and the ones after it for '+esc(S.newSvc),off)):'');
  const count=bi.mode==='up'&&!av.course?`<div class="field bt-n"><label class="lab" for="bt-n">Number of dates<span class="hint">Rock has ${max} coming up</span></label><div class="stepper"><button type="button" data-act="batchStep" data-arg="-1" data-fid="bn-dn" aria-label="One date fewer" ${bi.n<=2?'disabled':''}>${icon('minus')}</button><input id="bt-n" inputmode="numeric" value="${b.bad?esc(b.raw):bi.n}" data-in="batchCount" data-fid="bn" ${E.count?'aria-invalid="true" aria-describedby="e-count"':'aria-describedby="bt-n-h"'}><button type="button" data-act="batchStep" data-arg="1" data-fid="bn-up" aria-label="One date more" ${bi.n>=max?'disabled':''}>${icon('plus')}</button></div>${errLine('e-count',E.count)}<p class="small muted" id="bt-n-h" style="margin-top:4px">Counts ${nfFmt(d)} as the first date.</p></div>`:'';
  let prev='';
  if(bi.mode!=='one'){ const sum=!bi.nNew?`<p class="note">${icon('information-circle')}<span><span class="b">Nothing to create.</span> ${bi.items.length===2?'Both':'All '+bi.items.length} already have a runsheet.</span></p>`
      :`<p class="med"><span class="b">${pl(bi.nNew,'runsheet')} will be created.</span>${bi.nSkip?' <span class="muted">'+bi.nSkip+' already '+(bi.nSkip===1?'has':'have')+' a runsheet and '+(bi.nSkip===1?'is left as it is':'are left as they are')+'.</span>':''}</p>`;
    prev=`<div class="field" role="group" aria-labelledby="bp-h"><span class="lab" id="bp-h">What will be created</span><div aria-live="polite">${sum}</div><ul class="blist">${bi.items.map(x=>btRow(x,bi.mode,false)).join('')}</ul></div>`; }
  return `<fieldset class="field"><legend class="lab">Create for</legend>${opts}</fieldset>${count}${prev}`; }
function batchSheet(){ const R=S.batchRun, its=R.items, off=S.net==='offline'; const done=its.filter(x=>x.state==='done').length, fail=its.filter(x=>x.state==='fail').length, skip=its.filter(x=>x.state==='skip').length;
  const list=res=>`<ul class="blist" style="margin-top:12px">${its.map(x=>btRow(x,R.mode,res)).join('')}</ul>`;
  if(R.phase==='run'){ const prog='Creating '+R.k+' of '+R.round.length;
    return `<div class="scrim"></div><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sh-h" aria-busy="true"><div class="sheet-h" style="min-height:60px"><h2 id="sh-h" tabindex="-1">Creating runsheets</h2></div><div class="sheet-b"><p class="med"><span class="b" role="status">${prog}.</span> <span class="muted">Keep this open until it finishes.</span></p>${list(false)}</div><div class="sheet-f"><button class="btn btn-p" aria-busy="true" disabled>${icon('arrow-path','spin')}${prog}</button></div></div>`; }
  const title=fail?(done?done+' created, '+fail+' not created':'Nothing was created'):pl(done,'runsheet')+' created';
  const alert=fail?`<div class="note bad" role="alert" style="margin-bottom:16px">${icon('exclamation-triangle')}<div><div class="b">Rock did not accept ${fail===1?'1 runsheet':fail+' runsheets'}.</div><div>${done?'The ones marked Created are saved. Try again for the rest.':'Nothing was changed. Your choices are kept if you close this.'}</div></div></div>`:'';
  const sum=fail?'':`<p class="med">Each one starts from the template and is visible to people with access.${skip?' <span class="muted">'+skip+' skipped because '+(skip===1?'it already has':'they already have')+' a runsheet.</span>':''}</p>`;
  const foot=fail?`<button class="btn" data-act="close">Done</button><button class="btn btn-p" data-act="batchRetry" ${off?'disabled':''}>${icon('arrow-path')}Try again (${fail})</button>`:`<button class="btn btn-p" data-act="close">Done</button>`;
  return sheetWrap(title, `${alert}${sum}${list(true)}${done||skip?'<p class="small muted" style="margin-top:12px">Open one to start planning.</p>':''}${fail&&off?'<p class="small muted" style="margin-top:12px">Trying again needs a connection.</p>':''}`, foot); }
function btReset(){ const any=S.batchRun.items.some(x=>x.state==='done'); clearTimeout(btTick.t); S.batchRun=null; if(any){ S.nf=null; S.newSvc=''; S.batch=null; } }
function btAdd(x){ const f=S.batchRun.form; const id='b'+(SERVICES.length+1); const t=x.time.match(/(\d+):(\d+) (AM|PM)/); const st=((Number(t[1])%12)+(t[3]==='PM'?12:0))*60+Number(t[2])-60;
  SERVICES.push({id,name:x.name,time:x.time,date:x.date,campus:f.campus,kind:f.type==='Events'?'Other':f.type,start:st,venue:f.type==='Grow'?'Room 3':'Main Auditorium',rock:'linked',fresh:true}); return id; }
function btStart(){ const R=S.batchRun; R.phase='run'; R.round=R.items.filter(x=>x.state==='wait'); R.k=0; btTick(); }
function btTick(){ const R=S.batchRun; if(!R) return; const prev=R.round[R.k-1];
  if(prev){ const failAll=qs.get('batchfail')==='all'&&!R.retried; if(failAll||(S.scen.saveFail&&R.k===R.round.length)) prev.state='fail'; else { prev.state='done'; prev.id=btAdd(prev); } }
  const cur=R.round[R.k]; if(cur){ cur.state='busy'; R.k++; render({focus:'#sh-h',sheetTop:R.k===1}); if(qs.get('batchhold')!==String(R.k)) btTick.t=setTimeout(btTick,800); } else { R.phase='done'; render({focus:'#sh-h',sheetTop:true}); } }
document.addEventListener('input', e=>{ const el=e.target, k=el.dataset&&el.dataset.in; if(!k) return;
  if(k==='newSvc'||k==='nf:type'||k==='nf:date'||k==='nf:campus'){ S.batch=null; return; }
  if(k==='batchMode'){ bt().mode=el.value; S.formErr=false; return render(); }
  if(k==='batchCount'){ const b=bt(), max=btAvail().upDates.length, v=el.value.trim(), n=Number(v); b.bad=!(/^\d+$/.test(v)&&n>=2&&n<=max); b.raw=v; if(!b.bad){ b.count=n; if(S.formErr&&S.formErr.count) S.formErr=false; } render(); const i=document.querySelector('[data-fid=bn]'); if(i){ i.focus(); i.setSelectionRange(i.value.length,i.value.length); } } });

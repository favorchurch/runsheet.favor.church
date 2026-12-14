// Sign-in and access gate. Mock only: no authentication is implemented.
function brandMark(cls, onDark){ return typeof LOGO_MARK==='string' ? (onDark?LOGO_MARK.replace('#173C25','#e8eee5'):LOGO_MARK).replace('<svg','<svg class="'+(cls||'')+'" aria-hidden="true"') : ''; }
function SignIn(){ const g=S.gate||'out'; const who=person(me().person); const email=who.name.toLowerCase().replace(/[^a-z]+/g,'.').replace(/^\.|\.$/g,'')+'@example.org';
  let body;
  if(g==='out'||g==='busy') body=`<h1>Sign in</h1><p class="lead">Use your Rock account. It is the same sign-in as other Favor Church apps.</p>
    ${S.net==='offline'?`<p class="note warn" role="status">${icon('signal-slash')}<span>You are offline. Signing in needs a connection.</span></p>`:''}
    <button class="btn btn-p btn-w" data-act="signIn" ${g==='busy'?'aria-busy="true" disabled':''} ${S.net==='offline'?'disabled':''}>${g==='busy'?icon('arrow-path','spin')+'Opening sign-in':'Sign in with Rock'}</button>
    <p class="small muted">You get a one-time code at the email on your Rock profile. No password to remember.</p>`;
  else if(g==='failed') body=`<h1>We could not check your access</h1><p class="lead">You are signed in, but Rock did not answer when we looked up your teams. Nothing is wrong with your account.</p>
    <p class="small muted">Signed in as <span class="wrap" style="color:var(--ink)">${email}</span></p>
    <button class="btn btn-p btn-w" data-act="signIn">${icon('arrow-path')}Try again</button><button class="btn btn-w" data-act="gate" data-arg="out">Sign out</button>`;
  else body=`<h1>This account has no Runsheet access</h1><p class="lead">Runsheet is for people on a Favor Church ministry team. Your sign-in worked, but this email is not on a team in Rock.</p>
    <p class="small muted">Signed in as <span class="wrap" style="color:var(--ink)">${email}</span></p>
    <p class="note">${icon('information-circle')}<span>If you serve on a team, ask your team leader to check the email on your Rock profile, then sign in again.</span></p>
    <button class="btn btn-w" data-act="gate" data-arg="out">Sign in with a different email</button>`;
  return `<div class="signin"><div class="signin-brand"><img class="signin-logo" src="logo/runsheet-lockup.svg" alt="Runsheet Studio" width="417" height="261"><p class="signin-tag">Service plans and serving schedules for Favor Church.</p></div>
    <main class="signin-main" id="main"><div class="signin-box">${body}</div><div class="signin-foot"><img src="favor-logo.png" alt="Favor Church" width="28" height="28"><span class="small muted">Favor Church</span></div></main>${overlays()}</div>`; }

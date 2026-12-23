(() => {
  const signinTab=document.getElementById('signinTab');
  const signupTab=document.getElementById('signupTab');
  const signinPanel=document.getElementById('signinPanel');
  const signupPanel=document.getElementById('signupPanel');
  const signinNote=document.getElementById('signinNote');
  const signupNote=document.getElementById('signupNote');

  function showView(view){
    const signingIn=view==='signin';
    signinPanel.hidden=!signingIn;
    signupPanel.hidden=signingIn;
    signinTab.classList.toggle('active',signingIn);
    signupTab.classList.toggle('active',!signingIn);
    signinTab.setAttribute('aria-selected',String(signingIn));
    signupTab.setAttribute('aria-selected',String(!signingIn));
    if(signingIn)signinNote.textContent='';
    else signupNote.textContent='';
    history.replaceState(null,'',signingIn?'#signin':'#create-account');
  }
  signinTab.addEventListener('click',()=>showView('signin'));
  signupTab.addEventListener('click',()=>showView('signup'));
  document.querySelectorAll('[data-switch]').forEach(link=>{
    link.addEventListener('click',event=>{
      event.preventDefault();
      showView(link.dataset.switch);
    });
  });
  document.querySelectorAll('.show-password').forEach(button=>{
    button.addEventListener('click',()=>{
      const input=document.getElementById(button.dataset.target);
      const visible=input.type==='password';
      input.type=visible?'text':'password';
      button.textContent=visible?'Hide':'Show';
      button.setAttribute('aria-label',visible?'Hide password':'Show password');
    });
  });
  document.getElementById('signinForm').addEventListener('submit',event=>{
    event.preventDefault();
    signinNote.textContent='Sign-in is not active yet. Connect Supabase Auth to enable account access.';
  });
  document.getElementById('signupForm').addEventListener('submit',event=>{
    event.preventDefault();
    signupNote.textContent='Account creation is not active yet. Connect Supabase Auth to enable registration.';
  });
  document.getElementById('forgotLink').addEventListener('click',event=>{
    event.preventDefault();
    signinNote.textContent='Password recovery will be enabled when Supabase Auth is connected.';
  });
  showView(location.hash==='#create-account'?'signup':'signin');
})();
(() => {
  const toggle=document.getElementById('navToggle');
  const nav=document.getElementById('siteNav');
  if(toggle&&nav){
    toggle.addEventListener('click',()=>{
      const open=nav.classList.toggle('open');
      toggle.setAttribute('aria-expanded',String(open));
    });
    nav.querySelectorAll('a').forEach(link=>link.addEventListener('click',()=>{
      nav.classList.remove('open');
      toggle.setAttribute('aria-expanded','false');
    }));
  }

  /* Highlight active page in multi-page navigation */
  const normalizePath=p=>{
    const clean=(p||'/').replace(/\/+$/,'')||'/';
    if(clean==='/index.html')return '/';
    return clean.replace(/\.html$/,'');
  };
  const currentPath=normalizePath(window.location.pathname);
  document.querySelectorAll('.site-nav .nav-link').forEach(link=>{
    try{
      const url=new URL(link.getAttribute('href')||'/',window.location.origin);
      const active=normalizePath(url.pathname)===currentPath;
      link.classList.toggle('active',active);
      if(active)link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }catch{}
  });

  /* Features page category filtering */
  const filterButtons=document.querySelectorAll('.filter-btn[data-filter]');
  const featureCards=document.querySelectorAll('.feature-card[data-category]');
  if(filterButtons.length&&featureCards.length){
    filterButtons.forEach(btn=>{
      btn.addEventListener('click',()=>{
        const selected=btn.dataset.filter;
        filterButtons.forEach(b=>{
          const isMatch=b===btn;
          b.classList.toggle('active',isMatch);
          b.setAttribute('aria-pressed',String(isMatch));
        });
        featureCards.forEach(card=>{
          const show=selected==='all'||card.dataset.category===selected;
          card.hidden=!show;
        });
      });
    });
  }

  /* Contact page inquiry form validation & confirmation */
  const contactForm=document.getElementById('contactForm');
  const contactStatus=document.getElementById('contactStatus');
  if(contactForm&&contactStatus){
    contactForm.addEventListener('submit',event=>{
      event.preventDefault();
      if(!contactForm.checkValidity()){
        contactForm.reportValidity();
        return;
      }
      const name=(document.getElementById('contactName')?.value||'').trim();
      const email=(document.getElementById('contactEmail')?.value||'').trim();
      const topic=(document.getElementById('contactTopic')?.value||'').trim();
      contactStatus.textContent=`Thank you, ${name}. Your ${topic.toLowerCase()} note from ${email} has been validated. Use Sign in or Create account to access the workspace directly.`;
      contactForm.reset();
    });
  }

  /* Smooth page transition loading overlay across public pages */
  const PAGE_LOAD_LABELS={
    '/':'Loading Home...',
    '/about':'Loading About Us...',
    '/features':'Loading Features...',
    '/contact':'Loading Contact...',
    '/auth':'Opening Account Access...',
    '/workspace':'Opening Workspace...'
  };
  let loaderEl=null,barEl=null,navTimer=null;
  const ensureLoader=()=>{
    if(!barEl){
      barEl=document.createElement('div');
      barEl.className='site-progress-bar';
      barEl.setAttribute('aria-hidden','true');
      document.body.appendChild(barEl);
    }
    if(!loaderEl){
      loaderEl=document.createElement('div');
      loaderEl.className='site-page-loader';
      loaderEl.setAttribute('aria-live','polite');
      loaderEl.setAttribute('aria-busy','false');
      loaderEl.innerHTML='<div class="site-loader-emblem" aria-hidden="true"><span class="site-loader-ring"></span><span class="site-loader-cross"></span></div><div class="site-loader-text">Loading...</div>';
      document.body.appendChild(loaderEl);
    }
  };
  const showPageLoader=label=>{
    ensureLoader();
    const txt=loaderEl.querySelector('.site-loader-text');
    if(txt)txt.textContent=label||'Loading...';
    barEl.classList.remove('done');
    barEl.classList.add('active');
    loaderEl.classList.add('show');
    loaderEl.setAttribute('aria-busy','true');
  };
  const hidePageLoader=()=>{
    if(navTimer){clearTimeout(navTimer);navTimer=null;}
    if(barEl){barEl.classList.remove('active');barEl.classList.remove('done');}
    if(loaderEl){loaderEl.classList.remove('show');loaderEl.setAttribute('aria-busy','false');}
  };
  window.addEventListener('pageshow',hidePageLoader);
  document.addEventListener('click',event=>{
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    const link=event.target.closest('a[href]');
    if(!link)return;
    if(link.target&&link.target!=='_self')return;
    if(link.hasAttribute('download'))return;
    const rawHref=link.getAttribute('href')||'';
    if(!rawHref||rawHref.startsWith('#')||/^(mailto:|tel:|javascript:)/i.test(rawHref))return;
    let url;
    try{url=new URL(rawHref,window.location.origin);}catch{return;}
    if(url.origin!==window.location.origin)return;
    if(url.pathname===window.location.pathname&&url.search===window.location.search)return;
    event.preventDefault();
    const key=normalizePath(url.pathname);
    showPageLoader(PAGE_LOAD_LABELS[key]||'Loading page...');
    if(navTimer)clearTimeout(navTimer);
    navTimer=setTimeout(()=>{window.location.assign(url.href);},160);
  });
})();
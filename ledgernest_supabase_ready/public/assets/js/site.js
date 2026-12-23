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
  const sections=['home','about','features','contact']
    .map(id=>document.getElementById(id)).filter(Boolean);
  if('IntersectionObserver' in window){
    const observer=new IntersectionObserver(entries=>{
      entries.forEach(entry=>{
        if(entry.isIntersecting){
          document.querySelectorAll('.site-nav .nav-link').forEach(a=>{
            a.classList.toggle('active',a.getAttribute('href')==='#'+entry.target.id);
          });
        }
      });
    },{rootMargin:'-35% 0px -55% 0px'});
    sections.forEach(section=>observer.observe(section));
  }
})();
(() => {
  const root = document.documentElement;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

  /* Mark elements for scroll reveals and give siblings a stagger index. */
  const groups = [
    ['.section-head h2', 'rv-wipe'],
    ['.section-intro', 'rv'],
    ['.about-grid .card', 'rv'],
    ['.role-grid .card', 'rv'],
    ['.home-pages-grid .card', 'rv'],
    ['.feature-grid .feature-card', 'rv'],
    ['.band span, .band i', 'rv'],
    ['.contact-panel', 'rv'],
    ['.contact-panel h2, .contact-panel > p, .contact-actions', 'rv'],
    ['.site-footer', 'rv']
  ];
  const targets = [];
  groups.forEach(([selector, cls]) => {
    const seen = new Map();
    document.querySelectorAll(selector).forEach(el => {
      if (el.classList.contains('rv') || el.classList.contains('rv-wipe')) return;
      const parent = el.parentElement;
      const i = seen.get(parent) || 0;
      seen.set(parent, i + 1);
      el.classList.add(cls);
      if (cls === 'rv') el.style.setProperty('--i', String(i));
      targets.push(el);
    });
  });

  if (reduce || !('IntersectionObserver' in window)) {
    targets.forEach(el => el.classList.add('in'));
  } else {
    /* A clipped element has no visible area, so wipe headings are triggered by their parent. */
    const owners = new Map();
    const io = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        (owners.get(entry.target) || []).forEach(el => el.classList.add('in'));
        io.unobserve(entry.target);
      });
    }, { threshold: 0.18, rootMargin: '0px 0px -6% 0px' });
    targets.forEach(el => {
      const watched = el.classList.contains('rv-wipe') ? el.parentElement : el;
      if (!owners.has(watched)) { owners.set(watched, []); io.observe(watched); }
      owners.get(watched).push(el);
    });
  }

  /* Split the hero headline into letters for the staggered entrance. */
  const main = document.querySelector('.hero-title-main');
  if (main && !reduce) {
    const text = main.textContent.trim();
    main.textContent = '';
    const label = document.createElement('span');
    label.className = 'sr-only';
    label.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap';
    label.textContent = text;
    main.appendChild(label);
    [...text].forEach((char, i) => {
      const span = document.createElement('span');
      span.setAttribute('aria-hidden', 'true');
      span.className = char === ' ' ? 'sp' : 'ch';
      span.style.setProperty('--c', String(i));
      span.textContent = char === ' ' ? '\u00a0' : char;
      main.appendChild(span);
    });
  }

  /* Scroll-driven effects: header state, progress line, hero + section parallax. */
  const header = document.querySelector('.site-header');
  const hero = document.getElementById('home');
  const sections = [...document.querySelectorAll('.section')];
  const bar = document.createElement('div');
  bar.className = 'scroll-progress';
  bar.setAttribute('aria-hidden', 'true');
  document.body.appendChild(bar);

  let ticking = false;
  function update() {
    ticking = false;
    const y = window.scrollY;
    const vh = window.innerHeight;
    const max = document.documentElement.scrollHeight - vh;
    if (header) header.classList.toggle('scrolled', y > 24);
    bar.style.setProperty('--prog', max > 0 ? clamp(y / max, 0, 1).toFixed(4) : '0');
    if (reduce) return;
    if (hero) hero.style.setProperty('--p', clamp(y / hero.offsetHeight, 0, 1).toFixed(4));
    sections.forEach(section => {
      const r = section.getBoundingClientRect();
      if (r.bottom < -200 || r.top > vh + 200) return;
      section.style.setProperty('--sp', clamp((r.top + r.height / 2 - vh / 2) / vh, -1, 1).toFixed(4));
    });
  }
  function onScroll() {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  update();

  /* Pointer spotlight on cards (fine pointers only). */
  if (!reduce && window.matchMedia('(hover: hover)').matches) {
    document.querySelectorAll('.card, .feature-card').forEach(card => {
      card.addEventListener('pointermove', e => {
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
        card.style.setProperty('--my', (e.clientY - r.top) + 'px');
      });
    });
  }
})();

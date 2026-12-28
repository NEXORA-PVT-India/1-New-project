(() => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

  /* Smooth in-page anchor navigation without slowing down wheel/trackpad scrolling */
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a[href^="#"]');
    if (!link) return;
    const hash = link.getAttribute('href');
    if (!hash || hash === '#') return;
    const target = document.querySelector(hash);
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    if (history.pushState) history.pushState(null, '', hash);
  });

  /* Mark elements for scroll reveals and give siblings a stagger index. */
  const groups = [
    ['.section-head h2', 'rv-wipe'],
    ['.section-intro', 'rv'],
    ['.about-grid .card', 'rv'],
    ['.role-grid .card', 'rv'],
    ['.home-pages-grid .card', 'rv'],
    ['.feature-grid .feature-card', 'rv'],
    ['.contact-panel', 'rv'],
    ['.contact-panel h2, .contact-panel > p, .contact-actions', 'rv'],
    ['.site-footer', 'rv']
  ];
  const targets = [];
  groups.forEach(([selector, cls]) => {
    const seen = new Map();
    document.querySelectorAll(selector).forEach((el) => {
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
    targets.forEach((el) => el.classList.add('in'));
  } else {
    /* A clipped element has no visible area, so wipe headings are triggered by their parent. */
    const owners = new Map();
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        (owners.get(entry.target) || []).forEach((el) => el.classList.add('in'));
        io.unobserve(entry.target);
      });
    }, { threshold: 0.14, rootMargin: '0px 0px -4% 0px' });
    targets.forEach((el) => {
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

  /* Split subpage hero headings (.page-hero h1) into word-safe staggered letters while keeping .script intact. */
  const pageTitle = document.querySelector('.page-hero h1');
  if (pageTitle && !reduce) {
    const fullText = pageTitle.textContent.replace(/\s+/g, ' ').trim();
    if (fullText) pageTitle.setAttribute('aria-label', fullText);
    const nodes = [...pageTitle.childNodes];
    pageTitle.textContent = '';
    let charIdx = 0;
    nodes.forEach((node) => {
      if (node.nodeType === 3) {
        const parts = node.textContent.split(/(\s+)/);
        parts.forEach((part) => {
          if (!part) return;
          if (/^\s+$/.test(part)) {
            pageTitle.appendChild(document.createTextNode(' '));
          } else {
            const word = document.createElement('span');
            word.className = 'wd';
            word.setAttribute('aria-hidden', 'true');
            [...part].forEach((ch) => {
              const span = document.createElement('span');
              span.className = 'ch';
              span.style.setProperty('--c', String(charIdx++));
              span.textContent = ch;
              word.appendChild(span);
            });
            pageTitle.appendChild(word);
          }
        });
      } else {
        if (node.nodeType === 1) node.setAttribute('aria-hidden', 'true');
        pageTitle.appendChild(node);
      }
    });
  }

  /* Scroll-driven effects with cached geometry (zero layout thrash inside scroll loop). */
  const header = document.querySelector('.site-header');
  const hero = document.getElementById('home');
  const sections = [...document.querySelectorAll('.section')];
  const bar = document.createElement('div');
  bar.className = 'scroll-progress';
  bar.setAttribute('aria-hidden', 'true');
  document.body.appendChild(bar);

  let vh = window.innerHeight || 1;
  let scrollMax = 1;
  let heroHeight = 1;
  let sectionMetrics = [];
  let isScrolled = false;
  let lastProg = -1;
  let lastHeroP = -1;
  let ticking = false;
  let measurePending = false;

  function measure() {
    measurePending = false;
    vh = window.innerHeight || 1;
    scrollMax = Math.max(0, document.documentElement.scrollHeight - vh);
    heroHeight = hero ? Math.max(1, hero.offsetHeight) : 1;
    const baseY = window.scrollY || 0;
    sectionMetrics = sections.map((el) => {
      const r = el.getBoundingClientRect();
      return {
        el,
        top: r.top + baseY,
        height: r.height,
        lastSp: null
      };
    });
    update();
  }

  function scheduleMeasure() {
    if (!measurePending) {
      measurePending = true;
      requestAnimationFrame(measure);
    }
  }

  function update() {
    ticking = false;
    const y = window.scrollY || 0;

    const nextScrolled = y > 24;
    if (header && nextScrolled !== isScrolled) {
      isScrolled = nextScrolled;
      header.classList.toggle('scrolled', nextScrolled);
    }

    const prog = scrollMax > 0 ? clamp(y / scrollMax, 0, 1) : 0;
    if (Math.abs(prog - lastProg) > 0.0005) {
      lastProg = prog;
      bar.style.setProperty('--prog', prog.toFixed(4));
    }

    if (reduce) return;

    if (hero) {
      const hp = clamp(y / heroHeight, 0, 1);
      if (Math.abs(hp - lastHeroP) > 0.001) {
        lastHeroP = hp;
        hero.style.setProperty('--p', hp.toFixed(4));
      }
    }

    for (let i = 0; i < sectionMetrics.length; i++) {
      const s = sectionMetrics[i];
      const top = s.top - y;
      const bottom = top + s.height;
      if (bottom < -220 || top > vh + 220) continue;
      const sp = clamp((top + s.height / 2 - vh / 2) / vh, -1, 1);
      const rounded = Math.round(sp * 500) / 500;
      if (rounded !== s.lastSp) {
        s.lastSp = rounded;
        s.el.style.setProperty('--sp', String(rounded));
      }
    }
  }

  function onScroll() {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', scheduleMeasure, { passive: true });
  window.addEventListener('load', scheduleMeasure, { passive: true });
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(scheduleMeasure);
    ro.observe(document.body);
  }
  measure();

  /* Pointer spotlight on cards (fine pointers only, rAF-throttled). */
  if (!reduce && window.matchMedia('(hover: hover)').matches) {
    document.querySelectorAll('.card, .feature-card').forEach((card) => {
      let raf = 0;
      let px = 0;
      let py = 0;
      card.addEventListener('pointermove', (e) => {
        px = e.clientX;
        py = e.clientY;
        if (raf) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          const r = card.getBoundingClientRect();
          card.style.setProperty('--mx', (px - r.left) + 'px');
          card.style.setProperty('--my', (py - r.top) + 'px');
        });
      }, { passive: true });
    });
  }
})();

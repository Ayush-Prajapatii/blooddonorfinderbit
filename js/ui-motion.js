/* ==========================================================================
   Blood Donor Finder — Shared UI Motion & Icon Controller
   Integrates local Lucide (1.87.0) and GSAP + ScrollTrigger (3.13.0).
   All sections remain visible if JavaScript, Lucide, or GSAP fails to load.
   ========================================================================== */
(() => {
  const prefersReducedMotion = () =>
    Boolean(
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );

  let gsapInitialized = false;
  let matchMediaContext = null;

  /**
   * Renders un-upgraded [data-lucide] placeholders within a root element.
   */
  function refreshLucideIcons(root = document) {
    if (!root || typeof window.lucide?.createIcons !== 'function') return;
    const scope = root instanceof Element || root instanceof Document ? root : document;
    const targets = scope.querySelectorAll('[data-lucide]');
    if (!targets.length) return;

    try {
      window.lucide.createIcons({
        root: scope,
        attrs: {
          'stroke-width': '1.75',
          'aria-hidden': 'true'
        }
      });
    } catch (error) {
      console.error('Lucide icon initialization skipped:', error.message);
    }
  }

  /**
   * Builds a clean, restrained empty-state illustration block using the crimson/slate palette.
   */
  function createEmptyStateGraphic(kind, messageText) {
    const wrapper = document.createElement('div');
    wrapper.className = 'empty-state-box';

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 120 72');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('class', 'empty-state-svg');
    svg.setAttribute('aria-hidden', 'true');

    if (kind === 'donors') {
      svg.innerHTML = `
        <rect x="18" y="10" width="84" height="52" rx="12" fill="#fff1f4" stroke="#fecdd3" stroke-width="1.5"/>
        <circle cx="56" cy="36" r="14" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.75"/>
        <line x1="66" y1="46" x2="77" y2="57" stroke="#9e193c" stroke-width="2.2" stroke-linecap="round"/>
        <path d="M56 29c0 0-5 5.4-5 8.5a5 5 0 0 0 10 0C61 34.4 56 29 56 29Z" fill="#ffe4ea" stroke="#9e193c" stroke-width="1.5"/>
      `;
    } else {
      svg.innerHTML = `
        <rect x="24" y="10" width="72" height="52" rx="12" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1.5"/>
        <rect x="44" y="6" width="32" height="10" rx="4" fill="#fff1f4" stroke="#fecdd3" stroke-width="1.5"/>
        <line x1="38" y1="30" x2="82" y2="30" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round"/>
        <line x1="38" y1="40" x2="70" y2="40" stroke="#e2e8f0" stroke-width="2" stroke-linecap="round"/>
        <circle cx="80" cy="46" r="10" fill="#ecfdf5" stroke="#bbf7d0" stroke-width="1.5"/>
        <polyline points="75.5 46 78.5 49 84.5 43" stroke="#15803d" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      `;
    }

    const text = document.createElement('p');
    text.className = 'empty-state-text';
    text.textContent = messageText;

    wrapper.append(svg, text);
    return wrapper;
  }

  /**
   * Splits [data-blur-text] headings into visual word spans while preserving screen-reader aria-label.
   */
  function splitHeadingWords(heading) {
    if (!heading || heading.dataset.gsapWordsReady === 'true') {
      return Array.from(heading ? heading.querySelectorAll('.gsap-word') : []);
    }

    const accessibleText = heading.textContent.replace(/\s+/g, ' ').trim();
    if (!accessibleText) return [];

    heading.setAttribute('aria-label', accessibleText);
    heading.dataset.gsapWordsReady = 'true';

    const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let current;
    while ((current = walker.nextNode())) {
      if (current.textContent.trim()) textNodes.push(current);
    }

    const createdWords = [];
    textNodes.forEach((node) => {
      const parts = node.textContent.split(/(\s+)/);
      const fragment = document.createDocumentFragment();

      parts.forEach((part) => {
        if (!part) return;
        if (/^\s+$/.test(part)) {
          fragment.appendChild(document.createTextNode(' '));
          return;
        }
        const span = document.createElement('span');
        span.className = 'gsap-word';
        span.setAttribute('aria-hidden', 'true');
        span.textContent = part;
        createdWords.push(span);
        fragment.appendChild(span);
      });

      node.parentNode.replaceChild(fragment, node);
    });

    return createdWords;
  }

  /**
   * Animates dynamically rendered card sequences smoothly without delaying visibility on failure.
   */
  function animateCards(elements, options = {}) {
    const items = Array.from(elements || []);
    if (!items.length || prefersReducedMotion() || typeof window.gsap === 'undefined') {
      return;
    }

    window.gsap.killTweensOf(items);
    window.gsap.from(items, {
      y: options.y ?? 10,
      opacity: 0,
      duration: options.duration ?? 0.34,
      stagger: { amount: options.staggerAmount ?? 0.2, from: 'start' },
      ease: 'power2.out',
      clearProps: 'transform,opacity'
    });
  }

  /**
   * Animates a newly shown inline panel/form without moving Turnstile or breaking [hidden].
   */
  function animateReveal(element) {
    if (!element || element.hidden || prefersReducedMotion() || typeof window.gsap === 'undefined') {
      return;
    }
    window.gsap.killTweensOf(element);
    window.gsap.fromTo(
      element,
      { y: 8, opacity: 0 },
      {
        y: 0,
        opacity: 1,
        duration: 0.24,
        ease: 'power2.out',
        clearProps: 'transform,opacity'
      }
    );
  }

  /**
   * Animates a numeric statistic from its current displayed value to targetValue.
   */
  function countUp(el, targetValue) {
    if (!el) return;
    const numericTarget = Number(targetValue);
    if (!Number.isFinite(numericTarget)) {
      el.textContent = String(targetValue ?? '0');
      return;
    }

    const prevRaw = el.dataset.countedValue ?? el.textContent;
    const startVal = Number.isFinite(Number(prevRaw)) ? Number(prevRaw) : 0;
    el.dataset.countedValue = String(numericTarget);

    if (
      prefersReducedMotion() ||
      typeof window.gsap === 'undefined' ||
      startVal === numericTarget
    ) {
      el.textContent = String(numericTarget);
      return;
    }

    const proxy = { value: startVal };
    window.gsap.killTweensOf(proxy);
    window.gsap.to(proxy, {
      value: numericTarget,
      duration: 0.6,
      ease: 'power2.out',
      snap: { value: 1 },
      onUpdate: () => {
        el.textContent = String(Math.round(proxy.value));
      },
      onComplete: () => {
        el.textContent = String(numericTarget);
      }
    });
  }

  /**
   * Initializes GSAP and ScrollTrigger choreography cleanly (idempotent per page load).
   */
  function initMotion() {
    if (gsapInitialized) return;
    if (typeof window.gsap === 'undefined' || typeof window.ScrollTrigger === 'undefined') {
      return;
    }

    gsapInitialized = true;
    const { gsap, ScrollTrigger } = window;
    gsap.registerPlugin(ScrollTrigger);

    if (matchMediaContext) {
      matchMediaContext.revert();
    }

    matchMediaContext = gsap.matchMedia();

    matchMediaContext.add('(prefers-reduced-motion: no-preference)', () => {
      // 1. Homepage Hero Timeline
      const heroBand = document.querySelector('.hero-band');
      if (heroBand) {
        const heroHeading = heroBand.querySelector('#hero-title[data-blur-text]');
        const words = splitHeadingWords(heroHeading);

        const heroTl = gsap.timeline({
          defaults: { ease: 'power3.out' }
        });

        const eyebrow = heroBand.querySelector('.hero-copy .eyebrow-badge');
        const lead = heroBand.querySelector('.hero-lead');
        const actions = heroBand.querySelector('.hero-actions');
        const trustRow = heroBand.querySelector('.hero-trust-row');
        const heroPanel = heroBand.querySelector('.hero-panel');
        const chips = heroBand.querySelectorAll('.hero-panel .blood-chip');

        if (eyebrow) {
          heroTl.from(eyebrow, { y: 8, opacity: 0, duration: 0.3, clearProps: 'transform,opacity' });
        }
        if (words.length) {
          heroTl.from(
            words,
            {
              y: 12,
              opacity: 0,
              filter: 'blur(5px)',
              duration: 0.4,
              stagger: 0.04,
              clearProps: 'transform,opacity,filter'
            },
            eyebrow ? '<0.08' : 0
          );
        }
        const copyBlocks = [lead, actions, trustRow].filter(Boolean);
        if (copyBlocks.length) {
          heroTl.from(
            copyBlocks,
            {
              y: 10,
              opacity: 0,
              duration: 0.35,
              stagger: 0.06,
              clearProps: 'transform,opacity'
            },
            '<0.14'
          );
        }
        if (heroPanel) {
          heroTl.from(
            heroPanel,
            { y: 14, opacity: 0, duration: 0.42, clearProps: 'transform,opacity' },
            '<0.1'
          );
        }
        if (chips.length) {
          heroTl.from(
            chips,
            {
              scale: 0.96,
              opacity: 0,
              duration: 0.26,
              stagger: 0.025,
              clearProps: 'transform,opacity'
            },
            '<0.12'
          );
        }

        // Subtle contour backdrop drift on desktop fine pointers
        const bgAccent = heroBand.querySelector('.hero-bg-accent');
        if (
          bgAccent &&
          window.matchMedia('(hover: hover) and (pointer: fine)').matches
        ) {
          gsap.to(bgAccent, {
            y: -12,
            ease: 'none',
            scrollTrigger: {
              trigger: heroBand,
              start: 'top top',
              end: 'bottom top',
              scrub: 0.6
            }
          });
        }
      }

      // 1b. Inner Public Page Header Entrance
      const pageHeader = document.querySelector('.page-header-band');
      if (pageHeader) {
        const headerChildren = pageHeader.querySelectorAll('.page-header-shell > *');
        if (headerChildren.length) {
          gsap.from(headerChildren, {
            y: 10,
            opacity: 0,
            duration: 0.36,
            stagger: 0.055,
            ease: 'power2.out',
            clearProps: 'transform,opacity'
          });
        }
      }

      // 1c. Authentication Page Card Entrance (preserving Turnstile & Google iframe stability)
      const authCard = document.querySelector('body.auth-page .auth-card');
      if (authCard) {
        const headerEls = authCard.querySelectorAll('.auth-card-header > *');
        const fieldEls = Array.from(
          authCard.querySelectorAll('form:not([hidden]) > .field, form:not([hidden]) > .auth-submit')
        );

        const authTl = gsap.timeline({
          defaults: { ease: 'power2.out' }
        });

        authTl.from(authCard, {
          y: 10,
          opacity: 0,
          duration: 0.32,
          clearProps: 'transform,opacity'
        });

        if (headerEls.length) {
          authTl.from(
            headerEls,
            {
              y: 6,
              opacity: 0,
              duration: 0.26,
              stagger: 0.045,
              clearProps: 'transform,opacity'
            },
            '<0.08'
          );
        }

        if (fieldEls.length) {
          authTl.from(
            fieldEls,
            {
              y: 6,
              opacity: 0,
              duration: 0.22,
              stagger: 0.03,
              clearProps: 'transform,opacity'
            },
            '<0.06'
          );
        }
      }

      // 1d. Dashboard, Account Settings & Admin Console Entrance
      if (document.body.classList.contains('dashboard-page')) {
        const panelHero = document.querySelector('.dashboard-welcome, .panel-header');
        const topCards = gsap.utils.toArray('.dashboard-profile-card, .settings-tabs');
        const statCards = gsap.utils.toArray('.dashboard-stat-card');
        const sections = gsap.utils.toArray('.dashboard-section, .panel-section').filter((el) => !el.hidden);

        const dashTl = gsap.timeline({
          defaults: { ease: 'power2.out' }
        });

        if (panelHero) {
          dashTl.from(panelHero, {
            y: 10,
            opacity: 0,
            duration: 0.34,
            clearProps: 'transform,opacity'
          });
        }

        if (topCards.length) {
          dashTl.from(
            topCards,
            {
              y: 8,
              opacity: 0,
              duration: 0.28,
              stagger: 0.05,
              clearProps: 'transform,opacity'
            },
            panelHero ? '<0.08' : 0
          );
        }

        if (statCards.length) {
          dashTl.from(
            statCards,
            {
              y: 10,
              opacity: 0,
              duration: 0.3,
              stagger: 0.045,
              clearProps: 'transform,opacity'
            },
            '<0.06'
          );
        }

        sections.forEach((section) => {
          if (section.querySelector('.dashboard-stats') || section.hasAttribute('data-settings-panel')) return;
          gsap.from(section, {
            y: 12,
            opacity: 0,
            duration: 0.34,
            ease: 'power2.out',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: section,
              start: 'top 90%',
              once: true
            }
          });
        });
      }

      // 2. Storytelling & Section Reveals via ScrollTrigger
      const revealSections = gsap.utils.toArray('[data-reveal]');
      revealSections.forEach((section) => {
        const headerEls = section.querySelectorAll(
          '.section-header, .section-header-row, .section-eyebrow, h2, .section-subtitle'
        );
        const cardEls = section.querySelectorAll(
          '.feature-card, .process-card, .about-card, .team-member, .registration-benefit'
        );
        const timeline = section.querySelector('.architecture-timeline');
        const timelineRail = section.querySelector('[data-timeline-rail]');
        const timelineItems = timeline ? timeline.querySelectorAll('li') : [];
        const formSectionTitles = section.querySelectorAll(
          '.registration-section-title, .emergency-section-title'
        );

        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: section,
            start: 'top 88%',
            once: true
          }
        });

        tl.from(section, {
          y: 14,
          opacity: 0,
          duration: 0.4,
          ease: 'power2.out',
          clearProps: 'transform,opacity'
        });

        if (headerEls.length && !cardEls.length && !timelineItems.length) {
          tl.from(
            headerEls,
            {
              y: 8,
              opacity: 0,
              duration: 0.3,
              stagger: 0.04,
              ease: 'power2.out',
              clearProps: 'transform,opacity'
            },
            '<0.08'
          );
        }

        if (cardEls.length) {
          tl.from(
            cardEls,
            {
              y: 14,
              opacity: 0,
              duration: 0.36,
              stagger: 0.07,
              ease: 'power2.out',
              clearProps: 'transform,opacity'
            },
            '<0.1'
          );
        }

        if (timelineRail) {
          tl.from(
            timelineRail,
            {
              scaleY: 0,
              transformOrigin: 'top center',
              duration: 0.48,
              ease: 'power2.out',
              clearProps: 'transform'
            },
            '<0.08'
          );
        }

        if (timelineItems.length) {
          tl.from(
            timelineItems,
            {
              x: -8,
              opacity: 0,
              duration: 0.32,
              stagger: 0.065,
              ease: 'power2.out',
              clearProps: 'transform,opacity'
            },
            '<0.08'
          );
        }

        if (formSectionTitles.length) {
          tl.from(
            formSectionTitles,
            {
              y: 6,
              opacity: 0,
              duration: 0.28,
              stagger: 0.06,
              ease: 'power2.out',
              clearProps: 'transform,opacity'
            },
            '<0.1'
          );
        }
      });

      // 3. Minimal SVG Coordination Graphic Reveal (if present)
      const storyVisuals = gsap.utils.toArray('[data-svg-reveal]');
      storyVisuals.forEach((el) => {
        gsap.from(el, {
          clipPath: 'inset(0 0 100% 0)',
          opacity: 0,
          duration: 0.5,
          ease: 'power2.out',
          clearProps: 'clipPath,opacity',
          scrollTrigger: {
            trigger: el,
            start: 'top 88%',
            once: true
          }
        });
      });
    });
  }

  window.BDFMotion = {
    prefersReducedMotion,
    refreshLucideIcons,
    createEmptyStateGraphic,
    animateCards,
    animateReveal,
    countUp,
    initMotion
  };

  document.addEventListener('DOMContentLoaded', () => {
    refreshLucideIcons(document);
    initMotion();
  });
})();

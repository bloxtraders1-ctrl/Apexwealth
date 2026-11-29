document.addEventListener('DOMContentLoaded', () => {
  const root = document.querySelector('[data-preview-motion]');
  const { gsap, ScrollTrigger } = window;
  if (!root || !gsap || !ScrollTrigger) return;

  gsap.registerPlugin(ScrollTrigger);
  const media = gsap.matchMedia(root);
  const revealed = new WeakSet();
  const revealSelectors = [
    '.s-headline-block',
    '.s-dotted-headline-block',
    '.s-title-block',
    '.s-description-block',
    '.why-we-item-wrapper',
    '.front-product-wrapper',
    '.front-home-agents-program-item-wrapper',
    '.earn-way-item-wrapper',
    '.profit-calc-return-item-wrapper',
    '.strategy-about-feature-wrapper',
    '.how-works-item-wrapper',
    '.news-slide-item',
  ].join(', ');
  let entrancePlayed = false;

  media.add({
    motion: '(prefers-reduced-motion: no-preference)',
    desktop: '(min-width: 768px) and (pointer: fine)',
  }, context => {
    const { motion, desktop } = context.conditions;
    if (!motion) {
      entrancePlayed = true;
      return;
    }

    if (!entrancePlayed && window.scrollY < 8) {
      const headline = root.querySelector('.home-front-title-block, .strategy-front-info-title-block, .agents-front-title-block');
      const details = root.querySelectorAll('.home-front-label-block, .home-front-descr-block, .strategy-front-info-label-block, .strategy-front-info-descr-block, .agents-front-label-block, .agents-front-descr-block');
      const actions = root.querySelectorAll('.home-front-button-wrapper, .strategy-front-info-button-wrapper, .agents-front-button-wrapper');
      const stats = root.querySelectorAll('.home-front-feature-wrapper, .strategy-front-info-digit-wrapper');
      const intro = gsap.timeline({
        defaults: { duration: desktop ? 0.48 : 0.32, ease: 'power3.out', clearProps: 'opacity,transform' },
      });
      // Keep the headline fully legible as the other hero elements follow.
      intro.addLabel('headline', 0)
        .from(headline, { y: desktop ? 24 : 9 }, 'headline')
        .from(details, { opacity: 0.76, y: desktop ? 14 : 6 }, 'headline+=0.06')
        .from(actions, { opacity: 0.78, y: desktop ? 14 : 6, stagger: 0.04 }, 'headline+=0.12');
      if (stats.length) intro.from(stats, { opacity: 0.76, y: desktop ? 12 : 5, stagger: 0.035 }, 'headline+=0.19');
    }
    entrancePlayed = true;

    // The callback runs on scroll. Register its tweens with the media context
    // so a breakpoint or motion preference change reverts them immediately.
    context.add('reveal', (elements, planCards = false) => {
      const entering = elements.filter(element => {
        revealed.add(element);
        const bounds = element.getBoundingClientRect();
        return bounds.bottom > 0 && bounds.top < window.innerHeight &&
          bounds.right > 0 && bounds.left < window.innerWidth &&
          !element.matches(':focus-within');
      });
      if (!entering.length) return;
      gsap.timeline().from(entering, {
        opacity: desktop ? 0.62 : 0.84,
        y: desktop ? (planCards ? 26 : 19) : 8,
        duration: desktop ? 0.52 : 0.32,
        stagger: desktop ? (planCards ? 0.11 : 0.076) : 0.04,
        ease: 'power2.out',
        clearProps: 'opacity,transform',
      });
    });

    for (const section of root.querySelectorAll('.section-front')) {
      for (const [selector, planCards] of [[revealSelectors, false], ['.investment-plan-item-wrapper', true]]) {
        const targets = [...section.querySelectorAll(selector)].filter(element =>
          !revealed.has(element) && element.getClientRects().length &&
          element.getBoundingClientRect().top >= window.innerHeight
        );
        if (targets.length) {
          ScrollTrigger.batch(targets, {
            start: 'top 98%',
            once: true,
            batchMax: desktop ? 3 : 2,
            interval: 0.06,
            onEnter: elements => context.reveal(elements, planCards),
          });
        }
      }

      const artwork = section.querySelector('.s-how-works-bg .image');
      if (desktop && artwork) {
        gsap.to(artwork, {
          y: -21,
          scale: () => 1 + 26 / Math.max(artwork.offsetHeight, 1),
          transformOrigin: 'center top',
          ease: 'none',
          scrollTrigger: {
            trigger: section,
            start: 'top 95%',
            end: 'bottom 5%',
            scrub: 0.4,
            invalidateOnRefresh: true,
          },
        });
      }
    }
  });
}, { once: true });

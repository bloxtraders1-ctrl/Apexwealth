document.addEventListener('DOMContentLoaded', () => {
  const root = document.querySelector('[data-preview-motion]');
  const { gsap, ScrollTrigger } = window;
  if (!root || !gsap || !ScrollTrigger) return;

  gsap.registerPlugin(ScrollTrigger);
  const media = gsap.matchMedia(root);
  const revealed = new WeakSet();
  const planSelector = '.investment-plan-item-wrapper, .tier-card';
  const revealSelectors = [
    '.public-resource-heading',
    '.public-resource-card',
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
      if (headline) {
        const details = root.querySelectorAll('.home-front-label-block, .home-front-descr-block, .strategy-front-info-label-block, .strategy-front-info-descr-block, .agents-front-label-block, .agents-front-descr-block');
        const actions = root.querySelectorAll('.home-front-button-wrapper, .strategy-front-info-button-wrapper, .agents-front-button-wrapper');
        const stats = root.querySelectorAll('.home-front-feature-wrapper, .strategy-front-info-digit-wrapper');
        const intro = gsap.timeline({
          defaults: { duration: desktop ? 0.5 : 0.32, ease: 'power3.out', clearProps: 'opacity,transform' },
        });
        // Leave the primary headline fully readable throughout the entrance.
        intro.addLabel('headline', 0)
          .from(headline, { y: desktop ? 36 : 10 }, 'headline');
        if (details.length) intro.from(details, { opacity: 0.84, y: desktop ? 20 : 6 }, 'headline+=0.07');
        if (actions.length) intro.from(actions, { opacity: 0.87, y: desktop ? 18 : 6, stagger: 0.05 }, 'headline+=0.14');
        if (stats.length) intro.from(stats, { opacity: 0.84, y: desktop ? 14 : 5, stagger: desktop ? 0.056 : 0.035 }, 'headline+=0.2');
      }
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
        opacity: desktop ? 0.83 : 0.94,
        y: desktop ? (planCards ? 32 : 21) : 7,
        duration: desktop ? 0.48 : 0.29,
        stagger: desktop ? (planCards ? 0.11 : 0.076) : 0.04,
        ease: 'power2.out',
        clearProps: 'opacity,transform',
      });
    });

    function stagger(targets, planCards) {
      const available = [...targets].filter(element => !revealed.has(element) && element.getClientRects().length);
      const inView = available.filter(element => {
        const box = element.getBoundingClientRect();
        return box.bottom > 0 && box.top < window.innerHeight;
      });
      if (planCards && inView.length) context.reveal(inView, true);
      const upcoming = available.filter(element => element.getBoundingClientRect().top >= window.innerHeight);
      if (upcoming.length) {
        ScrollTrigger.batch(upcoming, {
          start: 'top 98%',
          once: true,
          batchMax: desktop ? 3 : 2,
          interval: 0.06,
          onEnter: elements => context.reveal(elements, planCards),
        });
      }
    }

    for (const section of root.querySelectorAll('.section-front')) {
      stagger(section.querySelectorAll(revealSelectors), false);
    }
    stagger(root.querySelectorAll(planSelector), true);

    const hero = root.querySelector('.section-home-front');
    if (desktop && hero) {
      const artwork = document.createElement('div');
      artwork.className = 'storefront-hero-artwork';
      artwork.setAttribute('aria-hidden', 'true');
      hero.prepend(artwork);
      hero.classList.add('storefront-parallax');
      gsap.to(artwork, {
        y: 24,
        ease: 'none',
        scrollTrigger: {
          trigger: hero,
          start: 'top top',
          end: 'bottom top',
          scrub: 0.4,
        },
      });
      return () => {
        artwork.remove();
        hero.classList.remove('storefront-parallax');
      };
    }
  });
}, { once: true });

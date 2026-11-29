(() => {
  const address = new URL(location.href);
  if (['/', '/index.html'].includes(address.pathname) && ['wallet', 'r', 'ref'].some(key => address.searchParams.has(key))) {
    address.pathname = '/legacy-home.html';
    location.replace(address);
    return;
  }
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  import('/cashier-api.js').then(({ api }) => api('status')).then(status => {
    if (!status.signedIn) return;
    const labels = {
      en: ['Wallet', 'Profile'],
      fr: ['Portefeuille', 'Profil'],
      zh: ['钱包', '个人资料'],
    };
    const [wallet, profile] = labels[document.documentElement.lang] || labels.en;
    for (const anchor of document.querySelectorAll('a[href="/register"][aria-description]')) {
      anchor.href = anchor.classList.contains('topline__sign-up-button') ? '/deposit' : '/plan';
      anchor.removeAttribute('aria-description');
      const label = anchor.querySelector('.button__text');
      if (anchor.pathname === '/deposit' && label) label.textContent = wallet;
    }
    for (const anchor of document.querySelectorAll('a.topline__sign-in-button[href="/login"]')) {
      anchor.href = '/profile';
      anchor.removeAttribute('aria-description');
      const label = anchor.querySelector('.button__text');
      if (label) label.textContent = profile;
    }
  }).catch(() => {});
  const consent = document.querySelector('#modalCookie');
  if (consent) {
    if (localStorage.getItem('12x12-cookie-consent') !== 'accepted') consent.classList.remove('d-none');
    consent.querySelector('.cookies__accept-button')?.addEventListener('click', () => {
      localStorage.setItem('12x12-cookie-consent', 'accepted');
      consent.classList.add('d-none');
    });
  }
  const panel = document.querySelector('.mobile-panel-block');
  const panelButton = document.querySelector('.mobile-panel-btn');
  const closeButton = panel?.querySelector('.mobile-panel-close-btn');

  if (panel && panelButton && closeButton) {
    panel.id = 'mobile-navigation';
    panelButton.setAttribute('aria-controls', panel.id);
    panelButton.setAttribute('aria-label', 'Menu');
    closeButton.setAttribute('aria-label', 'Close menu');

    function setMenu(open, returnFocus = false) {
      panel.classList.toggle('active', open);
      panelButton.classList.toggle('active', open);
      panelButton.setAttribute('aria-expanded', String(open));
      panel.inert = !open;
      if (open) closeButton.focus({ preventScroll: true });
      if (returnFocus) panelButton.focus({ preventScroll: true });
    }

    setMenu(false);
    panelButton.addEventListener('click', event => {
      event.preventDefault();
      const open = !panel.classList.contains('active');
      setMenu(open, !open);
    });
    closeButton.addEventListener('click', () => setMenu(false, true));
    document.addEventListener('click', event => {
      if (panel.classList.contains('active') && !panel.contains(event.target) && !panelButton.contains(event.target)) {
        setMenu(false);
      }
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && panel.classList.contains('active') && !panel.querySelector('.dropdown-menu.show')) {
        setMenu(false, true);
      }
    });
  }

  for (const [index, link] of [...document.querySelectorAll('.mobile-menu-list-item--hasmenu > a')].entries()) {
    const sublist = link.nextElementSibling;
    sublist.id ||= 'mobile-submenu-' + index;
    link.setAttribute('aria-controls', sublist.id);
    link.setAttribute('aria-expanded', 'false');
    let delay;
    let animation;
    link.addEventListener('click', event => {
      if (delay && link.getAttribute('href') !== '#') {
        clearTimeout(delay);
        delay = undefined;
        return;
      }
      event.preventDefault();
      clearTimeout(delay);
      delay = setTimeout(() => {
        delay = undefined;
        animation?.cancel();
        const open = link.classList.toggle('opened');
        link.setAttribute('aria-expanded', String(open));
        sublist.style.display = 'block';
        const height = sublist.scrollHeight + 'px';
        const keyframes = [{ height: '0px' }, { height }];
        animation = sublist.animate(open ? keyframes : keyframes.reverse(), {
          duration: reduceMotion.matches ? 0 : 400,
          easing: 'ease-in-out',
        });
        sublist.style.overflow = 'hidden';
        animation.onfinish = () => {
          sublist.style.display = open ? 'block' : 'none';
          sublist.style.removeProperty('overflow');
        };
      }, reduceMotion.matches || event.detail === 0 ? 0 : 300);
    });
    link.addEventListener('keydown', event => {
      if (event.key === ' ') {
        event.preventDefault();
        link.click();
      }
    });
  }

  for (const item of document.querySelectorAll('.topmenu-list-item--hasmenu')) {
    const link = item.querySelector(':scope > a');
    link.addEventListener('focus', () => item.classList.remove('preview-closed-submenu'));
    link.addEventListener('click', event => {
      if (link.getAttribute('href') === '#') event.preventDefault();
    });
    item.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        link.focus();
        item.classList.remove('preview-keyboard-submenu');
        item.classList.add('preview-closed-submenu');
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        item.classList.remove('preview-closed-submenu');
        item.classList.add('preview-keyboard-submenu');
        item.querySelector('.topmenu-sublist a')?.focus({ preventScroll: true });
      }
    });
    item.addEventListener('focusout', event => {
      if (!item.contains(event.relatedTarget)) {
        item.classList.remove('preview-closed-submenu', 'preview-keyboard-submenu');
      }
    });
  }

  const video = document.querySelector('#modalVideo');
  const frame = video?.querySelector('iframe');
  if (frame) {
    const title = { en: 'How it works', fr: 'Comment ça marche', zh: '使用指南' };
    const dialogTitle = title[document.documentElement.lang] || title.en;
    video.setAttribute('aria-label', dialogTitle);
    frame.title = dialogTitle;
    video.addEventListener('shown.bs.modal', event => {
      const source = event.relatedTarget?.dataset.src;
      if (source === '/how-it-works') frame.src = source;
    });
    video.addEventListener('hide.bs.modal', () => frame.removeAttribute('src'));
  }
  const image = document.querySelector('#modal-image');
  image?.addEventListener('shown.bs.modal', event => {
    const source = event.relatedTarget?.dataset.src;
    const target = image.querySelector('img');
    if (target && source?.startsWith('/assets/')) target.src = source;
  });

  const sliders = [
    ['.event-slider', { 768: 2, 1400: 3 }],
    ['.news-slider', { 768: 2, 1200: 3 }],
    ['.team-slider', { 768: 2, 992: 3 }],
    ['.product-ad-slider', {}, false],
    ['.home-front-partners-slider', {
      320: { slidesPerView: 2, spaceBetween: 12 },
      768: { slidesPerView: 3, spaceBetween: 12 },
      992: { slidesPerView: 4, spaceBetween: 12 },
      1400: { slidesPerView: 'auto', spaceBetween: 36, centeredSlides: true },
    }, false, { loop: true }],
  ];
  if (window.Swiper) {
    for (const [selector, sizes, pagination = true, options = {}] of sliders) {
      for (const slider of document.querySelectorAll(selector + ' .swiper')) {
        const prevEl = slider.nextElementSibling;
        const nextEl = prevEl?.nextElementSibling;
        const paginationEl = nextEl?.nextElementSibling;
        const breakpoints = Object.fromEntries(Object.entries(sizes).map(([width, value]) => [
          width,
          typeof value === 'number' ? { slidesPerView: value } : value,
        ]));
        if (selector === '.team-slider') breakpoints[992].spaceBetween = 16;
        new window.Swiper(slider, {
          slidesPerView: 1,
          spaceBetween: selector === '.product-ad-slider' ? 12 : 24,
          speed: reduceMotion.matches ? 0 : 300,
          navigation: { prevEl, nextEl },
          ...(pagination && paginationEl ? { pagination: { el: paginationEl, clickable: true } } : {}),
          breakpoints,
          ...options,
        });
      }
    }
  }

  const eventFilters = document.querySelector('.events-filter-form');
  if (eventFilters) {
    const jquery = window.jQuery;
    if (jquery?.fn.selectpicker) {
      jquery(eventFilters).find('select.select').selectpicker({
        liveSearch: true,
        liveSearchPlaceholder: { fr: 'Rechercher...', zh: '搜索...' }[document.documentElement.lang] || 'Search...',
      });
    }
    eventFilters.addEventListener('submit', event => event.preventDefault());
    eventFilters.removeAttribute('data-preview-form');
  }

  for (const [tabSelector, wrapperSelector, panelSelector] of [
    ['.tab', '.tabs-wrapper', '.tab-content'],
    ['.bd-tab', '.bd-tabs-wrapper', '.bd-tab-content'],
  ]) {
    for (const wrapper of document.querySelectorAll(wrapperSelector)) {
      const tabs = [...wrapper.querySelectorAll(tabSelector)];
      const contents = [...(wrapper.nextElementSibling?.querySelectorAll(panelSelector) || [])];
      for (const [index, tab] of tabs.entries()) {
        tab.addEventListener('click', event => {
          if (!contents[index]) return;
          event.preventDefault();
          tabs.forEach((item, position) => item.classList.toggle('active', index === position));
          contents.forEach((content, position) => {
            content.style.display = position === index ? 'block' : 'none';
          });
          if (!reduceMotion.matches) contents[index].animate([{ opacity: 0 }, { opacity: 1 }], 400);
        });
      }
    }
  }

  for (const placeholder of document.querySelectorAll('[data-cfemail]')) {
    const encoded = placeholder.dataset.cfemail;
    if (!/^(?:[a-f0-9]{2}){2,}$/i.test(encoded)) continue;
    const [key, ...bytes] = encoded.match(/../g).map(value => Number.parseInt(value, 16));
    const email = new TextDecoder().decode(Uint8Array.from(bytes, value => value ^ key));
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) continue;
    const link = placeholder.closest('a');
    if (link) link.href = 'mailto:' + email;
    placeholder.textContent = email;
  }

  const helpSearch = document.querySelector('.help-top-search-form');
  const helpInput = helpSearch?.querySelector('input');
  const helpCategories = document.querySelector('.globalPageFAQSections');
  const helpResults = document.querySelector('.globalPageFAQSearch');
  const helpEmpty = helpResults?.querySelector('.globalPageFAQSearchEmpty');
  const helpList = helpResults?.querySelector('.globalPageFAQSearchNotEmpty');
  const emptyTitle = helpEmpty?.querySelector('[data-title]');
  if (helpInput && helpCategories && helpResults && helpEmpty && helpList && emptyTitle) {
    helpSearch.removeAttribute('data-preview-form');
    const articles = [...helpList.querySelectorAll('.globalPageFAQSearchNotEmptyItemsItem')].map(article => ({
      article,
      text: article.querySelector('.globalPageFAQSearchNotEmptyItemsItemContent').textContent.trim().toLowerCase(),
    }));
    function searchHelp() {
      const query = helpInput.value.trim().toLowerCase();
      helpCategories.classList.toggle('d-none', Boolean(query));
      helpResults.classList.toggle('d-none', !query);
      if (!query) return;
      let found = false;
      for (const { article, text } of articles) {
        const matches = text.includes(query);
        found ||= matches;
        article.classList.toggle('d-none', !matches);
      }
      helpList.classList.toggle('d-none', !found);
      helpEmpty.classList.toggle('d-none', found);
      if (!found) {
        const [before, after] = emptyTitle.dataset.title.split('[word]');
        const word = document.createElement('span');
        word.className = 'text-primary';
        word.textContent = query;
        emptyTitle.replaceChildren(before, word, after ?? '');
      }
    }
    helpInput.addEventListener('input', searchHelp);
    helpSearch.addEventListener('submit', event => {
      event.preventDefault();
      searchHelp();
    });
  }

  for (const form of document.querySelectorAll('form[data-preview-form]')) {
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!form.getClientRects().length) return;
      let status = form.querySelector('[data-preview-status]');
      if (!status) {
        status = document.createElement('p');
        status.dataset.previewStatus = '';
        status.setAttribute('role', 'status');
        form.append(status);
      }
      status.textContent = 'This form is available for layout preview. Your information was not sent.';
    });
  }
})();

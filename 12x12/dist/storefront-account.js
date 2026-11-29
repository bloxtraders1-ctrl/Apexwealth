const labels = {
  en: { home: 'Home', plans: 'Plans', viewPlans: 'View plans', referrals: 'Referrals', faq: 'FAQ', wallet: 'Wallet', profile: 'Profile', menu: 'Menu', navigation: 'Main navigation', language: 'Language' },
  fr: { home: 'Accueil', plans: 'Plans', viewPlans: 'Voir les plans', referrals: 'Parrainages', faq: 'FAQ', wallet: 'Portefeuille', profile: 'Profil', menu: 'Menu', navigation: 'Navigation principale', language: 'Langue' },
  zh: { home: '首页', plans: '计划', viewPlans: '查看计划', referrals: '推荐', faq: '常见问题', wallet: '钱包', profile: '个人资料', menu: '菜单', navigation: '主导航', language: '语言' },
};

const currentLabels = () => labels[document.documentElement.lang] || labels.en;

function link(href, text, className) {
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.textContent = text;
  if (className) anchor.className = className;
  return anchor;
}

function styleHeader(header) {
  if (!header) return;
  header.classList.add('storefront-header');
  const inner = header.querySelector('.top-inner');
  const text = currentLabels();
  const brand = inner.querySelector('.brand');
  const wordmark = new Image(147, 40);
  wordmark.src = '/assets/storefront-brand.svg';
  wordmark.alt = '12x12';
  brand.replaceChildren(wordmark);

  const navigation = inner.querySelector('nav');
  if (!navigation) return;
  const compact = matchMedia('(max-width: 991px)');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'storefront-menu-toggle';
  toggle.setAttribute('aria-label', text.menu);
  toggle.setAttribute('aria-controls', navigation.id ||= 'account-navigation');
  toggle.setAttribute('aria-expanded', 'false');
  toggle.innerHTML = '<span aria-hidden="true">···</span>';
  navigation.before(toggle);
  inner.classList.add('storefront-has-menu');

  function setOpen(open, restoreFocus = false) {
    toggle.setAttribute('aria-expanded', String(open));
    navigation.toggleAttribute('data-expanded', open);
    if (restoreFocus) toggle.focus();
  }

  toggle.addEventListener('click', () => {
    setOpen(toggle.getAttribute('aria-expanded') !== 'true');
  });
  navigation.addEventListener('click', event => {
    if (compact.matches && event.target.closest('a[href]')) setOpen(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && navigation.hasAttribute('data-expanded')) setOpen(false, true);
  });
  document.addEventListener('click', event => {
    if (!navigation.contains(event.target) && !toggle.contains(event.target)) setOpen(false);
  });
  compact.addEventListener('change', () => setOpen(false));
}

export function showStorefrontAccount() {
  const guestHeader = document.querySelector('.page-inner > header');
  if (!guestHeader) return;
  const text = currentLabels();
  const header = document.createElement('header');
  header.className = 'top';
  const inner = document.createElement('div');
  inner.className = 'top-inner';
  const home = '/' + (document.documentElement.lang === 'en' ? '' : document.documentElement.lang + '/');
  const navigation = document.createElement('nav');
  navigation.setAttribute('aria-label', text.navigation);
  navigation.append(link(home, text.home), link('/plan', text.plans), link('/referrals', text.referrals), link('/faq', text.faq), link('/deposit', text.wallet));
  if (['/', '/index.html', home, '/en/'].includes(location.pathname)) {
    navigation.firstElementChild.setAttribute('aria-current', 'page');
  }
  const languageOptions = guestHeader.querySelectorAll('.lang-panel-block a[href]');
  if (languageOptions.length) {
    const languages = document.createElement('details');
    languages.className = 'storefront-languages';
    const summary = document.createElement('summary');
    summary.setAttribute('aria-label', text.language);
    summary.textContent = document.documentElement.lang.toUpperCase();
    const choices = document.createElement('div');
    for (const option of languageOptions) {
      choices.append(link(option.getAttribute('href'), option.textContent.trim()));
    }
    languages.append(summary, choices);
    languages.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !languages.open) return;
      event.stopPropagation();
      languages.open = false;
      summary.focus();
    });
    navigation.append(languages);
  }
  const actions = document.createElement('div');
  actions.className = 'account-nav';
  actions.append(link('/deposit', text.wallet, 'storefront-wallet-link'), link('/profile', text.profile, 'storefront-profile-link'));
  inner.append(link(home, '12x12', 'brand'), navigation, actions);
  header.append(inner);
  guestHeader.parentElement.querySelector('.mobile-panel-block')?.remove();
  guestHeader.replaceWith(header);
  styleHeader(header);

  for (const anchor of document.querySelectorAll('a[href="/register"]')) {
    anchor.href = '/plan';
    anchor.removeAttribute('aria-description');
    const label = anchor.querySelector('.button__text') || anchor;
    label.textContent = text.viewPlans;
  }
}

styleHeader(document.querySelector('header.top'));

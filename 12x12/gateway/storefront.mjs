export const localePrefix = '/(?:en|fr|zh)';
export const storefrontHome = '/index.html';
export const legacyHome = '/legacy-home.html';
export const legacyHomeQueries = ['wallet', 'r', 'ref'];
export const localeAccountPages = {
  login: '/login',
  'sign-up': '/register',
  'forgot-password': '/login',
  'password-recovery': '/login',
};

const localePage = new RegExp('^' + localePrefix + '(?:/[a-z0-9_-]+)*/?$');
const localeBase = new RegExp('^' + localePrefix + '(?=/|$)');

export function storefrontRedirect(url) {
  if (!localeBase.test(url.pathname)) return null;
  const page = url.pathname.replace(/\/$/, '').split('/').at(-1);
  if (page === 'careers') return '/en/';
  return Object.hasOwn(localeAccountPages, page) ? localeAccountPages[page] + url.search : null;
}

export function storefrontPath(url, pathname = url.pathname) {
  if (pathname === '/') return legacyHomeQueries.some(key => url.searchParams.has(key)) ? legacyHome : storefrontHome;
  if (localePage.test(pathname) || pathname === '/preview-report' || pathname === '/preview-report/') {
    return pathname.replace(/\/$/, '') + '/index.html';
  }
  if (localeBase.test(pathname) || /^\/(?:assets|uploads?|preview-report)\//.test(pathname)) return pathname;
  return null;
}

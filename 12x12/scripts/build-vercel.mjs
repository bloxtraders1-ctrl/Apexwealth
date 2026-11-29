import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { pages } from '../gateway/paths.mjs';
import { legacyHomeQueries, localeAccountPages, localePrefix, storefrontHome } from '../gateway/storefront.mjs';

const origin = new URL(process.env.APEX_API_ORIGIN || 'invalid:');
if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
  throw new Error('Set APEX_API_ORIGIN to the HTTPS origin of the persistent 12x12 backend.');
}

const dist = new URL('../dist/', import.meta.url);
const storefront = new URL('../preview/public/', import.meta.url);
const output = new URL('../.vercel/output/', import.meta.url);
const assets = new URL('static/', output);
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const aliases = ['deposit', 'withdraw', 'cashier', 'portfolio'];
const artwork = await readdir(new URL('assets/', storefront), { recursive: true });
const routes = [
  {
    src: '^(/api/.*|/healthz|/config\\.json|/(?:' + aliases.join('|') + ')(?:\\.html)?/?)$',
    dest: origin.origin + '$1'
  },
  ...legacyHomeQueries.map(key => ({ src: '^/$', has: [{ type: 'query', key }], dest: '/index.html' })),
  { src: '^/$', dest: storefrontHome },
  { src: '^' + localePrefix + '/careers/?$', status: 302, headers: { Location: '/en/' } },
  ...Object.entries(localeAccountPages).map(([alias, path]) => ({
    src: '^' + localePrefix + '/' + alias + '/?$',
    dest: '/' + pages[path] + '.html'
  })),
  { src: '^(' + localePrefix + '(?:/[a-z0-9_-]+)*)/?$', dest: '$1/index.html' },
  ...artwork.filter(name => name.endsWith('.png.webp')).sort().map(name => {
    const path = '/assets/' + name.replaceAll('\\', '/');
    return { src: '^' + escape(path.slice(0, -5)) + '$', dest: path };
  }),
  ...Object.entries(pages).filter(([path]) => path !== '/').map(([path, page]) => ({
    src: '^' + escape(path) + '/?$',
    dest: '/' + page + '.html'
  })),
  { handle: 'filesystem' }
];

await rm(output, { recursive: true, force: true });
await mkdir(assets, { recursive: true });
for (const entry of await readdir(dist, { withFileTypes: true })) {
  if (entry.name === 'assets' || (entry.isFile() && /\.(?:html|css|js|txt)$/.test(entry.name))) {
    await cp(new URL(entry.name, dist), new URL(entry.name, assets), { recursive: entry.isDirectory() });
  }
}
for (const name of ['assets', 'en', 'fr', 'zh']) {
  await cp(new URL(name, storefront), new URL(name, assets), { recursive: true });
}
await writeFile(new URL('config.json', output), JSON.stringify({ version: 3, routes }, null, 2) + '\n');

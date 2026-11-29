const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const base = process.env.PREVIEW_URL || 'http://127.0.0.1:4191';
const browserOptions = process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {};
const widths = [1440, 768, 390];

async function visible(locator) {
  await locator.waitFor({ state: 'visible' });
}

async function hidden(locator) {
  await locator.waitFor({ state: 'hidden' });
}

async function run() {
  const browser = await chromium.launch(browserOptions);
  try {
    for (const width of widths) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route(url => url.origin !== new URL(base).origin, route => route.abort());
      await page.goto(base + '/');
      assert.equal(await page.locator('.video-modal-btn, .section-how-works').count(), 0);
      await visible(page.locator('#modalCookie'));
      await page.locator('.cookies__accept-button').click();
      await hidden(page.locator('#modalCookie'));
      await page.reload();
      await hidden(page.locator('#modalCookie'));

      if (width === 1440) {
        const products = page.locator('.topmenu-link', { hasText: 'Products' });
        const menu = products.locator('..').locator('.topmenu-sublist');
        await products.hover();
        await visible(menu);
        await page.mouse.move(width / 2, 220);
        await hidden(menu);
        await products.focus();
        await visible(menu);
        await products.press('ArrowDown');
        await page.waitForFunction(() => document.activeElement.pathname === '/en/basic-trading/');
        await page.keyboard.press('Escape');
        await hidden(menu);
      } else {
        const button = page.locator('.mobile-panel-btn');
        const panel = page.locator('#mobile-navigation');
        const submenu = panel.locator('.mobile-menu-link', { hasText: 'Products' });
        await button.click();
        assert.equal(await button.getAttribute('aria-expanded'), 'true');
        await submenu.click();
        await visible(panel.locator('a[href="/en/basic-trading/"]'));
        assert.equal(await submenu.getAttribute('aria-expanded'), 'true');
        await page.keyboard.press('Escape');
        assert.equal(await button.getAttribute('aria-expanded'), 'false');
        assert.equal(await button.evaluate(node => node === document.activeElement), true);
        await button.click();
        await panel.locator('.mobile-panel-close-btn').click();
        assert.equal(await button.getAttribute('aria-expanded'), 'false');
      }

      await page.goto(base + '/en/basic-trading/');
      await page.locator('.video-modal-btn').first().click();
      const modal = page.getByRole('dialog', { name: 'How it works' });
      await visible(modal);
      await page.waitForFunction(() => document.querySelector('#video')?.getAttribute('src') === '/how-it-works');
      await page.keyboard.press('Escape');
      await hidden(modal);
      assert.equal(await page.locator('#video').getAttribute('src'), null);
      await page.waitForFunction(() => document.querySelector('.video-modal-btn') === document.activeElement);

      await page.goto(base + '/');
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForFunction(() => scrollY > innerHeight);
      await visible(page.locator('footer a[href="/en/risk-warning/"]').first());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

      const slider = page.locator('.home-front-partners-slider .swiper');
      await slider.scrollIntoViewIfNeeded();
      const before = await slider.evaluate(node => node.swiper.realIndex);
      await page.locator('.home-front-partners-slider .swiper-button-next').click();
      assert.notEqual(await slider.evaluate(node => node.swiper.realIndex), before);

      await page.goto(base + '/en/help/');
      const search = page.locator('.help-top-search-form input');
      await search.fill('withdrawal');
      await visible(page.locator('.globalPageFAQSearchNotEmpty'));
      await search.fill('unmatched trial string');
      await visible(page.locator('.globalPageFAQSearchEmpty'));
      await search.clear();
      await visible(page.locator('.globalPageFAQSections'));
      assert.deepEqual(errors, []);
      await context.close();
      console.log(width + 'px passed consent, navigation, Escape, dialog focus, scroll, carousel and help search');
    }

    const page = await browser.newPage();
    await page.route(url => url.origin !== new URL(base).origin, route => route.abort());
    await page.goto(base + '/fr/sign-up/');
    await page.waitForURL('**/register');
    await visible(page.getByRole('link', { name: 'Continue with Google' }));
    const email = 'preview+' + Date.now() + '@example.com';
    await page.locator('#email').fill(email);
    await page.locator('#password').fill('Local-preview-account-123');
    await page.locator('#confirm').fill('Local-preview-account-123');
    await page.locator('#auth-form').getByRole('button', { name: 'Sign up' }).click();
    await page.waitForURL(base + '/');
    assert.ok((await page.context().cookies()).some(cookie => cookie.name === 'apex_session' && cookie.httpOnly));
    const header = page.locator('.storefront-header');
    await visible(header.getByRole('link', { name: 'Profile' }));
    assert.equal(await page.locator('a[href="/register"]').count(), 0);
    assert.equal(await page.locator('a.home-front-start-investing-button').innerText(), 'View plans');
    const accountLinks = header.getByRole('navigation', { name: 'Main navigation' });
    for (const name of ['Home', 'Plans', 'Referrals', 'FAQ', 'Wallet']) {
      await visible(accountLinks.getByRole('link', { name, exact: true }));
    }
    await page.setViewportSize({ width: 390, height: 900 });
    await header.getByRole('button', { name: 'Menu' }).click();
    await visible(accountLinks.getByRole('link', { name: 'Referrals' }));
    await page.keyboard.press('Escape');
    await hidden(accountLinks);
    assert.equal((await page.goto(base + '/profile')).status(), 200);
    await page.goto(base + '/deposit');
    await visible(page.locator('dialog.wallet-dialog[open]'));
    await page.locator('dialog.wallet-dialog').getByRole('button', { name: 'Withdraw' }).click();
    await visible(page.locator('dialog.wallet-dialog[open]'));
    for (const path of ['/referrals', '/plan', '/admin/cashier']) {
      assert.equal((await page.goto(base + path)).status(), 200);
    }
    console.log('12x12 sign-up handoff, local registration, wallet entry and remaining routes passed');
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });

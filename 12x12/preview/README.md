# Polytech public-site replica

The Polytech public replica opens at `/` and `/en/`. French and Chinese are available at `/fr/` and `/zh/`. Existing 12x12 account, wallet, plan, and referral routes are served by the same app. Existing wallet and referral links to the old homepage continue to work.

## Run the preview

From the project directory, run `npm ci` and then `node preview/server.mjs`. Open [the homepage](http://127.0.0.1:4191/) or [the screenshot comparison](http://127.0.0.1:4191/preview-report/). The preview listens on loopback and starts 12x12 with a temporary SQLite database. Stopping it removes that database. Set `PREVIEW_DB_PATH` to use a specific local SQLite file across preview restarts. Sign-in and account creation use the existing 12x12 routes.

The route inventory lists pages found through public navigation, localized variants, and asset responses. The comparison gallery preserves the screenshot pairs from the original visual matching pass. Its pixel statistics measure the initial visible viewport. Each gallery image opens at its original size.

Home, Basic Trading, Global Trading, and the referral landing page use GSAP timelines and ScrollTrigger for entrances and reveals. The referral dashboard animates its live account metrics. The product plan cards, calculators, referral unlocks, and server eligibility use `dist/tiers.js`. Signup saves the qualifying sponsor while existing investment attribution and payday schedules are preserved. The preview serves GSAP 3.15.1 locally under the [GSAP Standard License](https://gsap.com/standard-license/).

The downloadable package optimizes some preview artwork as WebP. The preview server preserves the original image URLs.

## Verify

- `npm run build` bundles the original 12x12 app.
- `npm test` runs the existing 12x12 tests, including wallet approvals, referrals, and payout scheduling.
- To repeat the browser checks, install Playwright with `npm install --no-save --package-lock=false playwright` and `npx playwright install chromium`. Start the preview, then run `node preview/check-browser.cjs`. Set `CHROMIUM_PATH` to use an existing Chromium executable.

## Scope

The replica reuses the approved public HTML, styles, fonts, and artwork from the reference. The local browser script implements public navigation, cookie-banner dismissal, sliders, tabs, search, and media dialogs. Public account-entry URLs hand off to 12x12 email/password authentication. The source package has no Google sign-in integration. Reference account-only pages require authorized screenshots or design files. The public replica does not connect to Polytech account services or support chat.

The original app, wallet, admin, referral, and payout code come from the supplied 12x12 package.

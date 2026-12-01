# Mimir 4.1.0 pre-release checklist

What's left is the Chrome Web Store submission (section 5) and the rollout (section 6). Everything above
those is done; the steps stay here so the next release can follow them.

## 1. Code and branches

- [x] Extension: `wxt-typescript-v4.1` merged into `main`.
- [x] Server: `model-settings` merged into `main`.
- [x] Server: debug endpoint `api/test-openai.js` deleted.
- [x] Both repos committed; no secret files tracked (`git ls-files | grep -i -E "key|secret|\.env"` returns nothing).
- [x] Extension: `npm run check` (typecheck, lint, unit tests) and `npm run test:e2e` pass (135/135).
- [x] Server: `npm test` passes.
- [ ] If the repos are on GitHub: push `main` and check CI is green.

## 2. Server (Vercel), done

- [x] Production environment variables: `EXTPAY_ID` = `mimir`, `OPENAI_API_KEY`, `ZEROGPT_API_KEY`, the KV
      variables (from the Upstash Redis integration), `PRIVACY_CONTACT_EMAIL`, `ADMIN_MODE` = `false`.
      (`STRIPE_WEBHOOK_SECRET` intentionally not set: there are no legacy Stripe subscribers.)
- [x] New server deployed to production, and the extension's address re-pointed to it.
- [x] `/privacy` shows the current policy (PDFs and site access, YouTube transcripts, skills, editor drafts).
      It's a fallback for older versions: the official policy is on the website (below).

## 2b. Website (Vercel project `mimir-landing`), done

- [x] Source: `Desktop/Lab/mimir-landing_v4.0.0` (React + Vite). Deploy with `vercel deploy --prod` from that folder;
      production deploys update https://mimir-extension.vercel.app automatically.
- [x] https://mimir-extension.vercel.app/privacy is the official privacy policy (store listing, extension links).
      Its text is a copy of the server's `api/privacy.js`: change both together.

**Every future production deploy:** production deploys don't move the address the extension uses. Re-point it:
`vercel alias set <new-production-deployment-url> mimir-server-daemosthene-mimir-extension.vercel.app`,
then check `/api/verify-subscription` answers with `"reason"`. Deploy from a folder that contains only the
server code (`api/`, `lib/`, `package*.json`, `vercel.json`): the repo folder has plaintext key files.

## 3. Payments and manual QA, done

- [x] Pro price set in ExtensionPay; a real purchase unlocked Pro and was refunded.
- [x] Manual testing in real Chrome.

## 4. Build

- [x] Version stays `4.1.0` (higher than the store's version).
- [x] `npm run build` → `dist/chrome-mv3`, and `npm run zip` → `dist/mimir-extension-4.1.0-chrome.zip`. Upload that zip.
- [x] Toolbar icons for every theme colour and Pro pack: `python scripts/make-icons.py` → `public/icons/`.

## 5. Chrome Web Store submission

All the text is in [chrome-web-store.md](chrome-web-store.md); the artwork is in `store/`.

- [ ] Upload `dist/mimir-extension-4.1.0-chrome.zip` as a new package.
- [ ] **Store listing** tab, for each language (en, es, fr, de, pt_BR): description and short description.
- [ ] Category, language, and the store icon (`store/icon-128.png`).
- [ ] Graphics: small promo tile `store/promo-small-440x280.png`, marquee `store/promo-marquee-1400x560.png`,
      and the five screenshots `store/screenshot-*.png` (1280x800).
- [ ] **Privacy practices** tab: single purpose, permission justifications (including the optional site access
      for PDFs), data usage checkboxes, and the privacy policy URL.
- [ ] Optional: the notes for reviewers.
- [ ] Submit for review. Expect a longer review than usual because of the new permission model and payments.

## 6. Rollout

- [ ] If the dashboard offers it, use a staged rollout (for example 10%, then 50%, then 100%).
- [ ] Watch for a few days: Vercel runtime errors and logs, usage-limit hits, new store reviews, ExtensionPay payments.
- [ ] Keep the previous zip so you can roll back.
- [ ] After release, tag both repos `v4.1.0`.

## Not in this release

- Notion integration (deferred).

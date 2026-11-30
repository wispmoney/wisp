# Merchant logos

How `src/app/modules/banking/merchant-logos/` finds, trusts, stores and serves a merchant's logo. Setup and outbound hosts are in `README.md` and the root `ops/README.md`; variables in `src/app/core/config/config.schema.ts`.

## Boundaries

- Display and merchant spending only. Categories, `merchantKey`, category history and recurring detection never read `merchants` or `merchant_logos`, and nothing here writes to `bank_transactions`. Recurring responses show the logo of a series' latest payment, and the breakdown's income sources that of their latest income, through `getLogoUrls`, like any listed transaction.
- Merchant spending (`src/app/modules/banking/services/merchant-spending.service.ts`, `/merchants`) groups a user's merchant keys by `IDENTIFIED` merchants' lowercased, trimmed `company`, or `brand` while `company` is null, through `SQL_MERCHANT_GROUP`; keys without a brand, including people, stay one group each. The group totals sum rows per key first and map each key to its group the same way. A changed company or brand regroups history at read time; nothing is stored per group. Logos still follow the brand, so a product keeps its own logo inside its company's group. Logos are looked up only for the groups a response returns.
- No per-merchant rules (aliases, domain overrides, exception lists). Fix a miss with a general rule and a synthetic test, or leave the category icon.
- Own transfers and currency exchanges never show a logo, even when they share a key with a purchase: rows with `ownTransferEvidence` or `financialEventType` are skipped in `addMerchants`, the identification input and `getLogoUrls`. Keep an E2E row of that shape.
- The browser loads originals from `GET /merchant-logos/:id/:version` or display-only masks from `GET /merchant-logos/:id/:version/mask-v3`, never from merchant sites or logo services.
- `MERCHANT_LOGOS_ENABLED=true` requires `ANTHROPIC_API_KEY` for acquisition; merchants would otherwise stay pending forever. Identification runs on `MERCHANT_IDENTIFICATION_MODEL` at `MERCHANT_IDENTIFICATION_EFFORT` (default Sonnet at `high`), apart from categorization's model. Set `MERCHANT_LOGOS_CACHED_ONLY=true` to serve existing originals and masks without model credentials, identification, acquisition, reconciliation or their scheduling. This mode defaults off; the feature flag and user checks govern reads in either mode.

## Data model

- `merchants`: one row per account and key without its direction (`getMerchantKeyName`), so a purchase and its refund share it. History is joined on the key at read time; nothing is written per transaction. `merchant_logos`: one row per domain, shared by every merchant naming it.
- Find a merchant's transactions by stored key: `"merchantKey" IN (:...keys)` with `getMerchantKeysForName(name)` (one per direction) uses `idx_bank_transactions_account_merchant_key`; `substring(...) = :key` scans all of the user's rows per merchant. Key-format helpers stay in `src/app/modules/banking/categorization/bank-transaction-merchant-key.ts`.

## Pipeline

One `merchant-logos` queue, concurrency 1.

1. A sync adds the merchants of the rows it wrote without ever failing on it; the hourly reconcile adds those of all rows and retries due logos.
2. Before identification, rows recognized by `isTransferDescriptionMerchantKey` are excluded: explicit `Transfer to/from …` text without a separate card merchant or counterparty name. A key with only those rows becomes `NONE` without AI; otherwise use its newest eligible row and up to 20 eligible rows' search hostnames, filtering before sampling so older business evidence is not hidden. Identification sends one user's merchants per call (`src/app/modules/banking/categorization/providers/claude-merchant-contract.json`) with no amounts, dates or references. `BUSINESS`/`PAYMENT_SERVICE` with a brand become `IDENTIFIED`, the rest `NONE`. A returned domain is kept only when `toMerchantDomain` accepts it: a registrable domain (public-suffix aware, private suffixes such as `github.io` included) or one label of at most 8 characters other than `www` below it, at most 64 characters in all. Anything else is stored as no domain, with no lookup, fetch, logo.dev or favicon request: a crafted payment description could otherwise make the model answer a hostname whose labels carry the owner's other merchant names to an attacker's name server. A business also gets its `company`: the business that sells the brand, the brand itself unless the brand is a product sold under another name. A payment service's company is always its brand, so money it moved never joins another business's group. A business brand has one company per user (brands compared as grouping compares them, lowercased and trimmed), the first recorded: the model can name another company for a second key of the brand, which would split the brand's spending. A payment service keeps its own brand even then.
3. Fetch per domain (below). Failures retry after 1 and 3 days, then `MISSING` with a monthly recheck; `READY` refreshes after about six months.

Identification calls the Anthropic API under categorization's failure rule (`docs/categorization.md` § Calls and failure handling). `BankTransactionCategorizationUnavailableError` (the API refused before running: rate limit, overload, credit balance, key, no connection) leaves merchants pending without an attempt; any other failure, including an unusable answer, counts as an attempt.

## Choosing the image

`fetchLogo` keeps the sharpest candidate:

1. logo.dev (only with `LOGO_DEV_SECRET_KEY`; domain only). Rank by the original's size in `source` (vector = 512), never by the download, which is always enlarged. 404 = none; 402 retries in a week; 202, 429 and errors the next day. None blocks the fallbacks.
2. Under 128px: `iconCandidates` — page icons largest first, then manifest icons, then `/favicon.svg`, `/apple-touch-icon.png`, `/apple-touch-icon-precomposed.png`, `/favicon.ico`, max ten. Stop at the first ≥128px; declared sizes lie, so smaller ones are all tried.
3. Still under 128px: the favicon service (domain only). Largest wins.

Handled traps; keep them tested:

- A manifest counts only if `name`/`short_name` spells a hostname label ("App", "Webshop" belong to the hosting software and their 512px icon would beat the brand). Manifest icons rank after page icons; `monochrome`-purpose icons are skipped.
- `isPlatformDefaultIcon` rejects CMS stand-ins (`/wp-includes/images/`).
- A walled homepage still gets the conventional paths tried; many serve large icons anyway.
- Icon URLs that return HTML with 200 fail to decode and the next candidate runs. Blank results (white mark on transparency), animations and sources under 32px are rejected.
- BMP-only ICOs use the encoder's own decoder (1/4/8-bit paletted, 24/32-bit, AND mask); sharp reads none.
- A parked or for-sale homepage ends as `MISSING` (hiding any stored logo) and skips logo.dev.

## Trust rules

The model can name a plausible domain that belongs to someone else, so only the site's own words confirm it (`chooseMerchantLogos`, `siteMatchesBrand`):

- Names (title, `og:site_name`, `application-name`, `apple-mobile-web-app-title`) come from the same homepage fetch as the image.
- If the site states names, one must spell the brand in whole tokens: a run of consecutive tokens, joined, equals the brand's joined tokens ("Example Shop" matches "ExampleShop Online", "Example Mart" not "Example Martin Plumbing"). Brands of six+ letters also accept a trailing `s`. Never prefix or substring matching.
- Sub-brand on a parent's site: confident domain and a site name spelling the domain's **first** label, joined or as initials. Later labels can be a public suffix (`co` in `.co.uk`) any two-word name's initials spell.
- Product on its company's site: the merchant's `company` spells (joined tokens) the brand of another merchant whose own rules confirmed the same logo, however the product's own check went. A company whose merchant points at another site lends nothing.
- Loaded, no names: hostname spelling or a confident domain. Homepage not loaded: confident domain only. A site naming itself something else never confirms, however confident the domain (a lapsed domain serving spam).
- Token-run scans stop as soon as no spelling starts with the run; otherwise a long title costs quadratic time on the event loop.
- A refresh without the homepage keeps the stored logo and its confirming names, replacing it only with one at least as sharp. Never overwrite them with an error page's names.
- Merchants of one brand (joined tokens) show its best trusted logo: colour before `monochrome`, then larger source; on a tie a merchant keeps its own.

## Fetching and rendering safety

- All outbound site requests go through `MerchantSiteFetcher`: https:443 with a DNS hostname, every hop resolved to public unicast and connected to that checked address, ≤3 redirects (http upgraded to https), per-resource byte limits, 8 s deadline, no cookies.
- Every hop races a deadline promise and truncated reads return at the limit: `stream.pipeline` can fail to settle (oversized compressed page then a reset) and abort cannot end it. Reproduce with a response whose `_destroy` never calls back.
- In process only PNG/JPEG/WebP/GIF buffer loaders are unblocked. SVG renders in a child (`src/app/modules/banking/merchant-logos/merchant-svg.ts`): empty env, only `VipsForeignLoadSvgBuffer`, 256 KB cap, SIGKILL after 5 s. Some SVGs render for minutes and sharp's `.timeout()` cannot stop librsvg, so in-process rendering would wedge the queue.
- Output: square PNG on white, capped at 128px (a ceiling, not a quality guarantee).

## Serving

- 404 unless the logo is `READY`, the version matches and one of the caller's `IDENTIFIED` merchants references it. The route is in `test/e2e/auth/auth-guard.e2e.spec.ts`.
- Set `Cache-Control: private, max-age=31536000, immutable` inside the handler after the lookup (`@Res({passthrough: true})`, return a typed `StreamableFile`). `@Header()` runs before the handler and would cache a 404 as immutable; the E2E asserts a refusal has no `cache-control`.
- The version is the image hash, so a new image gets a new URL.
- `GET /merchant-logos/:id/:version/:algorithm` serves every version in `MERCHANT_LOGO_MASK_VERSIONS` so a client holding an older URL keeps its logo; any other algorithm is a 404. It reuses `getLogoImage` before any derivative lookup, including cache hits. It answers 404 to whatever the logo route refuses (feature off, another user's merchant, not `READY`, an old version), and to an empty or undecodable mask with a 404 that is never cached.
- Mask versions and their rules are documented in `src/app/modules/banking/merchant-logos/merchant-logo-mask.ts`. Redis caches only successful derivative PNGs, keyed by algorithm and source hash; nothing in the database changes. Any pixel-affecting algorithm change requires a new algorithm version; earlier versions keep their exact output.
- Before adding a version, byte-diff it against the previous one over the stored logos (restored backup) and a public corpus (icon sets in plain, edge-to-edge, badge, rounded-square and full-bleed layouts; popular sites' icons; synthetic rings), and review every changed mask.

## Tests

- E2E: `enableMerchantLogosE2e()` at module scope (sets the placeholder key); spy on `ClaudeBankTransactionCategorizationProvider.identifyMerchants`, `LogoDevClient.findLogo` and `MerchantSiteFetcher.fetch`; real queue, worker, database, HTTP; `waitFor` from `test/utils/wait-utils.ts`.
- Failure branches: per-test `Set`s of unreachable or walled hostnames checked by the fetch spy and cleared in `afterEach`, not a second mock setup.
- Mask fixtures are generated synthetic artwork with decoded-pixel reference digests, not downloaded logos.

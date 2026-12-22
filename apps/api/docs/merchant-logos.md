# Merchant logos

How `src/app/modules/banking/merchant-logos/` finds, trusts, stores and serves a merchant's logo. Setup and outbound hosts are in `README.md` and the root `ops/README.md`; variables in `src/app/core/config/config.schema.ts`.

## Boundaries

- Display and merchant spending, plus one input to recurring detection: a merchant whose `kind` is `PERSON` counts as a person there (`docs/banking-invariants.md`). Categories, `merchantKey` and category history never read `merchants` or `merchant_logos`, and nothing here writes to `bank_transactions`.
- Merchant spending (`src/app/modules/banking/reports/merchant-spending.service.ts`, `/merchants`) groups a user's merchant keys by company, else brand (`SQL_MERCHANT_GROUP`); keys without a brand, including people, stay one group each. A changed company or brand regroups history at read time. Logos still follow the brand, so a product keeps its own logo inside its company's group.
- No per-merchant rules (aliases, domain overrides, exception lists). Fix a miss with a general rule and a synthetic test, or leave the category icon.
- Own transfers and currency exchanges never show a logo, even when they share a key with a purchase: such rows are skipped at every step from `addMerchants` to `getLogoUrls`; keep an E2E row of that shape.
- The browser loads originals from `GET /merchant-logos/:id/:version` or display-only masks from `GET /merchant-logos/:id/:version/<mask version>`, never from merchant sites or logo services.
- `MERCHANT_LOGOS_ENABLED=true` without `MERCHANT_LOGOS_CACHED_ONLY` fails startup validation unless `ANTHROPIC_API_KEY` is set. `MERCHANT_LOGOS_CACHED_ONLY=true` serves existing originals and masks without model credentials, identification, acquisition or reconciliation, but still fills in colours; the feature flag and user checks govern reads in either mode.

## Data model

- `merchants`: one row per account and key without its direction (`getMerchantKeyName`), so a purchase and its refund share it. `merchant_logos`: one row per domain, shared by every merchant naming it.
- Find a merchant's transactions by stored key: `"merchantKey" IN (:...keys)` with `getMerchantKeysForName(name)` (one per direction) uses `idx_bank_transactions_account_merchant_key`; `substring(...) = :key` scans all of the user's rows per merchant. Key-format helpers stay in `src/app/modules/banking/categorization/bank-transaction-merchant-key.ts`.

## Pipeline

One `merchant-logos` queue, concurrency 1.

1. A sync adds the merchants of the rows it wrote without ever failing on it; the hourly reconcile adds those of all rows and retries due logos.
2. Rows of explicit transfer text (`isTransferDescriptionMerchantKey`) are excluded before choosing evidence rows, so older business evidence still counts; a key with only those rows becomes `NONE` without AI. Identification sends one user's merchants per call (`src/app/modules/banking/categorization/providers/claude-merchant-contract.json`) with no amounts, dates or references; a business or payment service with a brand becomes `IDENTIFIED`, the rest `NONE`. Every answer also stores the model's `kind` (`MERCHANT_KINDS`), so a person and an unclear name, both `NONE`, stay apart for recurring detection. A returned domain is kept only when `toMerchantDomain` accepts it (a registrable domain or one short label below it; `src/app/modules/banking/merchant-logos/merchant-domain.spec.ts`). Anything else is stored as no domain, with no lookup, fetch, logo.dev or favicon request: a crafted payment description could otherwise make the model answer a hostname whose labels carry the owner's other merchant names to an attacker's name server. A business also gets its `company`: the business that sells the brand. A payment service's company is always its brand, so money it moved never joins another business's group. A business brand keeps the first company recorded for it per user: the model can name another for a second key, which would split its spending.
3. Fetch per domain (below). Failures retry a few times, then become `MISSING` with a recheck; `READY` logos refresh too (schedule in `src/app/modules/banking/merchant-logos/merchant-logo.service.ts`).

Identification calls the Anthropic API under categorization's failure rule (`docs/categorization.md` § Calls and failure handling). An unavailable API leaves merchants pending without an attempt; any other failure, including an unusable answer, counts as an attempt. Every billed reply writes a usage record under the merchants' account, as categorization's calls do. A merchant whose every row waits for its owner's AI allowance stays pending, unsent, until one of them leaves the wait (`docs/ai-limits.md`).

## Choosing the image

`fetchLogo` keeps the sharpest candidate:

1. logo.dev (only with `LOGO_DEV_SECRET_KEY`). Rank by the original's size in `source`, never by the download, which is always enlarged. No answer blocks the fallbacks.
2. Below full size: the site's own icons (`iconCandidates`). Declared sizes lie, so smaller ones are all tried.
3. Still below: the favicon service. Largest wins.

Handled traps; keep them tested:

- A manifest counts only if its name spells a hostname label ("App", "Webshop" belong to the hosting software and their large icon would beat the brand). Manifest icons rank after page icons.
- `isPlatformDefaultIcon` rejects CMS stand-ins (`/wp-includes/images/`).
- A walled homepage still gets the conventional paths tried; many serve large icons anyway.
- Icon URLs that return HTML with 200 fail to decode and the next candidate runs. Blank results (white mark on transparency), animations and tiny sources are rejected.
- logo.dev can return a site's large link-preview picture as its logo. `isAdvertPicture` rejects a wide picture whose corners are filled and whose whole area has many colours: the filled wide signs measured had 60 at most, the one advert 420. A refresh never keeps a stored one.
- BMP-only ICOs use the encoder's own decoder; sharp reads none.
- A parked or for-sale homepage ends as `MISSING` (hiding any stored logo) and skips logo.dev.

## Trust rules

The model can name a plausible domain that belongs to someone else, so only the site's own words confirm it (`chooseMerchantLogos`, `siteMatchesBrand`):

- Site names come from the same homepage fetch as the image.
- If the site states names, one must spell the brand in whole tokens: a run of consecutive tokens, joined, equals the brand's joined tokens, or for a brand of six or more characters its trailing-s variant ("Example Shop" matches "ExampleShop Online", "Example Mart" not "Example Martin Plumbing"). Never prefix or substring matching (`src/app/modules/banking/merchant-logos/merchant-site.spec.ts`).
- Site whose names leave the brand out ("Become a franchisee"): the domain's first label spells the whole brand and the page text spells that label in whole tokens (`textNamesDomain`). A lapsed domain passes the first while it serves spam; addresses in the text don't count.
- Sub-brand on a parent's site: confident domain and a site name spelling the domain's **first** label, joined or as initials; later labels can be a public suffix (`co` in `.co.uk`) that any two-word name's initials spell.
- Product on its company's site: the merchant's `company` spells (joined tokens) the brand of another merchant whose own rules confirmed the same logo, however the product's own check went. A company whose merchant points at another site lends nothing.
- Loaded, no names: hostname spelling or a confident domain. Homepage not loaded: confident domain only. Otherwise a site naming itself something else never confirms, however confident the domain (a lapsed domain serving spam).
- Token-run scans stop once no spelling starts with the run, or a long title costs quadratic time on the event loop.
- A refresh without the homepage keeps the stored logo and its confirming names (never an error page's), replacing it only with one at least as sharp.
- Merchants of one brand (joined tokens) show its best trusted logo: colour before `monochrome`, then larger source; on a tie a merchant keeps its own.

## Fetching and rendering safety

- All outbound site requests go through `MerchantSiteFetcher`: https with a DNS hostname, every hop resolved to public unicast and connected to that checked address, with redirect, byte and time limits and no cookies.
- Every hop races a deadline promise and truncated reads return at the limit: `stream.pipeline` can fail to settle (oversized compressed page then a reset) and abort cannot end it. Reproduce with a response whose `_destroy` never calls back.
- In process only PNG/JPEG/WebP/GIF buffer loaders are unblocked. SVG renders in a size- and time-limited child (`src/app/modules/banking/merchant-logos/merchant-svg.ts`). Some SVGs render for minutes and sharp's `.timeout()` cannot stop librsvg, so in-process rendering would wedge the queue.
- Output: square PNG on white, capped at `MERCHANT_LOGO_SIZE` (a ceiling, not a quality guarantee).

## Main colour

- `findLogoColor` runs when an image is stored; the merchant ranking returns it.
- It counts only while `mainColorVersion` equals `version`: an earlier API can replace an image alone. Null then means none usable.
- `fillColors` does missing ones from stored images, queued by start and reconcile. To recompute, clear `mainColorVersion`.

## Serving

- 404 unless the logo is `READY`, the version matches and one of the caller's `IDENTIFIED` merchants references it. The route is in `test/e2e/auth/auth-guard.e2e.spec.ts`.
- Set `Cache-Control: private, max-age=31536000, immutable` inside the handler after the lookup (`@Res({passthrough: true})`, return a typed `StreamableFile`). `@Header()` runs before the handler and would cache a 404 as immutable; the E2E asserts a refusal has no `cache-control`.
- The version is the image hash, so a new image gets a new URL.
- `GET /merchant-logos/:id/:version/:algorithm` serves every version in `MERCHANT_LOGO_MASK_VERSIONS` so a client holding an older URL keeps its logo. It runs `getLogoImage` before any derivative lookup, cache hits included, so it refuses whatever the logo route refuses; an empty or undecodable mask is an uncached 404.
- `mask-v2` takes the corner colour as background when the edge band rings a plain, centred, round window (`isRingWindow`): ring windows measure 0.98 or more, padded badge shapes 0.91 to 0.93.
- `mask-v3` also takes it for line art (`isLineArt`), and for a mark drawn on the corner colour (`isOpenMark`) however much of the edge the band covers; earlier versions do that only below half.
- Redis caches only successful derivative PNGs; nothing in the database changes. Any pixel-affecting algorithm change requires a new algorithm version; earlier versions keep their exact output.
- Before adding a version, byte-diff it against the previous one over the stored logos (restored backup) and a public corpus covering plain, edge-to-edge, badge, rounded-square and full-bleed icons, and review every changed mask.

## Tests

- E2E: `enableMerchantLogosE2e()` at module scope; spy only on the model, logo.dev and site-fetch boundaries; real queue, worker, database, HTTP; `waitFor` from `test/utils/wait-utils.ts`.
- Failure branches: per-test `Set`s of unreachable or walled hostnames read by the fetch spy, not a second mock setup.
- Mask fixtures are generated synthetic artwork with decoded-pixel reference digests, not downloaded logos.

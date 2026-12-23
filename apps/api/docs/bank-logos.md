# Bank logos

Bank artwork comes from Enable Banking, in its original colours. Logos are display only and never affect bank identity, authorization or financial data.

## HTTP contract

`GET /bank-connections/aspsps` and `GET /bank-connections` expose `logo.metadataUrl`, a same-origin path whose name segment is base64url-encoded so punctuation and slashes survive reverse-proxy path normalization. Metadata returns one PNG `url`, used in both themes. The first load is lazy and clients request metadata only when a logo slot enters the viewport, so opening a catalogue never downloads all its artwork. Logo sources come from the cached country catalog that authorization and sync also read.

Both routes require a verified session; their cache headers, and none on errors, are pinned by `test/e2e/banking/bank-logo.e2e.spec.ts`.

## Conversion

`src/app/modules/banking/bank-logos/bank-logo.ts` owns the versioned converter, which removes only a near-white background field connected to the edges and keeps every other pixel. Pixel-affecting changes require a new converter version, because image URLs are immutable and cached for a year, and a visual comparison of the result. No bank-specific exceptions or alternate logo sources exist.

## Fetching and caching

Only catalogue-provided URLs are logo sources; a request cannot supply a fetch target. Fetching uses `MerchantSiteFetcher`'s checks, and SVG renders in the merchant renderer's isolated child.

A logo that was shown once is stored in `bank_logos`, one row per bank, and served from there: it shows when Enable Banking or the image host is unreachable, and on staging, which has neither. A bank gets a row only when the catalogue lists it with a logo. The first request for a stored logo more than a day after its last check answers from the row and checks the source in the background; a failed check keeps the logo and waits another day. A new converter version reaches stored logos through the same check.

`LogoCache` (`src/app/modules/banking/bank-logos/logo-cache.ts`) keys each derivative by source-byte hash plus converter version, so banks that share a source fetch it once a day. Before a check can replace a stored logo, the old one goes into this cache, because an address handed out just before still points at it. A mismatching hash or unknown algorithm returns 404, never different pixels at an immutable URL.

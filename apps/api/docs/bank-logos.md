# Bank logos

Bank artwork comes from Enable Banking, in its original colours. Logos are display only and never affect bank identity, authorization or financial data.

## HTTP contract

`GET /bank-connections/aspsps` and `GET /bank-connections` expose `logo.metadataUrl`, a same-origin path under `/bank-connections/aspsps/logos/:country/:name`. The name segment is UTF-8 encoded as base64url so punctuation and slashes survive reverse-proxy path normalization. The web app loads the provider's `logoUrl` directly only for a bank without `metadataUrl`.

Metadata returns one PNG `url`, used in both themes. Conversion is lazy: opening a catalogue never downloads all its artwork, and clients request metadata only when a logo slot enters the viewport. Logo sources come from the cached country catalog that authorization and sync also read, so showing connected banks does not list every supported bank again.

Both routes require a verified session; their cache headers, and none on errors, are pinned by `test/e2e/banking/bank-logo.e2e.spec.ts`.

## Conversion

`src/app/modules/banking/bank-logos/bank-logo.ts` owns the versioned converter. It removes only a near-white field connected to the edges that covers most of the boundary and three corners; enclosed white and white lettering on transparent edges stay, and every other pixel keeps its RGB and alpha.

Pixel-affecting changes require a new converter version, because image URLs are immutable and cached for a year, and visual comparison of the resulting artwork. No bank-specific exceptions or alternate logo sources exist.

## Fetching and caching

Only catalogue-provided URLs are logo sources; a request cannot supply a fetch target. `MerchantSiteFetcher` supplies the public-address, redirect, timeout and byte-limit checks, and SVG renders in the merchant renderer's isolated, time-limited child.

`LogoCache` is shared with merchant masks and keys each derivative by source-byte SHA-256 plus converter version. An evicted image is rebuilt from its catalog source; a mismatching hash or unknown algorithm returns 404, never different pixels at an immutable URL.

Visual acceptance uses a public-logo corpus converted by the compiled API code and rendered by the built shared web component beside the production wordmark.

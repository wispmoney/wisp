# Import test files

Each hand-made file has its own folder under `test/import-files/`: `<country>/<bank>/<case>/`, or `any-bank/<case>/` for one that belongs to no single bank. A bank in `BANK_LIST` uses its id and country (for a bank with no country, its `logoCountry`). Beside the file:

- source.json: what the file is and which public sources its shape comes from. `null` means unknown; an empty `publicSources` means there is none. `exportYear` and `licence` are those of the sources. Licences other than MIT were read for their facts only: no public sample was copied as it is, and accounts, names, amounts and references are invented or published examples. `originalSha256` and `repair` are for a file made from a real one.
- expected.json: every field Wisp reads, for a file its own readers read. Write it from the file, never from the reader's output. A file without one needs a saved column mapping (`"read": "saved-mapping"`) or is refused with the code in `read`.

`test/utils/import-files.ts` loads and checks them, and is the only code that knows the folder; specs name a file by its path in it. Every file with an expected.json is compared field by field, and imported twice (`src/app/modules/file-import/import-files.spec.ts`). One with an opening and a closing balance around its rows, or at least three rows that each state a balance, must also be refused when a middle row is altered, removed or cut (`test/utils/damaged-copies.ts`); `UNSEEN_DAMAGE` in `src/app/modules/file-import/parsers/parse-file.spec.ts` lists the damage a reader can't see, with the reason.

The OFX reader (`src/app/modules/file-import/parsers/ofx.ts`) follows the structure of [actualbudget/actual's ofx2json.ts](https://github.com/actualbudget/actual/blob/435750e0c16b0119d8c9d1749a530b3bbe7d32af/packages/loot-core/src/server/transactions/import/ofx2json.ts) (MIT): the statement paths, the declared-charset decoding and the decimal comma. Its tokenizer is written for Wisp; no code was copied.

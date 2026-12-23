# Import test files

Each file, hand-made or rewritten from a public export, has its own folder under `test/import-files/`: `<country>/<bank>/<case>/`, or `any-bank/<case>/` for one that belongs to no single bank. A bank in `BANK_LIST` uses its id and country (for a bank with no country, its `logoCountry`). Beside the file:

- source.json: what the file is and which public sources its shape comes from. `null` means unknown; an empty `publicSources` means there is none. `exportYear` and `licence` are those of the sources. Licences other than MIT were read for their facts only: no public sample was copied as it is, and accounts, names, amounts and references are invented or published examples. `originalSha256` and `repair` are for a file made from a real one, which has `"origin": "rewritten"` (see "Rewriting a public file").
- expected.json: every field Wisp reads, for a file its own readers read. Write it from the file, never from the reader's output (the rewriting tool does so for a rewritten file). A file without one needs a saved column mapping (`"read": "saved-mapping"`) or is refused with the code in `read`.
- rewrite.json: only beside a rewritten file, the rules it was rewritten with.

`test/utils/import-files.ts` loads and checks them, and is the only code that knows the folder; specs name a file by its path in it. Every file with an expected.json is compared field by field (`src/app/modules/file-import/parsers/parse-file.spec.ts`), then uploaded twice through the import API to PostgreSQL, where its stored transactions and balances must match and the second upload adds nothing (`test/utils/import-test-files.ts`, run in parts so that CI spreads them over its shards and none passes the daily sign-up limit). One with an opening and a closing balance around its rows, or at least three rows that each state a balance, must also be refused when a middle row is altered, removed or cut (`test/utils/damaged-copies.ts`); `UNSEEN_DAMAGE` in `src/app/modules/file-import/parsers/parse-file.spec.ts` lists the damage a reader can't see, with the reason. A file of a layout with a closing line (`skipAfter`) is also cut at every byte: each cut is refused or reads every row.

Every verified bank in `BANK_LIST` needs a rewritten file read by one of its readers (`src/app/modules/file-import/parsers/tables/bank-list.spec.ts`, which names the exceptions).

What makes a bank verified is a real export that one of Wisp's own readers reads correctly, row for row. A real export is an owner's own, a public anonymised one of any year, or an example the bank publishes, when its help shows that private customers can download that format. A hand-made sample or a layout from the column mapper never does.

## Checking a hand-made file

A file modelled on a real or public export must share none of its values. Keep that export outside the repo and run `npm run import-file:check-copied -- <original> <new file>` in `apps/api`. It names each value both files hold by its first place and its size, never the value, in two lists:

- Values: amounts, account numbers and references. The command fails while there is one: invent another value, even when the match is a coincidence.
- To read in the new file: words, codes, and numbers that may be something else, such as a whole amount in a text file, a number that can also be a date, or two numbers that share only some digits. Keep only the bank's own headings, labels and codes, and ordinary payment words.

It doesn't look at dates written with separators, zero, whole amounts under 100 written as text, words of one or two letters, tags of an XML or OFX file, or any sheet of a workbook after the first, and it can't see a reworded text. It refuses an archive: compare each file in it.

## Rewriting a public file

Only a public export is rewritten, and source.json must link it. A rewritten file keeps the order, weekdays and word lengths of the original, and its dates move by a number of weeks anyone can work out from `originalSha256`. From a private export, make a file by hand with a few invented payments that show its quirks, and note no hash.

A real export shows quirks nobody would invent, but holds someone's bank data, so only its shape comes into the repo. `test/rewrite-import-file/` keeps every byte that isn't a value (encoding, separators, quotes, line ends, spacing, codes) and invents the rest: names, texts, references, accounts, dates and amounts, with balances that add up. A name gets the same new name throughout a file; some are awkward on purpose, such as "Saldo". The same original and rules always give the same file.

To add a bank:

1. Keep the original outside the repo. Create the case folder with its source.json, `originalSha256` being the original's.
2. Write rewrite.json from the original (its fields are in `test/rewrite-import-file/rules.ts`), never from Wisp's layout: `language` for the new names; `keep`, the bank's own words, codes and ordinary payment words; `columns` for a CSV file or workbook; `rowOrder` when the file states balances; and `replace` for placeholder or scrambled texts (`match` is a regular expression, `#` in `with` an invented digit).
3. Run `npm run import-file:rewrite -- <original> <case folder>` in `apps/api`. It writes the new file and expected.json, and prints each field Wisp reads differently: find out which of the two is wrong before going on.
4. Read the new file next to its original, row by row, and check in expected.json the fields the tool takes from Wisp's reading: references, codes, layout, bank and sequence number.

The tool writes nothing when the new file still holds a word, an account number, or a number or amount of five or more digits of the original that `keep` doesn't list, when its structure differs, or when its balances don't follow from its rows. It names the line, the kind of value and its length, and a word's first letter, never the value. It also refuses a file it couldn't write back exactly, such as one with a stray quote inside a cell, and a workbook with a part it doesn't look into. It stops as well when `match` or `with` repeats a number of five or more digits of the original that `keep` doesn't list. All of rewrite.json is published, and nothing checks its words: list no name, place or number of a person there, and describe a text to replace by its shape.

A new file type is one reader in `test/rewrite-import-file/readers/` that says which characters are values and what each row holds, listed in `READERS`. The country of an account number needs its shape in `test/rewrite-import-file/ibans.ts`.

## Mapper rerun

`npm run test:mapper-rerun` asks the column mapper to map each rewritten CSV file and compares the rows its layout reads with expected.json. Run it by hand only: every file is a model call through the local `claude` CLI on the signed-in subscription, never the paid API. `FILE_IMPORT_MAPPER_MODEL` picks the model.

## Sources

The OFX reader (`src/app/modules/file-import/parsers/formats/ofx.ts`) follows the structure of [actualbudget/actual's ofx2json.ts](https://github.com/actualbudget/actual/blob/435750e0c16b0119d8c9d1749a530b3bbe7d32af/packages/loot-core/src/server/transactions/import/ofx2json.ts) (MIT): the statement paths, the declared-charset decoding and the decimal comma. Its tokenizer is written for Wisp; no code was copied.

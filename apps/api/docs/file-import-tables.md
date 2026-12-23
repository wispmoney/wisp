# Statement tables

How CSV files, workbooks and web page tables are read by layout. The other formats, and how a file's reader is picked: `file-import-formats.md`.

## Workbooks and web page tables

- **Web page tables.** Some banks (Openbank) name a web page `.xls`. An HTML page holding one table without merged cells is read as a workbook of text cells, so its layouts have the workbook source; any other page is `unsupported_format`, as is one inside a ZIP. Banks leave cells unclosed, which an XML parser refuses. Text that isn't valid UTF-8 is read in the charset the page declares. A missing table end tag means the file was cut: `parse_failed`.
- **Old Excel files.** One saved layout reads a bank's binary `.xls` and its `.xlsx`. A small `.xls` can repeat one long text in every cell, so cells and characters have limits, set by the parser child's memory.
- A workbook cell that is neither text nor a number (a boolean, an error or an ISO date) refuses the file, since statement exports write none.

## Built-in layouts

The built-in bank CSV layouts are in `src/app/modules/file-import/parsers/tables/layouts/`; where each shape comes from is recorded beside its test files (`import-test-files.md`). The built-in CSV layouts rest on public descriptions and samples; none has been checked against a current export.

Wisp's own transactions CSV, from "Export all data" and "Export this view", is a built-in layout too (`src/app/modules/file-import/parsers/tables/layouts/wisp-export.ts`), so an export imports into any account. Rows of an account without an IBAN go by the bank name `Wisp` and currency. Text cells a spreadsheet would run as formulas start with an apostrophe, which importing removes.

Adding a bank's CSV export is a new entry in its country's file (`src/app/modules/file-import/parsers/tables/layouts/`) and a file rewritten from a public export (`import-test-files.md`), not a new parser; unit tests fail until both exist and `BANK_LIST` names the layout. Write a parser only where columns can't describe the file.

## Columns and cells

The rules here and in the next two sections hold for any layout (`src/app/modules/file-import/parsers/tables/csv-layout.ts`).

- A counterparty cell holding a BIC, a space and an IBAN (Triodos) is read as that IBAN. On a card export the settlement date is the booking date and the purchase date the transaction date. A mapper layout with yearless settlement dates (SJ Prio) books on purchase dates, refusing blank settlements.
- A layout can take the other party from payer and payee columns by direction (DKB, Oberbank, Intesa): the holder fills the other side.
- A `YYYY.MM.DD` date may end in a dot (`2026.10.05.`), as Hungarian banks write it.
- An amount or balance that writes a currency code (`-12,50 PLN`) must write the row's currency, or the layout does not read the file.
- A transaction written over several lines (Société Générale) is one row: a line filling only the description column carries on the row above. The layout must come from a file with such a line between two rows: one below the last row could be a closing line.
- Cells past the header join the last column, a description, when most rows have some, in varying numbers (livebank); never in comma separated files or beside two amount columns, where stray delimiters mislead. Saved layouts always join, refusing rows that may hide balances or amounts.

## Where a file ends

- A built-in layout's closing line has a word in the booking date column. A date there, even cut, means the file lost its end: `parse_failed`, without the mapper.
- A text file without a final line break may have lost its end. A saved layout keeps whether its own file had one (`endsWithLineBreak`); the model is neither asked nor told. A lost end is `parse_failed`, without the mapper, once every other saved layout was tried:
  - Last amount: the last line is a transaction, or the only line that doesn't read, and its last cell, filled or empty, is in an amount or balance column. Built-in layouts refuse this, and saved ones whose file had the line break.
  - Closing line: a saved layout whose file had the line break refuses this. Another refuses it only when the last line holds a date in the booking date column or stops there at the start of one, so `3;transactions;` closes a table and a closing line that starts with a date doesn't.
  - Unseen: a cut between two lines, in a last description, before the date where no line break is recorded, or in a last booking status (Sparkasse CSV-MT940).

## Rows left out

- A saved layout omits opening and closing balance lines without value dates (BancoPosta) at the table's ends if account, signs and sums match the rows, otherwise refusing the file: payments can be so named.
- Rows marked not booked yet, by a status or date cell (`PENDING_WORDS`), a status outside the booked words (BNP Paribas Fortis) or, in any layout, a description ending (`PENDING_SUFFIXES`), are skipped and counted, never imported.
- A table the bank titles as pending (`PENDING_TABLE_TITLES`: "Movimientos pendientes" on Bankinter's card export), under the header of the table above it and at the end of the file, is left out with its total, and its rows count as skipped. Mapping and reading drop it before anything else, so one saved layout reads the export with or without it. Any other second table is refused: a title such as "pendientes de liquidar" names booked payments not billed yet.

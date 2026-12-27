# Statement file formats

The readers in `src/app/modules/file-import/parsers/`, for the import described in `file-import.md`. `src/app/modules/file-import/parsers/parse-file.ts` picks one by content; the user's own saved layouts learned by the mapper come after the built-in ones. CSV files, workbooks and web page tables read by layout: `file-import-tables.md`.

Not read: QIF, PDF.

The standard readers (MT940, CAMT, OFX) take fields from the text by general rule, never per bank.

## MT940

- **`:86:`.** `src/app/modules/file-import/parsers/formats/mt940-information.ts` lists the subfields, codes and keywords. A full 27-character German `?nn` subfield (DK) runs on into the next without a space. SWIFT-style codes (`/BENM/`) are written continuously, so wrapped lines join without a space; without a `NAME` code the payer's `/ORDP/` names a credit's counterparty and the payee's `/BENM/` a debit's. A valid IBAN ending either, after `?` or a space, is the account; other text after `?` is dropped from the name, but a number after a space stays. The description omits `/BENB/`, the payee's bank. A field may leave out the first code's slash. Free text names the counterparty only when its first line leads with an IBAN, or by the Polish keywords; any other free text stays in the description, since banks' narrative takes any shape. Several `:86:` fields after one entry (mBank) are read as one. ABN AMRO keeps its own reader (`src/app/modules/file-import/parsers/banks/abn-amro.ts`).
- **Encoding.** MT940 names no character set. UTF-8 when the file decodes as such; otherwise the first `:25:` IBAN's country decides between the Central European code pages and Windows-1252 (`src/app/modules/file-import/parsers/formats/mt940.ts`).
- **Header.** A statement ends at `-`, or `-}` closing a SWIFT message, so each message keeps its own header; statements with none share the one above. The bank's BIC comes only from a SWIFT output message's sender, the basic header's address, or a BIC line over a `940` line (as ABN AMRO writes it), kept without its branch. Any other header line gives none, since a bank's name can look like a BIC.
- **`:61:` and balances.** Banks pad fields with spaces where the standard has none, and may leave out the entry date: the entry is then booked on its value date (ABN AMRO: on the statement's date). A date of the 29th to 31st in a shorter month (30/360 interest entries, such as 30 February) is that month's last day. A statement whose entries do not add up to its closing balance is refused, and so is a file whose `:64:` available balance does not read as a balance (a file cut inside it).

## CAMT

Amounts are `xs:decimal`, so `.21` reads as 0.21, and a `Dt` may end with a time zone, which is dropped: the date is read as written. The remittance text is the unstructured lines, then structured text and creditor references (Belgian structured communication, RF, Swiss QR) as written. The ultimate creditor or debtor is the counterparty when no direct one is named. A camt.052 report is read like a statement: pending entries are skipped, and balances come only from the booked opening and closing balances, never an interim one.

## OFX

HTTP-style header lines above the OFX header are skipped. A file that decodes as UTF-8 is read so, as banks declare one `CHARSET` and write another. Only `DTPOSTED` books a transaction. OFX states no opening balance, so nothing shows that rows no longer add up to the ledger balance: an altered amount still imports. Banks can date that balance weeks after the period, so a file covers through `DTEND` (or an earlier balance day), else its last payment (`periodThrough`). The statement's end tag closes an unclosed `BANKTRANLIST`. A bank account without an IBAN is named by `BANKID`, `BRANCHID` and `ACCTID` together, since an account number is unique only at its bank; a card by its `ACCTID`.

## Revolut and ABN AMRO TXT

Revolut names no account: one statement per currency. Per product and currency, each completed row after the first states the previous balance plus its amount less its fee. A row not completed is left out; one with a balance was edited. ABN AMRO's TXT chains per account and currency. A broken chain or edited row refuses the file; rows cut off at either end go unseen.

## Row order and direction

- **Row order.** Revolut, ABN AMRO's TXT export and nearly all MT940 statements list rows oldest first and are read so; CAMT, OFX and bank CSV files come in either order.
- **Direction.** CAMT and MT940 rows keep the credit or debit the file states. Other readers take it from the amount's sign, a zero amount being a credit; Revolut leaves zero rows out. A saved layout can state that positive is money out (SJ Prio).

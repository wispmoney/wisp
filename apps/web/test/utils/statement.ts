import {type Page, expect} from '@playwright/test';
import type {BankTransaction} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS} from '../fixtures';

export type StatementPayment = {name: string; amount: string; day: string};

export function camtStatement(payments: readonly StatementPayment[], iban = 'NL91ABNA0417164300') {
  const entries = payments
    .map(({name, amount, day}, index) => {
      const debit = amount.startsWith('-');
      return (
        `<Ntry><Amt Ccy="EUR">${amount.replace('-', '')}</Amt>` +
        `<CdtDbtInd>${debit ? 'DBIT' : 'CRDT'}</CdtDbtInd><Sts>BOOK</Sts>` +
        `<BookgDt><Dt>${day}</Dt></BookgDt><ValDt><Dt>${day}</Dt></ValDt>` +
        `<AcctSvcrRef>EXAMPLE${index}</AcctSvcrRef>` +
        `<BkTxCd><Domn><Cd>PMNT</Cd><Fmly><Cd>CCRD</Cd><SubFmlyCd>POSD</SubFmlyCd></Fmly></Domn></BkTxCd>` +
        `<AddtlNtryInf>${name}</AddtlNtryInf></Ntry>`
      );
    })
    .join('');
  return Buffer.from(
    `<?xml version="1.0" encoding="UTF-8"?>` +
      `<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt>` +
      `<GrpHdr><MsgId>EXAMPLE</MsgId><CreDtTm>2026-10-31T00:00:00</CreDtTm></GrpHdr>` +
      `<Stmt><Id>EXAMPLE-${iban}</Id><Acct><Id><IBAN>${iban}</IBAN></Id><Ccy>EUR</Ccy>` +
      `<Svcr><FinInstnId><BIC>ABNANL2A</BIC></FinInstnId></Svcr></Acct>` +
      `<Bal><Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp><Amt Ccy="EUR">1000.00</Amt>` +
      `<CdtDbtInd>CRDT</CdtDbtInd><Dt><Dt>2026-10-31</Dt></Dt></Bal>${entries}</Stmt>` +
      `</BkToCstmrStmt></Document>`,
  );
}

export async function importStatement(
  page: Page,
  payments: readonly StatementPayment[],
  iban?: string,
) {
  const response = await page.request.post(`${API_URL}/bank-imports`, {
    multipart: {
      files: {
        name: 'statement.xml',
        mimeType: 'application/xml',
        buffer: camtStatement(payments, iban),
      },
    },
    headers: APP_ORIGIN_HEADERS,
  });
  expect(response.status()).toBe(201);
}

export async function importedTransactions(page: Page) {
  const response = await page.request.get(`${API_URL}/bank-transactions?pagination[pageSize]=50`, {
    headers: APP_ORIGIN_HEADERS,
  });
  expect(response.status()).toBe(200);
  return ((await response.json()) as {transactions: BankTransaction[]}).transactions;
}

export async function addNote(page: Page, id: string, note: string) {
  const response = await page.request.patch(`${API_URL}/bank-transactions/${id}/note`, {
    data: {note},
    headers: APP_ORIGIN_HEADERS,
  });
  expect(response.status()).toBe(200);
}

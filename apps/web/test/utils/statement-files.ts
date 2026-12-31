import {type APIRequestContext, type Page, type Request, expect} from '@playwright/test';
import type {
  BankConnection,
  BankImportList,
  BankImportSummary,
  UpdateBankAccountRequest,
} from '@wisp/contracts';
import {addDays, format} from 'date-fns';

import {API_URL, APP_ORIGIN_HEADERS} from '../fixtures';
import {fulfillJson} from './api-mocks';

export const EXAMPLE_IBAN = 'NL91ABNA0417164300';
export const OTHER_IBAN = 'DE89370400440532013000';
export const THIRD_IBAN = 'FR1420041010050500013M02606';

export function exampleNlIban(number: number) {
  const bban = `ABNA${String(number).padStart(10, '0')}`;
  const digits = `${bban}NL00`.replace(/[A-Z]/g, (letter) => String(letter.charCodeAt(0) - 55));
  return `NL${String(98n - (BigInt(digits) % 97n)).padStart(2, '0')}${bban}`;
}

const AMSTERDAM_YEAR = new Intl.DateTimeFormat('en', {
  year: 'numeric',
  timeZone: 'Europe/Amsterdam',
});

export const withAmsterdamYear = (words: string, year: number) =>
  AMSTERDAM_YEAR.format(new Date()) === `${year}` ? words : `${words} ${year}`;

type StatementEntry = {
  amount: string;
  day: string;
  info: string;
  valueDateOnly?: boolean;
  reference?: string;
  counterparty?: string;
};

export type Statement = {
  iban?: string;
  bic?: string;
  currency?: string;
  opening?: string;
  closing?: string;
  entries: StatementEntry[];
};

export const daysAgo = (days: number) => format(addDays(new Date(), -days), 'yyyy-MM-dd');

function balance(type: string, amount: string, currency: string, day: string) {
  return (
    `<Bal><Tp><CdOrPrtry><Cd>${type}</Cd></CdOrPrtry></Tp><Amt Ccy="${currency}">${amount.replace('-', '')}</Amt>` +
    `<CdtDbtInd>${amount.startsWith('-') ? 'DBIT' : 'CRDT'}</CdtDbtInd><Dt><Dt>${day}</Dt></Dt></Bal>`
  );
}

export function camt053(...statements: Statement[]) {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt>' +
    '<GrpHdr><MsgId>EXAMPLE</MsgId><CreDtTm>2026-01-01T00:00:00</CreDtTm></GrpHdr>' +
    statements
      .map(
        ({iban = EXAMPLE_IBAN, bic = 'ABNANL2A', currency = 'EUR', opening, closing, entries}) => {
          const days = entries.map(({day}) => day).sort();
          return (
            `<Stmt><Id>EXAMPLE-STMT</Id><Acct><Id><IBAN>${iban}</IBAN></Id><Ccy>${currency}</Ccy>` +
            `<Svcr><FinInstnId><BIC>${bic}</BIC></FinInstnId></Svcr></Acct>` +
            (opening ? balance('PRCD', opening, currency, days[0]) : '') +
            (closing ? balance('CLBD', closing, currency, days[days.length - 1]) : '') +
            entries
              .map(
                ({amount, day, info, valueDateOnly, reference, counterparty}) =>
                  `<Ntry><Amt Ccy="${currency}">${amount.replace('-', '')}</Amt>` +
                  `<CdtDbtInd>${amount.startsWith('-') ? 'DBIT' : 'CRDT'}</CdtDbtInd><Sts>BOOK</Sts>` +
                  (valueDateOnly ? '' : `<BookgDt><Dt>${day}</Dt></BookgDt>`) +
                  `<ValDt><Dt>${day}</Dt></ValDt>` +
                  (reference ? `<AcctSvcrRef>${reference}</AcctSvcrRef>` : '') +
                  '<BkTxCd><Domn><Cd>PMNT</Cd><Fmly><Cd>CCRD</Cd><SubFmlyCd>POSD</SubFmlyCd></Fmly></Domn></BkTxCd>' +
                  (counterparty
                    ? `<NtryDtls><TxDtls><RltdPties><${amount.startsWith('-') ? 'Cdtr' : 'Dbtr'}><Nm>${counterparty}</Nm></${amount.startsWith('-') ? 'Cdtr' : 'Dbtr'}></RltdPties></TxDtls></NtryDtls>`
                    : '') +
                  `<AddtlNtryInf>${info}</AddtlNtryInf></Ntry>`,
              )
              .join('') +
            '</Stmt>'
          );
        },
      )
      .join('') +
    '</BkToCstmrStmt></Document>'
  );
}

export const statementFile = (name: string, content: string | Buffer) => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: Buffer.isBuffer(content) ? content : Buffer.from(content),
});

/** XLS: an Office file of the kind old Excel wrote, whose directory names no workbook. */
export const OFFICE_FILE_WITHOUT_WORKBOOK = (() => {
  const file = Buffer.alloc(3 * 512);
  Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(file);
  file.writeUInt16LE(9, 30);
  file.writeUInt32LE(1, 44);
  file.writeUInt32LE(1, 48);
  file.writeUInt32LE(0xfffffffd, 512);
  file.writeUInt32LE(0xfffffffe, 516);
  return file;
})();

export async function importStatements(
  request: APIRequestContext,
  files: ReturnType<typeof statementFile>[],
  importId?: string,
) {
  const form = new FormData();
  if (importId) form.append('importId', importId);
  for (const {name, buffer} of files)
    form.append('files', new File([new Uint8Array(buffer)], name));
  const response = await request.post(`${API_URL}/bank-imports`, {
    multipart: form,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as BankImportSummary;
}

export const UNKNOWN_TABLE =
  'Day;Sum;What\n02.03.2026;-12,50;Example Shop\n03.03.2026;2500,00;Example Employer\n';

export async function reportMapperOn(page: Page) {
  await page.route(`${API_URL}/bank-imports`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const list = (await response.json()) as BankImportList;
    await fulfillJson<BankImportList>(route, {...list, mapper: true}, response);
  });
}

const RABOBANK_HEADER = [
  'IBAN/BBAN',
  'Munt',
  'BIC',
  'Volgnr',
  'Datum',
  'Rentedatum',
  'Bedrag',
  'Saldo na trn',
  'Tegenrekening IBAN/BBAN',
  'Naam tegenpartij',
  'Naam uiteindelijke partij',
  'Naam initiërende partij',
  'BIC tegenpartij',
  'Code',
  'Batch ID',
  'Transactiereferentie',
  'Machtigingskenmerk',
  'Incassant ID',
  'Betalingskenmerk',
  'Omschrijving-1',
  'Omschrijving-2',
  'Omschrijving-3',
  'Reden retour',
  'Oorspr bedrag',
  'Oorspr munt',
  'Koers',
];

export function rabobankExport(date: string) {
  const row = RABOBANK_HEADER.map(() => '');
  Object.assign(row, {
    0: EXAMPLE_IBAN,
    1: 'EUR',
    2: 'RABONL2U',
    3: '000000000000000001',
    4: date,
    5: date,
    6: '-12,50',
    7: '+987,50',
    9: 'Example Shop',
    19: 'Card payment',
  });
  const line = (cells: string[]) => cells.map((cell) => `"${cell}"`).join(',');
  return Buffer.from(`${line(RABOBANK_HEADER)}\r\n${line(row)}\r\n`, 'latin1');
}

const RABOBANK_CARD_HEADER = [
  'Tegenrekening IBAN',
  'Munt',
  'Creditcard Nummer',
  'Productnaam',
  'Creditcard Regel1',
  'Creditcard Regel2',
  'Transactiereferentie',
  'Datum',
  'Bedrag',
  'Omschrijving',
  'Oorspr bedrag',
  'Oorspr munt',
  'Koers',
];

export function rabobankCardExport(rows: Array<{day: string; amount: string; info: string}>) {
  const line = (cells: string[]) => cells.map((cell) => `"${cell}"`).join(',');
  const body = rows.map(({day, amount, info}, index) =>
    line([
      EXAMPLE_IBAN,
      'EUR',
      '1234',
      'Example Card',
      'EXAMPLE HOLDER',
      '',
      String(index + 1).padStart(10, '0'),
      day,
      amount.replace('.', ','),
      info,
      '',
      '',
      '',
    ]),
  );
  return Buffer.from([line(RABOBANK_CARD_HEADER), ...body, ''].join('\r\n'), 'latin1');
}

export async function watchImportPosts(page: Page) {
  const sent = {previews: [] as Request[], uploads: [] as Request[]};
  for (const [path, requests] of [
    ['/bank-imports/preview', sent.previews],
    ['/bank-imports', sent.uploads],
  ] as const)
    await page.route(`${API_URL}${path}`, async (route) => {
      if (route.request().method() === 'POST') requests.push(route.request());
      await route.fallback();
    });
  return sent;
}

export async function nameNewAccounts(request: APIRequestContext, names: string[]) {
  const connections = await request.get(`${API_URL}/bank-connections`);
  const banks = (await connections.json()) as BankConnection[];
  const unnamed = banks.flatMap(({id, bankAccounts}) =>
    bankAccounts.filter(({alias}) => !alias).map((account) => ({id, account})),
  );
  for (const [i, {id, account}] of unnamed.entries())
    await expect(
      await request.patch(`${API_URL}/bank-connections/${id}/accounts/${account.id}`, {
        data: {alias: names[i]} satisfies UpdateBankAccountRequest,
        headers: APP_ORIGIN_HEADERS,
      }),
    ).toBeOK();
  return unnamed.map(({account}) => account.id);
}

export async function nameBank(request: APIRequestContext, accountId: string, bankName: string) {
  const connections = await request.get(`${API_URL}/bank-connections`);
  const owner = ((await connections.json()) as BankConnection[]).find(({bankAccounts}) =>
    bankAccounts.some(({id}) => id === accountId),
  );
  await expect(
    await request.patch(`${API_URL}/bank-connections/${owner?.id}/accounts/${accountId}`, {
      data: {bankName} satisfies UpdateBankAccountRequest,
      headers: APP_ORIGIN_HEADERS,
    }),
  ).toBeOK();
}

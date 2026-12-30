import {type Locator, type Page, expect} from '@playwright/test';

import {addDataPage, openStatementStep, reopenStatementStep} from './add-data-page';

type DroppedFile = {name: string; content: string | number[]};

export function statementImport(page: Page) {
  const addData = addDataPage(page);
  const {root: sheet} = addData;
  const importButton = sheet.getByRole('button', {
    name: /^Import ([\d,]+\stransactions?|this file|these files)$/,
  });
  const reminderDay = sheet.getByRole('button', {name: /^(Send on |Saving…)/});
  return {
    sheet,
    leave: () => addData.leave(),
    dropArea: sheet.getByRole('button', {name: /^Choose files/}),
    fileInput: sheet.getByTestId('bank-import-file-input'),
    chosenFiles: sheet.getByRole('list', {name: 'Chosen files'}).getByRole('listitem'),
    checkHeading: sheet.getByRole('heading', {name: 'Check before you import'}),
    importButton,
    importing: sheet.getByRole('button', {name: 'Importing…'}),
    done: sheet.getByRole('button', {name: /^(Go to Home|Back to .+)$/}),
    alert: addData.alert,
    fileRows: sheet.getByRole('button', {name: /^Transactions in th(is file|ese files)/}),
    importedRows: sheet.getByRole('button', {name: /^Imported transactions/}),
    rowList: {
      heading: sheet.getByRole('heading', {
        name: /^(Transactions in th(is file|ese files)|Imported transactions)$/,
      }),
      search: sheet.getByRole('searchbox', {name: 'Merchant, date or amount'}),
      count: sheet.getByRole('status').filter({hasText: /^[\d,]+( of [\d,]+)?\stransactions?$/}),
      rows: sheet
        .getByRole('list', {
          name: /^(Transactions in th(is file|ese files)|Imported transactions)$/,
        })
        .getByRole('listitem'),
    },
    back: sheet.getByRole('button', {name: 'Back', exact: true}),
    fact: (label: string) => sheet.getByRole('term').filter({hasText: label}).locator('..'),
    foundAccounts: sheet
      .getByRole('listitem')
      .filter({has: page.getByRole('textbox', {name: /^Account name/})}),
    balance: sheet.getByRole('form', {name: 'Balance today'}),
    reminder: sheet.getByRole('switch', {name: 'Remind me every month to add the next statement'}),
    reminderDay,
    async pickReminderDay(name: string) {
      await reminderDay.click();
      const days = page.getByRole('dialog', {name: 'Day of the month'});
      await days.getByRole('radio', {name, exact: true}).click();
    },
    wentTo: sheet.getByRole('list', {name: 'Went to'}).getByRole('listitem'),
    neverSent: {
      way: sheet.getByRole('button', {name: /^[\d,]+\stransactions? (not added|removed)/}),
      heading: sheet.getByRole('heading', {
        name: /^[\d,]+\stransactions? (not added|removed)$/,
      }),
      rows: sheet
        .getByRole('list', {name: /^[\d,]+\stransactions? (not added|removed)$/})
        .getByRole('listitem'),
      tick: (name: string | RegExp) => sheet.getByRole('checkbox', {name}),
      add: sheet.getByRole('button', {
        name: /^(Add( back)? [\d,]+\stransactions?|Adding( back)?…|Tick a transaction first)$/,
      }),
      again: sheet.getByRole('button', {name: 'Try again', exact: true}),
    },
    async open() {
      await openStatementStep(page);
      await sheet.getByRole('option', {name: 'Another bank'}).click();
      await sheet.getByRole('heading', {name: 'Get your file from your bank'}).waitFor();
    },
    async reopen() {
      await reopenStatementStep(page);
    },
    async confirm() {
      await importButton.click();
    },
    async drop(target: Locator, files: DroppedFile[]) {
      const transfer = await page.evaluateHandle((dropped) => {
        const data = new DataTransfer();
        for (const {name, content} of dropped)
          data.items.add(
            new File([typeof content === 'string' ? content : Uint8Array.from(content)], name),
          );
        return data;
      }, files);
      const takesFiles = () =>
        target.evaluate((element) => {
          const over = new DragEvent('dragover', {bubbles: true, cancelable: true});
          const dataTransfer = {types: ['Files'], dropEffect: 'none'};
          Object.defineProperty(over, 'dataTransfer', {value: dataTransfer});
          element.dispatchEvent(over);
          return dataTransfer.dropEffect;
        });
      await expect.poll(takesFiles).toBe('copy');
      await target.dispatchEvent('dragenter', {dataTransfer: transfer});
      await page.getByText('Drop to import').waitFor();
      await target.dispatchEvent('dragover', {dataTransfer: transfer});
      await target.dispatchEvent('drop', {dataTransfer: transfer});
    },
    async dropUnreadableFolder(target: Locator) {
      const transfer = await page.evaluateHandle(() => {
        DataTransferItem.prototype.webkitGetAsEntry = () =>
          ({
            isFile: false,
            isDirectory: true,
            name: 'statements',
            createReader: () => ({
              readEntries: (_: unknown, reject: (error: Error) => void) =>
                reject(new Error('The folder cannot be read')),
            }),
          }) as unknown as FileSystemEntry;
        const data = new DataTransfer();
        data.items.add(new File([], 'statements'));
        return data;
      });
      await target.dispatchEvent('drop', {dataTransfer: transfer});
    },
  };
}

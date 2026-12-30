import {BANK_LIST, bankShortName} from '@wisp/contracts';

import {createWebUrl} from '@core/config/web-url';
import {fileStepUrl} from '@modules/account/file-step-url';

const MOST_STEPS = 4;
const CHOOSE_BANK_PATH = '/import';

export function addDataReminderEmail(statementBankId: string | null, webBaseUrl: string) {
	const bank = BANK_LIST.find(({id}) => id === statementBankId);
	if (!bank)
		return {
			subject: 'Your reminder to add your transactions',
			preheader: 'Choose your bank to see how to get the file.',
			addDataUrl: createWebUrl(CHOOSE_BANK_PATH, webBaseUrl),
			addDataText: 'Choose your bank',
		};
	const bankName = bankShortName(bank);
	const {app, either, unstated, website} = bank.exportSteps;
	const elsewhere = app ?? either ?? unstated;
	const steps = elsewhere ?? website ?? [];
	return {
		subject: `Your reminder to add your ${bankName} transactions`,
		preheader: `Here is how to get the file from ${bankName}.`,
		bankName,
		steps: steps.slice(0, MOST_STEPS),
		hasMoreSteps: steps.length > MOST_STEPS,
		onlyOnWebsite: !elsewhere,
		addDataUrl: fileStepUrl(bank.id, webBaseUrl),
		addDataText: `Add your ${bankName} file`,
	};
}

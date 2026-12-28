import {BANK_LIST, bankShortName} from '@wisp/contracts';

import {fileStepUrl} from '@modules/account/file-step-url';

export function computerLinkEmail(bankId: string, webBaseUrl: string) {
	const bank = BANK_LIST.find(({id}) => id === bankId);
	const file = bank ? `${bankShortName(bank)} file` : 'file';
	return {
		subject: `Your link to add your ${file}`,
		preheader: 'Open this email on your computer to add the file.',
		file,
		fileStepUrl: fileStepUrl(bankId, webBaseUrl),
	};
}

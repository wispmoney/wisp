import {EmailService} from '@core/email/email.service';

import {getApp} from '../setup/e2e.setup';

export function holdEmails(): {fail: () => void} {
	let fail!: () => void;
	const held = new Promise<never>((_resolve, reject) => {
		fail = () => reject(new Error('Queue unavailable'));
	});
	held.catch(() => undefined);
	const send = jest.spyOn(getApp().get(EmailService), 'send').mockReturnValue(held);
	return {
		fail: () => {
			fail();
			send.mockRestore();
		},
	};
}

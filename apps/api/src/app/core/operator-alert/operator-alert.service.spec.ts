import {Logger} from '@nestjs/common';

import {EmailService} from '@core/email/email.service';

import {configurationWith} from '../../../../test/fixtures/configuration.fixture';
import {OperatorAlertService} from './operator-alert.service';

const alert = {kind: 'example-failure', subject: 'Example failure', text: 'Something failed.'};

function serviceWith(address: string | undefined, send: jest.Mock) {
	return new OperatorAlertService(
		{sendToOperator: send} as unknown as EmailService,
		configurationWith({OPERATOR_ALERT_EMAIL: address}),
	);
}

describe('OperatorAlertService', () => {
	afterEach(() => jest.restoreAllMocks());

	it('sends nothing and resolves false when no operator address is configured', async () => {
		const send = jest.fn();

		await expect(serviceWith(undefined, send).send(alert)).resolves.toBe(false);

		expect(send).not.toHaveBeenCalled();
	});

	it('resolves false and logs only the error name when the email cannot be queued, so the failure it reports stays the caller’s', async () => {
		const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
		const send = jest.fn().mockRejectedValue(new TypeError('Redis unavailable at example.ts.net'));

		await expect(serviceWith('operator@example.test', send).send(alert)).resolves.toBe(false);

		expect(warn).toHaveBeenCalledWith('Operator alert example-failure could not be queued: TypeError');
	});
});

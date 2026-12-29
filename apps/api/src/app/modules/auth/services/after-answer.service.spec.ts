import {Logger} from '@nestjs/common';

import {AfterAnswerService} from './after-answer.service';

describe('AfterAnswerService', () => {
	afterEach(() => jest.restoreAllMocks());

	it('returns before the work starts, and a shutdown waits for all of it, failed work included', async () => {
		jest.spyOn(Logger.prototype, 'error').mockImplementation();
		const service = new AfterAnswerService();
		const steps: string[] = [];
		service.run('first', async () => {
			await new Promise((resolve) => setTimeout(resolve, 20));
			steps.push('first');
			service.run('started by the first', async () => void steps.push('second'));
		});
		service.run('failing', () => Promise.reject(new Error('Synthetic failure')));
		steps.push('answered');

		await service.onModuleDestroy();

		expect(steps).toEqual(['answered', 'first', 'second']);
	});
});

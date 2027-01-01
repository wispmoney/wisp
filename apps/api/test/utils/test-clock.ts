import {Clock} from '@core/time/clock';

import {getApp} from '../setup/e2e.setup';

export type TestClock = {pass: (minutes: number) => void; restore: () => void};

export function stopClockAt(start: string): TestClock {
	let now = new Date(start);
	const spy = jest.spyOn(getApp().get(Clock), 'now').mockImplementation(() => now);
	return {
		pass: (minutes) => {
			now = new Date(now.getTime() + minutes * 60_000);
		},
		restore: () => spy.mockRestore(),
	};
}

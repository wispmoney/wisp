import type {DemoLocks} from '@core/demo/demo-locks';

export function everyAccountIsReal(): DemoLocks {
	return {ensureRealAccount: () => Promise.resolve()} as unknown as DemoLocks;
}

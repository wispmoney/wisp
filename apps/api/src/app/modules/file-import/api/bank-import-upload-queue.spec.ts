import {
	BankImportUploadQueue,
	MAX_CONCURRENT_UPLOADS,
	UPLOAD_WAIT_MS,
	UploadWaitEnded,
} from './bank-import-upload-queue';

let accounts = 0;
const anotherAccount = () => `account-${++accounts}`;

function track(
	queue: BankImportUploadQueue,
	{signal = new AbortController().signal, accountId = anotherAccount()} = {},
) {
	const state: {settled: boolean; error?: unknown; release?: () => void} = {settled: false};
	const promise = queue.acquire(accountId, signal).then(
		(release) => Object.assign(state, {settled: true, release}),
		(error: unknown) => Object.assign(state, {settled: true, error}),
	);
	return Object.assign(state, {promise});
}

async function flush() {
	for (let turn = 0; turn < 5; turn++) await Promise.resolve();
}

describe('BankImportUploadQueue', () => {
	afterEach(() => jest.useRealTimers());

	it('holds two uploads at once and hands each freed slot to the longest waiter', async () => {
		expect(MAX_CONCURRENT_UPLOADS).toBe(2);
		const queue = new BankImportUploadQueue();
		const first = track(queue);
		const second = track(queue);
		const third = track(queue);
		const fourth = track(queue);
		await flush();
		expect([first.settled, second.settled, third.settled, fourth.settled]).toEqual([true, true, false, false]);

		second.release!();
		await flush();
		expect([third.settled, fourth.settled]).toEqual([true, false]);

		second.release!();
		await flush();
		expect(fourth.settled).toBe(false);

		first.release!();
		await flush();
		expect(fourth.settled).toBe(true);
		third.release!();
		fourth.release!();

		const again = [track(queue), track(queue), track(queue)];
		await flush();
		expect(again.map(({settled}) => settled)).toEqual([true, true, false]);
		again[0].release!();
		await flush();
		expect(again[2].settled).toBe(true);
	});

	it('holds one upload of an account at once, passing its next one over for another account', async () => {
		const queue = new BankImportUploadQueue();
		const [mine, other] = [anotherAccount(), anotherAccount()];
		const first = track(queue, {accountId: mine});
		const second = track(queue, {accountId: mine});
		await flush();
		expect([first.settled, second.settled, queue.uploads]).toEqual([true, false, {reading: 1, waiting: 1}]);

		const neighbour = track(queue, {accountId: other});
		await flush();
		expect([second.settled, neighbour.settled]).toEqual([false, true]);
		neighbour.release!();
		await flush();
		expect(second.settled).toBe(false);

		first.release!();
		await flush();
		expect(second.settled).toBe(true);
		second.release!();
		expect(queue.uploads).toEqual({reading: 0, waiting: 0});
	});

	it('lets a waiter whose client leaves go without taking or freeing a slot', async () => {
		const queue = new BankImportUploadQueue();
		const holders = [track(queue), track(queue)];
		const leaving = new AbortController();
		const gone = track(queue, {signal: leaving.signal});
		const next = track(queue);
		await flush();

		leaving.abort();
		await flush();
		expect(gone.error).toEqual(new UploadWaitEnded('aborted'));
		expect(next.settled).toBe(false);

		holders[0].release!();
		await flush();
		expect(next.release).toBeDefined();
		const late = new AbortController();
		holders[1].release!();
		const after = track(queue, {signal: late.signal});
		await flush();
		late.abort();
		expect(after.release).toBeDefined();
	});

	it('refuses a waiter that waited too long, and the queue moves on without it', async () => {
		jest.useFakeTimers();
		const queue = new BankImportUploadQueue();
		const holders = [track(queue), track(queue)];
		const timedOut = track(queue);
		await flush();

		jest.advanceTimersByTime(UPLOAD_WAIT_MS - 1);
		await flush();
		expect(timedOut.settled).toBe(false);
		const later = track(queue);
		jest.advanceTimersByTime(1);
		await flush();
		expect(timedOut.error).toEqual(new UploadWaitEnded('timeout'));

		holders[0].release!();
		await flush();
		expect(later.release).toBeDefined();
	});

	it('refuses a client that already left without queueing it', async () => {
		const queue = new BankImportUploadQueue();
		const left = new AbortController();
		left.abort();
		await expect(queue.acquire(anotherAccount(), left.signal)).rejects.toEqual(new UploadWaitEnded('aborted'));
		const both = [track(queue), track(queue)];
		await flush();
		expect(both.every(({release}) => release)).toBe(true);
	});
});

import {Injectable} from '@nestjs/common';

import {Account} from '@modules/account/account.entity';

export const MAX_CONCURRENT_UPLOADS = 2;
export const UPLOAD_WAIT_MS = 30_000;

export type ReleaseUploadSlot = () => void;

type Waiter = {accountId: Account['id']; grant: () => void};

export class UploadWaitEnded extends Error {
	constructor(readonly reason: 'timeout' | 'aborted') {
		super(`The upload's wait for a slot ended: ${reason}.`);
	}
}

@Injectable()
export class BankImportUploadQueue {
	private readonly reading = new Set<Account['id']>();
	private readonly waiting: Waiter[] = [];

	get uploads(): {reading: number; waiting: number} {
		return {reading: this.reading.size, waiting: this.waiting.length};
	}

	acquire(accountId: Account['id'], signal: AbortSignal): Promise<ReleaseUploadSlot> {
		if (signal.aborted) return Promise.reject(new UploadWaitEnded('aborted'));
		if (this.hasSlotFor(accountId)) return Promise.resolve(this.take(accountId));
		return new Promise((resolve, reject) => {
			const waiter: Waiter = {
				accountId,
				grant: () => {
					stopWaiting();
					resolve(this.take(accountId));
				},
			};
			const leave = (reason: UploadWaitEnded['reason']) => {
				const index = this.waiting.indexOf(waiter);
				if (index === -1) return;
				this.waiting.splice(index, 1);
				stopWaiting();
				reject(new UploadWaitEnded(reason));
			};
			const onAbort = () => leave('aborted');
			const timer = setTimeout(() => leave('timeout'), UPLOAD_WAIT_MS);
			const stopWaiting = () => {
				clearTimeout(timer);
				signal.removeEventListener('abort', onAbort);
			};
			signal.addEventListener('abort', onAbort, {once: true});
			this.waiting.push(waiter);
		});
	}

	private hasSlotFor(accountId: Account['id']): boolean {
		return this.reading.size < MAX_CONCURRENT_UPLOADS && !this.reading.has(accountId);
	}

	private take(accountId: Account['id']): ReleaseUploadSlot {
		this.reading.add(accountId);
		let released = false;
		return () => {
			if (released) return;
			released = true;
			this.reading.delete(accountId);
			const next = this.waiting.findIndex((waiter) => this.hasSlotFor(waiter.accountId));
			if (next !== -1) this.waiting.splice(next, 1)[0].grant();
		};
	}
}

import {Injectable} from '@nestjs/common';

export const MAX_CONCURRENT_UPLOADS = 2;
export const UPLOAD_WAIT_MS = 30_000;

export type ReleaseUploadSlot = () => void;

export class UploadWaitEnded extends Error {
	constructor(readonly reason: 'timeout' | 'aborted') {
		super(
			reason === 'timeout'
				? 'Wisp is busy right now. Try again in a moment.'
				: 'The upload was closed while it waited.',
		);
	}
}

type Waiter = {grant: () => void};

@Injectable()
export class BankImportUploadQueue {
	private active = 0;
	private readonly waiting: Waiter[] = [];

	acquire(signal: AbortSignal): Promise<ReleaseUploadSlot> {
		if (signal.aborted) return Promise.reject(new UploadWaitEnded('aborted'));
		if (this.active < MAX_CONCURRENT_UPLOADS) {
			this.active++;
			return Promise.resolve(this.release());
		}
		return new Promise((resolve, reject) => {
			const waiter: Waiter = {
				grant: () => {
					stopWaiting();
					resolve(this.release());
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

	private release(): ReleaseUploadSlot {
		let released = false;
		return () => {
			if (released) return;
			released = true;
			const next = this.waiting.shift();
			if (next) next.grant();
			else this.active--;
		};
	}
}

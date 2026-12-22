import {Injectable} from '@nestjs/common';

export const MAX_CONCURRENT_UPLOADS = 2;
export const UPLOAD_WAIT_MS = 30_000;

export type ReleaseUploadSlot = () => void;

export class UploadWaitEnded extends Error {
	constructor(readonly reason: 'timeout' | 'aborted') {
		super(`The upload's wait for a slot ended: ${reason}.`);
	}
}

@Injectable()
export class BankImportUploadQueue {
	private active = 0;
	private readonly waiting: (() => void)[] = [];

	get uploads(): {reading: number; waiting: number} {
		return {reading: this.active, waiting: this.waiting.length};
	}

	acquire(signal: AbortSignal): Promise<ReleaseUploadSlot> {
		if (signal.aborted) return Promise.reject(new UploadWaitEnded('aborted'));
		if (this.active < MAX_CONCURRENT_UPLOADS) {
			this.active++;
			return Promise.resolve(this.release());
		}
		return new Promise((resolve, reject) => {
			const grant = () => {
				stopWaiting();
				resolve(this.release());
			};
			const leave = (reason: UploadWaitEnded['reason']) => {
				const index = this.waiting.indexOf(grant);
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
			this.waiting.push(grant);
		});
	}

	private release(): ReleaseUploadSlot {
		let released = false;
		return () => {
			if (released) return;
			released = true;
			const next = this.waiting.shift();
			if (next) next();
			else this.active--;
		};
	}
}

export class UnansweredReadError extends Error {
	constructor(path: string, status: number) {
		super(`${path} answered ${status}.`);
		this.name = 'UnansweredReadError';
	}
}

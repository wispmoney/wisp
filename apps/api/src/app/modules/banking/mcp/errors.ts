/** Only static messages may cross the tool boundary. */
export class ToolReadError extends Error {
	constructor(status: number) {
		const messages: Record<number, string> = {
			401: 'Token rejected or expired.',
			403: 'Permission denied. Check token scope and account access.',
			404: 'Resource not found or not accessible to this token.',
			429: 'Too many requests. Try again later.',
		};
		const message =
			messages[status] ??
			(status >= 500 ? 'Wisp API unavailable. Try again later.' : 'Request refused. Check tool input.');
		super(`Wisp API HTTP ${status}: ${message}`);
	}
}

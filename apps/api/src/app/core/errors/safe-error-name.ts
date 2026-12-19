export function safeErrorName(error: unknown): string {
	return error instanceof Error && error.name.length > 0 ? error.name : 'UnknownError';
}

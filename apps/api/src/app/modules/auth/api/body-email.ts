export function bodyEmail(request: {body?: {email?: unknown}}): string {
	const email = request.body?.email;
	return typeof email === 'string' ? email.trim().toLowerCase() : String(email);
}

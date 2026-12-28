type EmailField = 'email' | 'newEmail';

export const bodyEmail =
	(field: EmailField = 'email') =>
	({body}: {body?: Partial<Record<EmailField, unknown>>}): string => {
		const email = body?.[field];
		return typeof email === 'string' ? email.trim().toLowerCase() : String(email);
	};

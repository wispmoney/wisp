import domains from './disposable-email-domains.json';

const DISPOSABLE_DOMAINS = new Set<string>(domains);

/** Whether the address's domain, or a domain it sits under, is on the disposable list. */
export function isDisposableEmail(email: string): boolean {
	const labels = email
		.slice(email.lastIndexOf('@') + 1)
		.toLowerCase()
		.split('.');
	for (let index = 0; index < labels.length - 1; index++) {
		if (DISPOSABLE_DOMAINS.has(labels.slice(index).join('.'))) return true;
	}
	return false;
}

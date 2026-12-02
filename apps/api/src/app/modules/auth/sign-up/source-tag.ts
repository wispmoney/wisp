import {Account} from '@modules/account/account.entity';

const REF_PATTERN = /^[a-z0-9._-]{1,64}$/;
const HOST_PATTERN = /^(?=.{1,255}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/** The source tag sign-up stores: a ref in lower case and the referring site's host only. Anything else is dropped. */
export function sourceTag(ref: unknown, referrer: unknown): Pick<Account, 'signUpRef' | 'signUpReferrer'> {
	const signUpRef = typeof ref === 'string' ? ref.trim().toLowerCase() : '';
	return {
		signUpRef: REF_PATTERN.test(signUpRef) ? signUpRef : null,
		signUpReferrer: typeof referrer === 'string' ? referrerHost(referrer.trim()) : null,
	};
}

function referrerHost(value: string): string | null {
	if (value.length === 0 || /\s/.test(value)) return null;
	let host: string;
	try {
		host = new URL(value.includes('://') ? value : `https://${value}`).hostname.toLowerCase();
	} catch {
		return null;
	}
	return HOST_PATTERN.test(host) ? host : null;
}

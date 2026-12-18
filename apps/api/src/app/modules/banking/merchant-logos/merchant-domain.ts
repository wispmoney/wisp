import {parse} from 'tldts';

import {isHostname} from '../banking.utils';

const MAX_DOMAIN_LENGTH = 64;
const MAX_SUBDOMAIN_LENGTH = 8;

export function toMerchantDomain(domain: string | null): string | null {
	if (!domain || domain.length > MAX_DOMAIN_LENGTH || !isHostname(domain)) return null;
	const {domain: registrable, subdomain} = parse(domain, {allowPrivateDomains: true});
	if (!registrable) return null;
	if (!subdomain) return domain;
	return !subdomain.includes('.') && subdomain !== 'www' && subdomain.length <= MAX_SUBDOMAIN_LENGTH ? domain : null;
}

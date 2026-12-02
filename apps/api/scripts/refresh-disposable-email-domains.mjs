// Replaces the vendored disposable-domain list with the current upstream one (CC0 1.0):
// https://github.com/disposable-email-domains/disposable-email-domains
import {writeFileSync} from 'node:fs';

const SOURCE =
	'https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf';
const TARGET = new URL('../src/app/modules/auth/sign-up/disposable-email-domains.json', import.meta.url);

const response = await fetch(SOURCE);
if (!response.ok) throw new Error(`The list could not be fetched: ${response.status}`);
const domains = [
	...new Set(
		(await response.text())
			.split('\n')
			.map((line) => line.trim().toLowerCase())
			.filter((line) => line.length > 0 && !line.startsWith('#')),
	),
].sort();
if (domains.length < 1000) throw new Error(`The list has only ${domains.length} domains; keeping the current one.`);

writeFileSync(TARGET, `${JSON.stringify(domains, null, '\t')}\n`);
console.log(`Wrote ${domains.length} domains.`);

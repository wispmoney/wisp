import {jest} from '@jest/globals';
import sharp from 'sharp';

import {BankTransactionCategorizationUnavailableError} from '@modules/banking/categorization/bank-transaction-categorization.provider';
import type {
	MerchantIdentification,
	MerchantIdentificationInput,
	MerchantSiteCheckInput,
	MerchantSiteVerdict,
} from '@modules/banking/categorization/bank-transaction-categorization.types';
import {ClaudeBankTransactionCategorizationProvider} from '@modules/banking/categorization/providers/claude-bank-transaction-categorization.provider';
import {LogoDevClient, type LogoDevResult} from '@modules/banking/merchant-logos/logo-dev.client';
import {
	MerchantSiteError,
	MerchantSiteFetcher,
	type MerchantSiteResponse,
} from '@modules/banking/merchant-logos/merchant-site-fetcher';

import {gradientPicture} from '../fixtures/gradient-picture.fixture';
import {getApp} from '../setup/e2e.setup';

export const FAVICON_SERVICE = 'https://icons.duckduckgo.com/ip3/';
export const LOGO_DEV_ASSET = 'https://img.logo.dev/assets/';
export const DAY_MS = 24 * 60 * 60 * 1000;

const IDENTITIES: Record<string, Omit<MerchantIdentification, 'correlationId'>> = {
	'Example Shop': {
		kind: 'BUSINESS',
		brand: 'Example Shop',
		company: 'Example Shop',
		domain: 'shop.example.test',
		domainConfident: true,
	},
	'Example Shop Station': {
		kind: 'BUSINESS',
		brand: 'Example Shop',
		company: 'Example Shop',
		domain: null,
		domainConfident: false,
	},
	'Example Pay': {
		kind: 'PAYMENT_SERVICE',
		brand: 'Example Pay',
		company: 'Example Pay',
		domain: 'pay.example.test',
		domainConfident: true,
	},
	'Other Example Shop': {
		kind: 'BUSINESS',
		brand: 'Other Example Shop',
		company: 'Other Example Shop',
		domain: 'other.example.test',
		domainConfident: true,
	},
	'Jane Example': {kind: 'PERSON', brand: null, company: null, domain: null, domainConfident: false},
	Exampleshop: {
		kind: 'BUSINESS',
		brand: 'Exampleshop',
		company: 'Exampleshop',
		domain: 'exampleshop.test',
		domainConfident: false,
	},
	'Example Tearoom': {
		kind: 'BUSINESS',
		brand: 'Example Tearoom',
		company: 'Example Tearoom',
		domain: 'exampletearoom.test',
		domainConfident: false,
	},
	'Deep Example': {
		kind: 'BUSINESS',
		brand: 'Deep Example',
		company: 'Deep Example',
		domain: 'example-shop-example-pay.deep.example.test',
		domainConfident: true,
	},
	'Walled Example': {
		kind: 'BUSINESS',
		brand: 'Walled Example',
		company: 'Walled Example',
		domain: 'walled.example.test',
		domainConfident: true,
	},
	'Example Tunes': {
		kind: 'BUSINESS',
		brand: 'Example Tunes',
		company: 'Example Media',
		domain: null,
		domainConfident: false,
	},
	'Example Tunes Pay': {
		kind: 'PAYMENT_SERVICE',
		brand: 'Example Tunes',
		company: 'Example Tunes',
		domain: null,
		domainConfident: false,
	},
	'Example Tunes Online': {
		kind: 'BUSINESS',
		brand: 'Example Tunes',
		company: 'Example Tunes',
		domain: null,
		domainConfident: false,
	},
	'Example Renewal': {
		kind: 'BUSINESS',
		brand: 'Example Renewal',
		company: 'Example Renewal',
		domain: 'renewal.example.test',
		domainConfident: true,
	},
	'Example Moved': {
		kind: 'BUSINESS',
		brand: 'Example Moved',
		company: 'Example Moved',
		domain: 'moved.example.test',
		domainConfident: true,
	},
	'Example Mill': {
		kind: 'BUSINESS',
		brand: 'Example Mill',
		company: 'Example Mill',
		domain: 'mill.example.test',
		domainConfident: false,
	},
	'Example Touch': {
		kind: 'BUSINESS',
		brand: 'Example Touch',
		company: 'Example Touch',
		domain: 'touch.example.test',
		domainConfident: true,
	},
	'Example Plain': {
		kind: 'BUSINESS',
		brand: 'Example Plain',
		company: 'Example Plain',
		domain: 'plain.example.test',
		domainConfident: true,
	},
};

const LOGO_DEV: Record<string, LogoDevResult> = {
	'shop.example.test': {status: 'found', url: `${LOGO_DEV_ASSET}shop?format=png&size=256`, size: 512},
	'renewal.example.test': {status: 'found', url: `${LOGO_DEV_ASSET}renewal?format=png&size=256`, size: 512},
	'moved.example.test': {status: 'found', url: `${LOGO_DEV_ASSET}shop?format=png&size=256`, size: 512},
	'mill.example.test': {status: 'found', url: `${LOGO_DEV_ASSET}shop?format=png&size=256`, size: 512},
	'walled.example.test': {status: 'found', url: `${LOGO_DEV_ASSET}walled?format=png&size=256`, size: 48},
	'exampleshop.test': {status: 'later', retryAfterMs: DAY_MS},
};

export function plainArtwork(size: number, background: string): Promise<Buffer> {
	return sharp({create: {width: size, height: size, channels: 4, background}})
		.png()
		.toBuffer();
}

export async function markedArtwork(background: string): Promise<Buffer> {
	const mark = await sharp({create: {width: 96, height: 128, channels: 4, background: 'white'}})
		.png()
		.toBuffer();
	return sharp({create: {width: 256, height: 256, channels: 4, background}})
		.composite([{input: mark, left: 80, top: 64}])
		.png()
		.toBuffer();
}

export async function mockMerchantSources() {
	const icon = await plainArtwork(180, '#cc3322');
	const smallIcon = await plainArtwork(32, '#2233cc');
	const largeIcon = await markedArtwork('#22aa33');
	const advert = await gradientPicture(1200, 600);
	const outages = {
		identification: false,
		siteChecks: null as Error | null,
		hosts: new Set<string>(),
		homepages: new Set<string>(),
		redirects: new Map<string, string>(),
		logoDevAnswers: new Map<string, LogoDevResult>(),
	};
	const sites: Record<string, MerchantSiteResponse> = {
		// logo.dev: enlarges a download to the requested size whatever the original's.
		[`${LOGO_DEV_ASSET}shop?format=png&size=256`]: {url: `${LOGO_DEV_ASSET}shop`, bytes: largeIcon},
		[`${LOGO_DEV_ASSET}walled?format=png&size=256`]: {url: `${LOGO_DEV_ASSET}walled`, bytes: largeIcon},
		[`${LOGO_DEV_ASSET}renewal?format=png&size=256`]: {url: `${LOGO_DEV_ASSET}renewal`, bytes: largeIcon},
		[`${LOGO_DEV_ASSET}renewal-new?format=png&size=256`]: {url: `${LOGO_DEV_ASSET}renewal-new`, bytes: icon},
		[`${LOGO_DEV_ASSET}advert?format=png&size=256`]: {url: `${LOGO_DEV_ASSET}advert`, bytes: advert},
		'https://shop.example.test/': {
			url: 'https://www.shop.example.test/',
			bytes: Buffer.from(
				'<title>Example Shop | Groceries</title><link rel="apple-touch-icon" href="/touch.png">',
			),
		},
		'https://www.shop.example.test/touch.png': {
			url: 'https://www.shop.example.test/touch.png',
			bytes: icon,
		},
		'https://renewal.example.test/': {
			url: 'https://renewal.example.test/',
			bytes: Buffer.from('<title>Example Renewal | Groceries</title>'),
		},
		'https://moved.example.test/': {
			url: 'https://moved.example.test/',
			bytes: Buffer.from(
				'<!DOCTYPE html><html><head><script>window.onload=function(){window.location.href="/start"}</script></head></html>',
			),
		},
		'https://moved.example.test/start': {
			url: 'https://moved.example.test/start',
			bytes: Buffer.from('<title>Example Moved</title><p>Groceries</p>'),
		},
		'https://pay.example.test/': {
			url: 'https://pay.example.test/',
			bytes: Buffer.from('<title>Example Pay</title>'),
		},
		'https://pay.example.test/favicon.ico': {url: 'https://pay.example.test/favicon.ico', bytes: icon},
		[`${FAVICON_SERVICE}exampleshop.test.ico`]: {url: `${FAVICON_SERVICE}exampleshop.test.ico`, bytes: icon},
		[`${FAVICON_SERVICE}walled.example.test.ico`]: {
			url: `${FAVICON_SERVICE}walled.example.test.ico`,
			bytes: smallIcon,
		},
		'https://walled.example.test/apple-touch-icon.png': {
			url: 'https://walled.example.test/apple-touch-icon.png',
			bytes: icon,
		},
		'https://other.example.test/': {
			url: 'https://other.example.test/',
			bytes: Buffer.from(
				'<html lang="de"><title>Unrelated Business</title><meta name="description" content="Rolled steel for industry">',
			),
		},
		'https://exampletearoom.test/': {
			url: 'https://franchise.example.test/',
			bytes: Buffer.from('<title>Become a franchisee</title><p>Open your own Example Tearoom</p>'),
		},
		'https://exampletearoom.test/favicon.ico': {
			url: 'https://exampletearoom.test/favicon.ico',
			bytes: icon,
		},
		'https://other.example.test/favicon.ico': {
			url: 'https://other.example.test/favicon.ico',
			bytes: icon,
		},
		'https://touch.example.test/': {
			url: 'https://touch.example.test/',
			bytes: Buffer.from(
				'<link rel="manifest" href="https://touch.example.test:8443/app.json"><link rel="apple-touch-icon" href="/touch.png">',
			),
		},
		'https://touch.example.test/touch.png': {url: 'https://touch.example.test/touch.png', bytes: icon},
		'https://plain.example.test/': {
			url: 'https://plain.example.test/',
			bytes: Buffer.from('<link rel="manifest" href="https://plain.example.test:8443/app.json">'),
		},
	};

	const setPage = (url: string, html: string) => (sites[url] = {url, bytes: Buffer.from(html)});

	const identify = jest
		.spyOn(getApp().get(ClaudeBankTransactionCategorizationProvider), 'identifyMerchants')
		.mockImplementation(async (inputs: readonly MerchantIdentificationInput[]) => {
			if (outages.identification) throw new BankTransactionCategorizationUnavailableError();
			return inputs.map(({correlationId, name}) => ({
				correlationId,
				...(IDENTITIES[name.replace(/\s+\d+$/, '')] ?? {
					kind: 'UNCLEAR',
					brand: null,
					company: null,
					domain: null,
					domainConfident: false,
				}),
			}));
		});
	const verdicts = new Map<string, MerchantSiteVerdict>();
	const checkSites = jest
		.spyOn(getApp().get(ClaudeBankTransactionCategorizationProvider), 'checkMerchantSites')
		.mockImplementation(async (inputs: readonly MerchantSiteCheckInput[]) => {
			if (outages.siteChecks) throw outages.siteChecks;
			return inputs.map(({correlationId, brand}) => ({correlationId, verdict: verdicts.get(brand) ?? 'UNCLEAR'}));
		});
	const findLogo = jest
		.spyOn(getApp().get(LogoDevClient), 'findLogo')
		.mockImplementation(
			async (domain: string) => outages.logoDevAnswers.get(domain) ?? LOGO_DEV[domain] ?? {status: 'none'},
		);
	const fetch = jest.spyOn(getApp().get(MerchantSiteFetcher), 'fetch').mockImplementation(async (url: string) => {
		const site = sites[url];
		const {hostname, pathname} = new URL(url);
		const refusedAt = outages.redirects.get(url);
		if (refusedAt) throw new MerchantSiteError('fetch_failed', refusedAt);
		if (!site || outages.hosts.has(hostname) || (pathname === '/' && outages.homepages.has(hostname)))
			throw new Error('not found');
		return site;
	});

	function reset(): void {
		outages.identification = false;
		outages.siteChecks = null;
		verdicts.clear();
		outages.hosts.clear();
		outages.homepages.clear();
		outages.redirects.clear();
		outages.logoDevAnswers.clear();
		for (const spy of [identify, checkSites, findLogo, fetch]) spy.mockClear();
	}

	return {identify, checkSites, findLogo, fetch, outages, verdicts, setPage, reset};
}

export type MerchantSources = Awaited<ReturnType<typeof mockMerchantSources>>;

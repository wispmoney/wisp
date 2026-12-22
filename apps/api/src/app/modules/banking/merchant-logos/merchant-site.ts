import {DefaultTreeAdapterMap, parse} from 'parse5';
import sharp from 'sharp';

import {SVG_RENDER_SIZE, isSvg, rasterizeSvg} from './merchant-svg';

export const MERCHANT_LOGO_SIZE = 128;
export const MIN_ICON_SIZE = 32;
const MAX_INPUT_PIXELS = 4096 * 4096;
const MAX_SITE_NAME_LENGTH = 200;
const MAX_ICON_CANDIDATES = 10;
const ADVERT_MIN_ASPECT = 1.5;
const ADVERT_MIN_COLOURS = 256;
const WHITE = 250;
const BLURRED_EDGE = 2;
// iOS: an apple-touch-icon is made for home screens, a favicon for tabs.
const APPLE_TOUCH_ICON_SIZE = 180;
const FAVICON_SIZE = 32;

export type SiteIcon = {url: string; size: number};
export type Homepage = {
	names: string[];
	icons: SiteIcon[];
	manifest: string | null;
	parked: boolean;
	scriptRedirect: string | null;
	textNamesDomain: boolean;
};
export type MerchantLogoImage = {png: Buffer; size: number; monochrome: boolean};

type Element = DefaultTreeAdapterMap['element'];

const SCRIPT_REDIRECT =
	/\blocation(?:\.href)?\s*=\s*(["'`])([^"'`]+)\1|\blocation\.(?:assign|replace)\(\s*(["'`])([^"'`]+)\3/;
const UNREAD_ELEMENTS = new Set(['head', 'title', 'script', 'style', 'noscript', 'template']);

export function parseHomepage(html: string, pageUrl: string, domain: string): Homepage {
	const names: string[] = [];
	const icons: SiteIcon[] = [];
	let manifest: string | null = null;
	let base = pageUrl;
	const elements: {element: Element; attributes: Map<string, string>}[] = [];
	const document = parse(html);
	const nodes: DefaultTreeAdapterMap['node'][] = [document];
	while (nodes.length) {
		const node = nodes.pop()!;
		if ('childNodes' in node) nodes.push(...[...node.childNodes].reverse());
		if ('tagName' in node)
			elements.push({
				element: node,
				attributes: new Map(node.attrs.map(({name, value}) => [name.toLowerCase(), value.trim()])),
			});
	}
	for (const {element, attributes} of elements) {
		if (element.tagName === 'base' && attributes.get('href'))
			base = resolveUrl(attributes.get('href')!, pageUrl) ?? base;
		if (element.tagName === 'title') names.push(textOf(element));
		if (element.tagName === 'meta') {
			const key = (attributes.get('property') ?? attributes.get('name') ?? '').toLowerCase();
			if (['og:site_name', 'application-name', 'apple-mobile-web-app-title'].includes(key))
				names.push(attributes.get('content') ?? '');
		}
	}
	for (const {element, attributes} of elements) {
		if (element.tagName !== 'link') continue;
		const rel = (attributes.get('rel') ?? '').toLowerCase().split(/\s+/);
		const href = attributes.get('href');
		const url = href ? resolveUrl(href, base) : null;
		if (!url) continue;
		if (rel.includes('manifest')) {
			manifest ??= url;
			continue;
		}
		const apple = rel.some((token) => token.startsWith('apple-touch-icon'));
		if (!apple && !rel.includes('icon')) continue;
		icons.push({
			url,
			size: iconSize(
				attributes.get('type'),
				url,
				attributes.get('sizes'),
				apple ? APPLE_TOUCH_ICON_SIZE : FAVICON_SIZE,
			),
		});
	}
	const cleanNames = [...new Set(names.map((name) => name.replace(/\s+/g, ' ').trim()).filter(Boolean))].map((name) =>
		name.slice(0, MAX_SITE_NAME_LENGTH),
	);
	const words = pageText(document);
	const text = cleanNames.join(' ') + ' ' + html.slice(0, 64 * 1024).replace(/<[^>]*>/g, ' ');
	return {
		names: cleanNames.slice(0, 5),
		icons: [...new Map(icons.map((icon) => [icon.url, icon])).values()],
		manifest,
		parked: /\b(?:this domain (?:name )?(?:is|may be) for sale|buy this domain|domain (?:is )?parked|parked (?:free|domain))\b/i.test(
			text,
		),
		scriptRedirect: cleanNames.length || words ? null : findScriptRedirect(elements, base),
		textNamesDomain: spellsAny(tokens(words), [firstLabel(domain)]),
	};
}

function pageText(document: DefaultTreeAdapterMap['document']): string {
	const words: string[] = [];
	const nodes: DefaultTreeAdapterMap['node'][] = [document];
	while (nodes.length) {
		const node = nodes.pop()!;
		if ('tagName' in node && UNREAD_ELEMENTS.has(node.tagName)) continue;
		if ('childNodes' in node) nodes.push(...[...node.childNodes].reverse());
		if (node.nodeName === '#text' && 'value' in node)
			for (const word of node.value.split(/\s+/)) if (!isWebAddress(word)) words.push(word);
	}
	return words.join(' ');
}

function findScriptRedirect(elements: readonly {element: Element}[], base: string): string | null {
	for (const {element} of elements) {
		if (element.tagName !== 'script') continue;
		const match = SCRIPT_REDIRECT.exec(textOf(element));
		if (match) return resolveUrl(match[2] ?? match[4], base)?.replace(/^http:/i, 'https:') ?? null;
	}
	return null;
}

export function isDomainSaleAddress(address: string, domain: string): boolean {
	const {hostname, pathname, searchParams} = new URL(address);
	if (hostname === domain || hostname.endsWith(`.${domain}`)) return false;
	return (
		/for-?sale/i.test(hostname + pathname) &&
		[...pathname.split('/'), ...searchParams.values()].some(
			(value) => value.toLowerCase().replace(/^www\./, '') === domain,
		)
	);
}

function isWebAddress(word: string): boolean {
	return /[\p{L}\p{N}]\.\p{L}{2}|@/u.test(word);
}

function firstLabel(domain: string): string {
	return domain.split('.')[0].replace(/-/g, '');
}

// Web App Manifest: monochrome icons are meant to be tinted.
export function parseManifestIcons(json: string, manifestUrl: string, domain: string): SiteIcon[] {
	let manifest: unknown;
	try {
		manifest = JSON.parse(json);
	} catch {
		return [];
	}
	const {icons, name, short_name: shortName} = (manifest ?? {}) as Record<string, unknown>;
	if (
		!Array.isArray(icons) ||
		![name, shortName].some((value) => typeof value === 'string' && namesDomain(value, domain))
	)
		return [];
	return icons.flatMap((icon: unknown) => {
		if (!icon || typeof icon !== 'object') return [];
		const {src, sizes, type, purpose} = icon as Record<string, unknown>;
		if (typeof src !== 'string') return [];
		if (typeof purpose === 'string' && purpose.split(/\s+/).every((value) => value === 'monochrome')) return [];
		const url = resolveUrl(src, manifestUrl);
		if (!url) return [];
		return [
			{
				url,
				size: iconSize(
					typeof type === 'string' ? type : undefined,
					url,
					typeof sizes === 'string' ? sizes : undefined,
					FAVICON_SIZE,
				),
			},
		];
	});
}

export function iconCandidates(
	homepage: Homepage | null,
	origin: string,
	manifestIcons: readonly SiteIcon[] = [],
): string[] {
	const bySize = (icons: readonly SiteIcon[]) => [...icons].sort((a, b) => b.size - a.size).map(({url}) => url);
	return [
		...new Set(
			[
				...bySize(homepage?.icons ?? []),
				...bySize(manifestIcons),
				...['/favicon.svg', '/apple-touch-icon.png', '/apple-touch-icon-precomposed.png', '/favicon.ico'].map(
					(path) => new URL(path, origin).href,
				),
			].map((url) => url.replace(/^http:\/\//i, 'https://')),
		),
	].slice(0, MAX_ICON_CANDIDATES);
}

function namesDomain(name: string, domain: string): boolean {
	const labels = domain
		.split('.')
		.slice(0, -1)
		.map((label) => label.replace(/-/g, ''));
	return spellsAny(tokens(name), labels);
}

function spellsAny(words: readonly string[], spellings: readonly string[]): boolean {
	for (let start = 0; start < words.length; start++) {
		let joined = '';
		for (let index = start; index < words.length; index++) {
			joined += words[index];
			if (spellings.includes(joined)) return true;
			if (!spellings.some((spelling) => spelling.startsWith(joined))) break;
		}
	}
	return false;
}

// WordPress: serves its stand-in "W" icon from /wp-includes/images/ when a site has none of its own.
export function isPlatformDefaultIcon(url: string): boolean {
	return /\/wp-includes\/images\//i.test(new URL(url).pathname);
}

function namesFirstLabel(name: string, domain: string): boolean {
	const label = firstLabel(domain);
	if (label.length < 2) return false;
	const words = tokens(name);
	return (
		spellsAny(words, [label]) ||
		spellsAny(
			words.map((word) => word[0]),
			[label],
		)
	);
}

function brandSpellings(brand: string): string[] {
	const compact = tokens(brand).join('');
	if (!compact) return [];
	return compact.length >= 6 ? [compact, compact.endsWith('s') ? compact.slice(0, -1) : `${compact}s`] : [compact];
}

export function siteMatchesBrand(brand: string, domain: string, siteNames: readonly string[]): boolean {
	const spellings = brandSpellings(brand);
	if (!spellings.length) return false;
	if (siteNames.length) return siteNames.some((name) => spellsAny(tokens(name), spellings));
	const labels = domain.split('.').slice(0, -1);
	const brandTokens = tokens(brand);
	return (
		labels.some((label) => label.replace(/-/g, '') === brandTokens.join('')) ||
		(brandTokens.length > 1 && brandTokens.every((token) => labels.includes(token)))
	);
}

export async function encodeMerchantLogo(bytes: Buffer): Promise<MerchantLogoImage> {
	const svg = isSvg(bytes);
	const ico = svg ? null : largestIcoImage(bytes);
	const image =
		ico && 'rgba' in ico
			? sharp(ico.rgba, {raw: {width: ico.width, height: ico.height, channels: 4}})
			: sharp(svg ? await rasterizeSvg(bytes) : (ico?.encoded ?? bytes), {
					limitInputPixels: MAX_INPUT_PIXELS,
					pages: 1,
					failOn: 'error',
				});
	const {width = 0, height = 0, pages = 1} = await image.metadata();
	const size = svg ? SVG_RENDER_SIZE : Math.min(width, height);
	if (pages > 1 || Math.min(width, height) < MIN_ICON_SIZE) throw new Error('Unusable icon.');
	const side = Math.min(MERCHANT_LOGO_SIZE, Math.max(width, height));
	const png = await image
		.flatten({background: '#ffffff'})
		.resize(side, side, {fit: 'contain', background: '#ffffff'})
		.png({compressionLevel: 9})
		.toBuffer();
	const {channels} = await sharp(png).stats();
	if (channels.every(({mean, stdev}) => mean > 250 && stdev < 1)) throw new Error('Blank icon.');
	if (await isAdvertPicture(png)) throw new Error('Advert picture.');
	return {png, size, monochrome: await isMonochrome(png)};
}

export async function isAdvertPicture(png: Buffer): Promise<boolean> {
	const {data, info} = await sharp(png)
		.trim({background: '#ffffff', threshold: 255 - WHITE})
		.removeAlpha()
		.raw()
		.toBuffer({resolveWithObject: true});
	const {width, height} = info;
	if (height <= 2 * BLURRED_EDGE || width < ADVERT_MIN_ASPECT * height) return false;
	const isWhite = (x: number, y: number) =>
		data.subarray((y * width + x) * 3, (y * width + x) * 3 + 3).every((value) => value >= WHITE);
	const insideEdges = (length: number) => [BLURRED_EDGE, length - 1 - BLURRED_EDGE];
	if (insideEdges(width).some((x) => insideEdges(height).some((y) => isWhite(x, y)))) return false;
	const colours = new Set<number>();
	for (let index = 0; index < data.length; index += 3)
		colours.add(((data[index] >> 4) << 8) | ((data[index + 1] >> 4) << 4) | (data[index + 2] >> 4));
	return colours.size > ADVERT_MIN_COLOURS;
}

async function isMonochrome(png: Buffer): Promise<boolean> {
	const {data} = await sharp(png).removeAlpha().raw().toBuffer({resolveWithObject: true});
	let coloured = 0;
	for (let index = 0; index < data.length; index += 3) {
		const max = Math.max(data[index], data[index + 1], data[index + 2]);
		const min = Math.min(data[index], data[index + 1], data[index + 2]);
		if (max - min >= 51) coloured++;
	}
	return coloured / (data.length / 3) < 0.01;
}

function isConfirmed(
	brand: string,
	domain: string,
	domainConfident: boolean,
	{
		homepageLoaded,
		siteNames,
		textNamesDomain,
	}: {homepageLoaded: boolean; siteNames: string[]; textNamesDomain: boolean},
): boolean {
	if (homepageLoaded && siteNames.length)
		return (
			siteMatchesBrand(brand, domain, siteNames) ||
			(textNamesDomain && brandSpellings(brand).includes(firstLabel(domain))) ||
			(domainConfident && siteNames.some((name) => namesFirstLabel(name, domain)))
		);
	return domainConfident || (homepageLoaded && siteMatchesBrand(brand, domain, []));
}

export type MerchantLogoCandidate = {
	key: string;
	brand: string | null;
	company: string | null;
	domain: string | null;
	domainConfident: boolean;
	logo: {
		id: string;
		status: string;
		version: string | null;
		siteNames: string[];
		textNamesDomain: boolean;
		homepageLoaded: boolean;
		sourceSize: number | null;
		monochrome: boolean;
	} | null;
};

export function chooseMerchantLogos(
	merchants: readonly MerchantLogoCandidate[],
): Map<string, {id: string; version: string}> {
	const usable = ({brand, domain, logo}: MerchantLogoCandidate) =>
		!!brand && !!domain && logo?.status === 'READY' && !!logo.version;
	const confirmed = (merchant: MerchantLogoCandidate) =>
		usable(merchant) && isConfirmed(merchant.brand!, merchant.domain!, merchant.domainConfident, merchant.logo!);
	const brandSite = (brand: string, logoId: string) => `${tokens(brand).join('')} ${logoId}`;
	const confirmedSites = new Set(merchants.filter(confirmed).map(({brand, logo}) => brandSite(brand!, logo!.id)));
	const trusted = (merchant: MerchantLogoCandidate) =>
		confirmed(merchant) ||
		(usable(merchant) &&
			!!merchant.company &&
			tokens(merchant.company).length > 0 &&
			confirmedSites.has(brandSite(merchant.company, merchant.logo!.id)));
	const rankOf = (merchant: MerchantLogoCandidate | undefined) =>
		merchant?.logo ? (merchant.logo.monochrome ? 0 : 1_000_000) + (merchant.logo.sourceSize ?? 0) : -1;
	const best = new Map<string, MerchantLogoCandidate>();
	for (const merchant of merchants) {
		if (!trusted(merchant)) continue;
		const brand = tokens(merchant.brand!).join('');
		if (rankOf(merchant) > rankOf(best.get(brand))) best.set(brand, merchant);
	}
	const chosen = new Map<string, {id: string; version: string}>();
	for (const merchant of merchants) {
		if (!merchant.brand) continue;
		const brandBest = best.get(tokens(merchant.brand).join(''));
		if (!brandBest) continue;
		const {logo} = trusted(merchant) && rankOf(merchant) >= rankOf(brandBest) ? merchant : brandBest;
		chosen.set(merchant.key, {id: logo!.id, version: logo!.version!});
	}
	return chosen;
}

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

type IcoImage = {encoded: Buffer} | {rgba: Buffer; width: number; height: number};

function largestIcoImage(bytes: Buffer): IcoImage | null {
	if (bytes.length < 6 || bytes.readUInt32LE(0) !== 0x00010000) return null;
	const count = bytes.readUInt16LE(4);
	if (count < 1 || count > 32 || 6 + count * 16 > bytes.length) throw new Error('Invalid icon.');
	let best: {image: IcoImage; size: number} | undefined;
	for (let index = 0; index < count; index++) {
		const entry = 6 + index * 16;
		const length = bytes.readUInt32LE(entry + 8);
		const offset = bytes.readUInt32LE(entry + 12);
		const size = bytes[entry] || 256;
		if (!length || offset + length > bytes.length || size <= (best?.size ?? 0)) continue;
		const data = bytes.subarray(offset, offset + length);
		const image = data.subarray(0, 8).equals(PNG_SIGNATURE) ? {encoded: data} : decodeIcoBitmap(data);
		if (image) best = {image, size};
	}
	if (!best) throw new Error('Unsupported icon.');
	return best.image;
}

// ICO: an uncompressed bitmap is a 40-byte header, a colour table for 1-, 4- and 8-bit images, bottom-up rows of
// palette indexes or BGR(A) pixels, then a 1-bit mask that marks transparent pixels. The mask applies unless a
// 32-bit image carries its own alpha.
function decodeIcoBitmap(data: Buffer): {rgba: Buffer; width: number; height: number} | null {
	if (data.length < 40 || data.readUInt32LE(0) !== 40) return null;
	const width = data.readInt32LE(4);
	const height = data.readInt32LE(8) / 2;
	const bits = data.readUInt16LE(14);
	if (!Number.isInteger(height) || width < 1 || width > 256 || height < 1 || height > 256) return null;
	if (![1, 4, 8, 24, 32].includes(bits) || data.readUInt32LE(16) !== 0) return null;
	const colours = bits <= 8 ? data.readUInt32LE(32) || 2 ** bits : 0;
	if (colours > 2 ** bits) return null;
	const pixelStart = 40 + colours * 4;
	const stride = Math.ceil((width * bits) / 32) * 4;
	const maskStride = Math.ceil(width / 32) * 4;
	const maskStart = pixelStart + stride * height;
	if (data.length < maskStart) return null;
	const hasMask = data.length >= maskStart + maskStride * height;
	const rgba = Buffer.alloc(width * height * 4);
	let hasAlpha = false;
	for (let y = 0; y < height; y++) {
		const row = pixelStart + (height - 1 - y) * stride;
		for (let x = 0; x < width; x++) {
			const target = (y * width + x) * 4;
			let source = row + x * (bits / 8);
			if (bits <= 8) {
				const bit = x * bits;
				const index = (data[row + (bit >> 3)] >> (8 - bits - (bit & 7))) & (2 ** bits - 1);
				if (index >= colours) return null;
				source = 40 + index * 4;
			}
			rgba[target] = data[source + 2];
			rgba[target + 1] = data[source + 1];
			rgba[target + 2] = data[source];
			rgba[target + 3] = bits === 32 ? data[source + 3] : 255;
			hasAlpha ||= bits === 32 && data[source + 3] > 0;
		}
	}
	if (hasMask && !hasAlpha)
		for (let y = 0; y < height; y++) {
			const row = maskStart + (height - 1 - y) * maskStride;
			for (let x = 0; x < width; x++)
				rgba[(y * width + x) * 4 + 3] = (data[row + (x >> 3)] >> (7 - (x & 7))) & 1 ? 0 : 255;
		}
	return {rgba, width, height};
}

function iconSize(type: string | undefined, url: string, sizes: string | undefined, fallback: number): number {
	if ((type ?? '').toLowerCase().includes('svg') || /\.svgz?(?:$|[?#])/i.test(url)) return SVG_RENDER_SIZE;
	return largestDeclaredSize(sizes) || fallback;
}

function largestDeclaredSize(sizes: string | undefined): number {
	return Math.max(0, ...(sizes ?? '').split(/\s+/).map((size) => Number(size.toLowerCase().split('x')[0]) || 0));
}

function tokens(value: string): string[] {
	return value
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean);
}

function textOf(element: Element): string {
	return element.childNodes.map((node) => ('value' in node ? node.value : '')).join('');
}

function resolveUrl(href: string, base: string): string | null {
	try {
		const url = new URL(href, base);
		return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
	} catch {
		return null;
	}
}

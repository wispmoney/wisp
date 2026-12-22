import sharp from 'sharp';

import {gradientPicture} from '../../../../../test/fixtures/gradient-picture.fixture';
import {
	MerchantLogoCandidate,
	chooseMerchantLogos,
	encodeMerchantLogo,
	iconCandidates,
	isDomainSaleAddress,
	isPlatformDefaultIcon,
	parseHomepage,
	parseManifestIcons,
	siteMatchesBrand,
} from './merchant-site';

function png(width: number, height = width): Promise<Buffer> {
	return sharp({create: {width, height, channels: 4, background: {r: 200, g: 40, b: 40, alpha: 0.5}}})
		.png()
		.toBuffer();
}

function ico(images: {size: number; bytes: Buffer}[]): Buffer {
	const header = Buffer.alloc(6 + images.length * 16);
	header.writeUInt16LE(0, 0);
	header.writeUInt16LE(1, 2);
	header.writeUInt16LE(images.length, 4);
	let offset = header.length;
	images.forEach(({size, bytes}, index) => {
		const entry = 6 + index * 16;
		header[entry] = size === 256 ? 0 : size;
		header[entry + 1] = size === 256 ? 0 : size;
		header.writeUInt32LE(bytes.length, entry + 8);
		header.writeUInt32LE(offset, entry + 12);
		offset += bytes.length;
	});
	return Buffer.concat([header, ...images.map(({bytes}) => bytes)]);
}

function palettedBitmap(size: number, colours: [number, number, number][]): Buffer {
	const stride = Math.ceil((size * 8) / 32) * 4;
	const maskStride = Math.ceil(size / 32) * 4;
	const table = 40 + 256 * 4;
	const data = Buffer.alloc(table + stride * size + maskStride * size);
	data.writeUInt32LE(40, 0);
	data.writeInt32LE(size, 4);
	data.writeInt32LE(size * 2, 8);
	data.writeUInt16LE(1, 12);
	data.writeUInt16LE(8, 14);
	colours.forEach(([red, green, blue], index) => data.set([blue, green, red, 0], 40 + index * 4));
	for (let row = 0; row < size; row++)
		for (let x = 0; x < size; x++) data[table + row * stride + x] = x < size / 2 ? 1 : 2;
	return data;
}

function bitmap(size: number, [red, green, blue]: [number, number, number]): Buffer {
	const stride = Math.ceil((size * 24) / 32) * 4;
	const maskStride = Math.ceil(size / 32) * 4;
	const data = Buffer.alloc(40 + stride * size + maskStride * size);
	data.writeUInt32LE(40, 0);
	data.writeInt32LE(size, 4);
	data.writeInt32LE(size * 2, 8);
	data.writeUInt16LE(1, 12);
	data.writeUInt16LE(24, 14);
	for (let row = 0; row < size; row++)
		for (let x = 0; x < size; x++) data.set([blue, green, red], 40 + row * stride + x * 3);
	// BMP: stores rows bottom-up, so the image's top row is the last mask row.
	data[40 + stride * size + (size - 1) * maskStride] = 0x80;
	return data;
}

describe('parseHomepage', () => {
	it('reads the site names, icons and manifest; icons are tried largest first, vector first', () => {
		const homepage = parseHomepage(
			`<!doctype html><html><head>
				<title>  Example Shop |  Groceries online </title>
				<base href="https://cdn.example.test/assets/">
				<meta property="og:site_name" content="Example Shop">
				<meta name="application-name" content="Example">
				<link rel="icon" href="/favicon-32.png" sizes="32x32">
				<LINK REL="Apple-Touch-Icon" href="touch.png">
				<link rel="icon" type="image/svg+xml" href="/icon.svg">
				<link rel="mask-icon" href="/mask.png">
				<link rel="shortcut icon" href="icon-192.png" sizes="192x192 16x16">
				<link rel="icon" href="http://shop.example.test/legacy.ico">
				<link rel="manifest" href="/site.webmanifest">
			</head><body>Welcome</body></html>`,
			'https://shop.example.test/',
		);
		expect(homepage).toEqual({
			names: ['Example Shop | Groceries online', 'Example Shop', 'Example'],
			icons: [
				{url: 'https://cdn.example.test/favicon-32.png', size: 32},
				{url: 'https://cdn.example.test/assets/touch.png', size: 180},
				{url: 'https://cdn.example.test/icon.svg', size: 512},
				{url: 'https://cdn.example.test/assets/icon-192.png', size: 192},
				{url: 'http://shop.example.test/legacy.ico', size: 32},
			],
			manifest: 'https://cdn.example.test/site.webmanifest',
			parked: false,
			scriptRedirect: null,
			description: null,
			language: null,
		});
		const manifestIcons = parseManifestIcons(
			JSON.stringify({
				name: 'Example Shop',
				icons: [
					{src: 'android-512.png', sizes: '512x512', type: 'image/png'},
					{src: 'mono.png', sizes: '1024x1024', purpose: 'monochrome'},
					{src: 'javascript:alert(1)', sizes: '2048x2048'},
					{sizes: '256x256'},
				],
			}),
			'https://cdn.example.test/site.webmanifest',
			'shop.example.test',
		);
		expect(manifestIcons).toEqual([{url: 'https://cdn.example.test/android-512.png', size: 512}]);
		const generic = (manifest: object) =>
			parseManifestIcons(JSON.stringify(manifest), 'https://shop.example.test/m.json', 'shop.example.test');
		expect(generic({name: 'Webshop', icons: [{src: 'icon.png', sizes: '512x512'}]})).toEqual([]);
		expect(generic({icons: [{src: 'icon.png', sizes: '512x512'}]})).toEqual([]);
		expect(generic({short_name: 'Shop', icons: [{src: 'icon.png', sizes: '512x512'}]})).toHaveLength(1);
		const started = Date.now();
		expect(generic({name: 'x '.repeat(32_000), icons: [{src: 'icon.png', sizes: '512x512'}]})).toEqual([]);
		expect(Date.now() - started).toBeLessThan(500);
		expect(iconCandidates(homepage, 'https://shop.example.test/', manifestIcons)).toEqual([
			'https://cdn.example.test/icon.svg',
			'https://cdn.example.test/assets/icon-192.png',
			'https://cdn.example.test/assets/touch.png',
			'https://cdn.example.test/favicon-32.png',
			'https://shop.example.test/legacy.ico',
			'https://cdn.example.test/android-512.png',
			'https://shop.example.test/favicon.svg',
			'https://shop.example.test/apple-touch-icon.png',
			'https://shop.example.test/apple-touch-icon-precomposed.png',
			'https://shop.example.test/favicon.ico',
		]);
		expect(iconCandidates(null, 'https://shop.example.test/')).toEqual([
			'https://shop.example.test/favicon.svg',
			'https://shop.example.test/apple-touch-icon.png',
			'https://shop.example.test/apple-touch-icon-precomposed.png',
			'https://shop.example.test/favicon.ico',
		]);
		expect(parseManifestIcons('not json', 'https://cdn.example.test/m.json', 'shop.example.test')).toEqual([]);
	});

	it.each([
		['https://shop.example.test/wp-includes/images/w-logo-blue.png', true],
		['https://shop.example.test/wp-content/uploads/logo.png', false],
	])('treats %s as a platform default icon: %s', (url, expected) => {
		expect(isPlatformDefaultIcon(url)).toBe(expected);
	});

	it.each([
		['<html lang="nl"><meta name="description" content=" Bread \n and  rolls ">', 'Bread and rolls', 'nl'],
		['<meta property="og:description" content="Bread"><meta name="description" content="Rolls">', 'Bread', null],
		[
			'<html lang=""><meta name="description" content=" "><meta property="og:description" content="Rolls">',
			'Rolls',
			null,
		],
		[`<meta name="description" content="${'a'.repeat(500)}">`, 'a'.repeat(240), null],
		['<title>Example Shop</title>', null, null],
	])('reads the site’s own description and language: %s', (html, description, language) => {
		expect(parseHomepage(html, 'https://shop.example.test/')).toMatchObject({description, language});
	});

	it('reads the longest page text, without spaces or all short words, in linear time', () => {
		const started = Date.now();
		for (const text of ['a.'.repeat(256_000), 'a '.repeat(256_000)])
			parseHomepage(`<p>${text}</p>`, 'https://shop.example.test/');
		expect(Date.now() - started).toBeLessThan(2000);
	});

	it.each([
		[
			'<script>window.onload=function(){window.location.href="/lander"}</script>',
			'https://shop.example.test/lander',
		],
		[
			"<script>location.replace('http://www.shop.example.test/home')</script>",
			'https://www.shop.example.test/home',
		],
		['<script>location = "/nl"</script><noscript>Turn on scripts</noscript>', 'https://shop.example.test/nl'],
		[
			'<html>\n<head>\n<script>location.href="\\/lander"</script>\n</head>\n<body>\n</body>\n</html>\n',
			'https://shop.example.test/lander',
		],
		['<script>if (location.href == "/nl") start()</script>', null],
		['<title>Example Shop</title><script>location.href="/nl"</script>', null],
		['<script>location.href="/nl"</script><p>Welcome</p>', null],
	])('reads where a page that only redirects by script leads: %s', (html, expected) => {
		expect(parseHomepage(html, 'https://shop.example.test/').scriptRedirect).toBe(expected);
	});

	it.each([
		['https://forsale.example.test/forsale/exampleshop.test?source=start', true],
		['https://www.example.test/domains-for-sale?name=www.ExampleShop.test', true],
		['https://www.example.test/for-sale/houses', false],
		['https://www.example.test/shop?from=exampleshop.test', false],
		['https://www.exampleshop.test/forsale/exampleshop.test', false],
	])('treats %s as an address that sells exampleshop.test: %s', (address, expected) => {
		expect(isDomainSaleAddress(address, 'exampleshop.test')).toBe(expected);
	});

	it('recognizes a parked domain page', () => {
		expect(
			parseHomepage(
				'<title>shop.example.test</title><h1>This domain is for sale</h1>',
				'https://shop.example.test/',
			).parked,
		).toBe(true);
	});
});

describe('siteMatchesBrand', () => {
	it.each([
		['Example Shop', ['Welcome to Example Shop'], true],
		['Example Shop', ['Groceries', 'EXAMPLE-SHOP Online'], true],
		['Exampleshop', ['Example Shop | Groceries'], true],
		['Example Shop', ['ExampleShop Online'], true],
		['Example Mart', ['Example Martin Plumbing'], false],
		['Café Example', ['Cafe Example | Coffee'], true],
		['Example Shop', ['Another Business'], false],
		['Ex', ['Expert Cleaning'], false],
		['Examplers', ['Welcome to J D Exampler'], true],
		['Exampler', ["Examplers' Pubs"], true],
		['Bar', ['Bars of the World'], false],
	])('%s matches a site named %j: %s', (brand, names, expected) => {
		expect(siteMatchesBrand(brand, names)).toBe(expected);
	});
});

describe('encodeMerchantLogo (real sharp)', () => {
	it('turns a non-square transparent icon into a square PNG on white, at most 128px', async () => {
		const {png: output, size, monochrome} = await encodeMerchantLogo(await png(300, 150));
		const metadata = await sharp(output).metadata();
		expect(metadata).toMatchObject({format: 'png', width: 128, height: 128, hasAlpha: false});
		expect(size).toBe(150);
		expect(monochrome).toBe(false);
		const [corner] = await sharp(output).raw().toBuffer();
		expect(corner).toBe(255);
	});

	it('marks a logo as monochrome when under 1% of its pixels have colour', async () => {
		const dotted = (dots: number) =>
			sharp({create: {width: 100, height: 100, channels: 3, background: '#1b1f3a'}})
				.composite(
					Array.from({length: dots}, (_, index) => ({
						input: {create: {width: 1, height: 1, channels: 3, background: '#e30613'}},
						left: index % 100,
						top: Math.floor(index / 100),
					})),
				)
				.png()
				.toBuffer();
		expect((await encodeMerchantLogo(await dotted(80))).monochrome).toBe(true);
		expect((await encodeMerchantLogo(await dotted(300))).monochrome).toBe(false);
	});

	it('marks a logo with no colour as monochrome', async () => {
		const grey = await sharp({create: {width: 64, height: 64, channels: 3, background: '#1b1f3a'}})
			.png()
			.toBuffer();
		expect((await encodeMerchantLogo(grey)).monochrome).toBe(true);
	});

	it('marks a black and white PNG stored with one channel as monochrome', async () => {
		const pixels = Buffer.from(Array.from({length: 64 * 64}, (_, index) => (index % 64 < 32 ? 0 : 255)));
		const blackAndWhite = await sharp(pixels, {raw: {width: 64, height: 64, channels: 1}})
			.toColourspace('b-w')
			.png()
			.toBuffer();
		expect((await sharp(blackAndWhite).metadata()).channels).toBe(1);
		expect((await encodeMerchantLogo(blackAndWhite)).monochrome).toBe(true);
	});

	it('renders an SVG sharply at 128px, without loading anything it references', async () => {
		const svg = Buffer.from(
			`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
				viewBox="0 0 16 16"><rect width="8" height="16" fill="#c82828"/>
				<image x="8" width="8" height="16" xlink:href="file:///etc/hostname"/>
				<image x="8" width="8" height="16" xlink:href="https://shop.example.test/x.png"/></svg>`,
		);
		const {png: output, size} = await encodeMerchantLogo(svg);
		expect(size).toBe(512);
		const {data, info} = await sharp(output).raw().toBuffer({resolveWithObject: true});
		expect(info).toMatchObject({width: 128, height: 128});
		// sharp: resampling may shift a colour by a few levels.
		const near = (x: number, colour: number[]) =>
			data
				.subarray((64 * 128 + x) * 3, (64 * 128 + x) * 3 + 3)
				.every((value, i) => Math.abs(value - colour[i]) <= 4);
		expect(near(62, [200, 40, 40])).toBe(true);
		expect(near(66, [255, 255, 255])).toBe(true);
	});

	it('uses the largest PNG inside an ICO and keeps small icons at their own size', async () => {
		const {png: output, size} = await encodeMerchantLogo(
			ico([
				{size: 16, bytes: await png(16)},
				{size: 48, bytes: await png(48)},
			]),
		);
		expect(await sharp(output).metadata()).toMatchObject({width: 48, height: 48});
		expect(size).toBe(48);
	});

	it('decodes a bitmap inside an ICO, with its transparency mask', async () => {
		const {png: output} = await encodeMerchantLogo(
			ico([
				{size: 16, bytes: await png(16)},
				{size: 32, bytes: bitmap(32, [200, 40, 40])},
			]),
		);
		const {data, info} = await sharp(output).raw().toBuffer({resolveWithObject: true});
		expect(info).toMatchObject({width: 32, height: 32, channels: 3});
		expect([...data.subarray(0, 6)]).toEqual([255, 255, 255, 200, 40, 40]);
	});

	it('decodes a paletted bitmap inside an ICO', async () => {
		const {png: output} = await encodeMerchantLogo(
			ico([
				{
					size: 32,
					bytes: palettedBitmap(32, [
						[0, 0, 0],
						[200, 40, 40],
						[40, 40, 200],
					]),
				},
			]),
		);
		const {data} = await sharp(output).raw().toBuffer({resolveWithObject: true});
		expect([...data.subarray(0, 3)]).toEqual([200, 40, 40]);
		expect([...data.subarray(31 * 3, 32 * 3)]).toEqual([40, 40, 200]);
	});

	it.each([
		[
			'an SVG that comes out blank: a white mark for dark tabs',
			Buffer.from(
				'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" fill="#fff"/></svg>',
			),
		],
		['an SVG that is not well formed', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect></svg>')],
		['HTML', Buffer.from('<html><body>Not found</body></html>')],
		['an ICO without a readable image', ico([{size: 32, bytes: Buffer.alloc(64, 1)}])],
		['an ICO bitmap cut short', ico([{size: 32, bytes: bitmap(32, [200, 40, 40]).subarray(0, 200)}])],
	])('rejects %s', async (_, bytes) => {
		await expect(encodeMerchantLogo(bytes)).rejects.toThrow();
	});

	it('rejects an SVG that takes too long to render', async () => {
		const strokes =
			'<path d="M0 0C9999 -9999 -9999 9999 1024 1024" fill="none" stroke="red" stroke-width="5000" stroke-dasharray="0.01"/>';
		const slow = Buffer.from(
			`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">${strokes.repeat(500)}</svg>`,
		);
		const started = Date.now();
		await expect(encodeMerchantLogo(slow)).rejects.toThrow('SVG render failed.');
		expect(Date.now() - started).toBeLessThan(8000);
	}, 15_000);

	it('rejects a wide advert picture, also when the source padded it to a square', async () => {
		const advert = await gradientPicture(1200, 600);
		const padded = await sharp(advert)
			.resize(256, 256, {fit: 'contain', background: {r: 0, g: 0, b: 0, alpha: 0}})
			.png()
			.toBuffer();

		await expect(encodeMerchantLogo(advert)).rejects.toThrow('Advert picture.');
		await expect(encodeMerchantLogo(padded)).rejects.toThrow('Advert picture.');
	});

	it('keeps a square or tall picture of many colours, a wide plain sign and a wide colourful oval', async () => {
		const sign = await sharp({create: {width: 600, height: 300, channels: 3, background: '#cc071e'}})
			.composite([
				{input: {create: {width: 400, height: 100, channels: 3, background: 'white'}}, left: 100, top: 100},
			])
			.png()
			.toBuffer();
		const oval = await gradientPicture(600, 300, (x, y) => ((x - 300) / 300) ** 2 + ((y - 150) / 150) ** 2 <= 1);

		for (const logo of [await gradientPicture(400, 400), await gradientPicture(300, 600), sign, oval])
			expect(await encodeMerchantLogo(logo)).toMatchObject({monochrome: false});
	});

	it('rejects an icon too small to show', async () => {
		await expect(encodeMerchantLogo(await png(8))).rejects.toThrow('Unusable icon.');
	});
});

describe('chooseMerchantLogos', () => {
	const merchant = (
		key: string,
		brand: string | null,
		logo: Partial<NonNullable<MerchantLogoCandidate['logo']>> | null,
		domainConfident = true,
		company: string | null = null,
	): MerchantLogoCandidate => ({
		key,
		brand,
		company,
		domain: logo ? `${key.replace(/\W/g, '')}.test` : null,
		domainConfident,
		siteVerdict: null,
		logo: logo && {
			id: `logo-${key}`,
			status: 'READY',
			version: `v-${key}`,
			siteNames: [brand ?? ''],
			sourceSize: 32,
			monochrome: false,
			...logo,
		},
	});

	it('shows each brand its best confirmed logo, colour before size, on every merchant of that brand', () => {
		const chosen = chooseMerchantLogos([
			merchant('example nl', 'Example Burger', {sourceSize: 32}),
			merchant('example uk', 'EXAMPLE burger', {sourceSize: 48}),
			merchant('example station', 'Example Burger', null),
			merchant('example be', 'Example Burger', {sourceSize: 48}),
			merchant('other', 'Other Shop', {sourceSize: 180}),
			merchant('chain ro', 'Example Chain', {sourceSize: 512, monochrome: true}),
			merchant('chain com', 'Example Chain', {sourceSize: 400}),
		]);
		expect(Object.fromEntries(chosen)).toEqual({
			'example nl': {id: 'logo-example uk', version: 'v-example uk'},
			'example uk': {id: 'logo-example uk', version: 'v-example uk'},
			'example station': {id: 'logo-example uk', version: 'v-example uk'},
			'example be': {id: 'logo-example be', version: 'v-example be'},
			other: {id: 'logo-other', version: 'v-other'},
			'chain ro': {id: 'logo-chain com', version: 'v-chain com'},
			'chain com': {id: 'logo-chain com', version: 'v-chain com'},
		});
	});

	it('shows a sure domain’s logo when its site names the brand or states no names, and every other logo only once its site is confirmed as the merchant’s', () => {
		const verdicts = ['SAME', 'DIFFERENT', 'UNCLEAR', null] as const;
		const doubtful = (key: string, siteNames: string[], domainConfident: boolean) =>
			verdicts.map((siteVerdict) => ({
				...merchant(`${key} ${siteVerdict}`, `${key} ${siteVerdict}`, {siteNames}, domainConfident),
				siteVerdict,
			}));
		const chosen = chooseMerchantLogos([
			merchant('named', 'Example Shop', {siteNames: ['Example Shop | Groceries']}),
			merchant('unnamed', 'Unnamed Shop', {siteNames: []}),
			merchant('pending', 'Pending Shop', {status: 'PENDING', version: null}),
			merchant('person', null, null),
			...doubtful('sure but other', ['Unrelated Business'], true),
			...doubtful('guess', ['Guess SAME, Guess DIFFERENT, Guess UNCLEAR, Guess null'], false),
			...doubtful('unread guess', [], false),
		]);
		expect([...chosen.keys()]).toEqual([
			'named',
			'unnamed',
			'sure but other SAME',
			'guess SAME',
			'unread guess SAME',
		]);
	});

	it('shows a doubtful merchant’s own site or nothing, whatever logo its brand has elsewhere', () => {
		const chosen = chooseMerchantLogos([
			merchant('mill', 'Example Mill', {}),
			{...merchant('mill abroad', 'Example Mill', {}, false), siteVerdict: 'DIFFERENT'},
			merchant('mill branch', 'Example Mill', null),
		]);
		expect([...chosen.keys()]).toEqual(['mill', 'mill branch']);
	});

	it('lends a company’s confirmed logo to its product on the same site', () => {
		const site = {id: 'logo-maker', version: 'v-maker', siteNames: ['Maker']};
		const chosen = chooseMerchantLogos([
			merchant('maker', 'Maker', site),
			merchant('maker plus', 'Example Plus', site, false, 'MAKER'),
			merchant('maker elsewhere', 'Example Go', {siteNames: ['Maker']}, false, 'Maker'),
			merchant('guess', 'Guess', {id: 'logo-guess', siteNames: []}, false),
			merchant('guess plus', 'Guess Plus', {id: 'logo-guess', siteNames: []}, false, 'Guess'),
		]);
		expect(Object.fromEntries(chosen)).toEqual({
			maker: {id: 'logo-maker', version: 'v-maker'},
			'maker plus': {id: 'logo-maker', version: 'v-maker'},
		});
	});
});

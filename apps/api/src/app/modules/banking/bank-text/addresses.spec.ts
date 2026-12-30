import {withoutAddresses} from './addresses';

const ADDRESS_END = /\S@[\p{L}\p{M}\p{N}_.-]*\.\p{L}{2,}/u;
const WEB_ADDRESS_PATH = /(?:\/\/|\bwww\.|\b(?:[a-z0-9-]+\.)+[a-z]{2,}[/?#])\S/i;

describe('withoutAddresses', () => {
	it.each([
		['contact user@example.com today', 'contact [] today'],
		['testé@example.com', '[]'],
		['test!@example.com', '[]'],
		["o'test@example.com", "o'[]"],
		['тест@пример.рф', '[]'],
		['テスト@例え.テスト', '[]'],
		['user@xn--e1afmkfd.xn--p1ai', '[]'],
		['Example Shop <first.last+tag@mail.example.com>, order', 'Example Shop <[]>, order'],
		['mailto:user@example.com. Thanks', 'mailto:[]. Thanks'],
		['/NAME/Example Shop/REMI/user@example.com/EREF/none', '/NAME/Example Shop/REMI/[]/EREF/none'],
		['Example Pay*user@example.com', 'Example Pay*[]'],
		['a@example.com;b@example.com', '[];[]'],
		['Example Shop user*@example.com', 'Example Shop []'],
		['"example user"@example.com', '"example []'],
		['Example Pay*user/*@example.com', 'Example Pay*[]'],
		['Example Shop *@example.com', 'Example Shop []'],
		['user@@example.com', '[]'],
		['a@example.com@example.org', '[]'],
		['a@example.com*@example.org', '[]'],
		['a@example.com.1@example.org', '[]'],
		['a@example.com#user@example.org', '[]'],
		['user@.example.com', '[]'],
		['user@mail..example.com', '[]'],
	])('finds the address in %j and leaves the text beside it', (text, left) => {
		const cleaned = withoutAddresses(text, {removed: '[]'});
		expect(cleaned).toBe(left);
		expect(cleaned).not.toMatch(ADDRESS_END);
		expect(cleaned).not.toMatch(WEB_ADDRESS_PATH);
	});

	it.each([
		['www.example.com/@example.shop/receipt?token=sampleSecret', 'example.com'],
		['https://example.com/@example.shop/receipt?token=sampleSecret', 'example.com'],
		['example.com/@example.shop/receipt?token=sampleSecret', 'example.com'],
		['www.example.com/?mail=user@example.com', 'example.com'],
		['https://user:sampleSecret@example.com/path', '[]'],
		['user@www.example.com/path?x=1', '[]'],
		['user@https://example.com/path', '[]'],
		['user@www.example.com:99999/path', '[]'],
		['user@shop-www.example.com:99999/path', '[]'],
		['a@example.com@www.example.org/path', '[]'],
		['user-www.example.com@example.org/path', '[]'],
		['user@example.com,https://example.org/path', '[],example.org'],
		['https://example.org/path,user@example.com', 'example.org'],
		['www.example.org,user@example.com', '[]'],
		['user@example.com www.example.org/path user@example.com', '[] example.org []'],
		['a@example.com#b@example.org/receipt?token=sampleSecret', '[]'],
		['mailto:user@example.com?subject=order', 'mailto:[]?subject=order'],
		['Example Shop @www.example.com/path', 'Example Shop @example.com'],
	])('keeps no more than the host of the web address in %j', (text, left) => {
		const cleaned = withoutAddresses(text, {removed: '[]'});
		expect(cleaned).toBe(left);
		expect(cleaned).not.toMatch(ADDRESS_END);
		expect(cleaned).not.toMatch(WEB_ADDRESS_PATH);
	});

	it('drops the hosts too when they are not to be kept', () => {
		const text = 'Example Shop https://example.com/path user@www.example.com/path';
		expect(withoutAddresses(text, {removed: '-', keepHosts: false})).toBe('Example Shop - -');
	});

	it.each([
		'@',
		'A @ B',
		'@handle',
		'3 @ 2.50',
		'3@2.50',
		'Coffee@Work',
		'Example Shop @ example.com',
		'Example Shop @example.com',
	])('finds no address in %j', (text) => {
		expect(withoutAddresses(text, {removed: '[]'})).toBe(text);
		expect(text).not.toMatch(ADDRESS_END);
	});

	it.each([
		['one long word', 'é'.repeat(200_000)],
		['a word before many signs', `${'a'.repeat(100_000)}${'@'.repeat(100_000)}`],
		['many delimiters before many signs', `${'*'.repeat(100_000)}${'@'.repeat(100_000)}`],
		['a word, delimiters and signs in turn', 'a*@'.repeat(70_000)],
		['many web addresses', 'www.a.nl/@b.nl/c '.repeat(20_000)],
		['a bare domain of many labels', 'a.'.repeat(100_000)],
		['a domain that never ends in letters', `a@${'a.1.'.repeat(50_000)}`],
		['many addresses cut short', 'a@a.'.repeat(50_000)],
	])('reads %s in linear time', (_case, text) => {
		const startedAt = performance.now();
		withoutAddresses(text, {removed: '[]'});
		expect(performance.now() - startedAt).toBeLessThan(1_000);
	});
});

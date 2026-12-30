import {EMAIL_PATTERN} from './addresses';

describe('EMAIL_PATTERN', () => {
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
	])('finds the address in %j and leaves the text beside it', (text, left) => {
		expect(text.replace(EMAIL_PATTERN, '[]')).toBe(left);
	});

	it.each(['@', 'A @ B', '@handle', '3 @ 2.50', '3@2.50', 'Coffee@Work', 'Example Shop @ example.com'])(
		'finds no address in %j',
		(text) => {
			expect(text.replace(EMAIL_PATTERN, '[]')).toBe(text);
		},
	);

	it.each([
		['one long word', 'é'.repeat(200_000)],
		['a word before many signs', `${'a'.repeat(100_000)}${'@'.repeat(100_000)}`],
		['a domain that never ends in letters', `a@${'a.1.'.repeat(50_000)}`],
		['many addresses cut short', 'a@a.'.repeat(50_000)],
	])('reads %s in linear time', (_case, text) => {
		const startedAt = performance.now();
		text.replace(EMAIL_PATTERN, '[]');
		expect(performance.now() - startedAt).toBeLessThan(1_000);
	});
});

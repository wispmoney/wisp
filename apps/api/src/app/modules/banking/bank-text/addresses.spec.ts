import {replaceEmails} from './addresses';

const MAIL_OF_ASCII_LETTERS = /\b[\w.+-]+@[\w.-]+\.[A-Z]{2,}\b/gi;

describe('replaceEmails', () => {
	it.each([
		['contact user@example.com today', 'contact [] today'],
		['Example Shop <first.last+tag@mail.example.com>, order', 'Example Shop <[]>, order'],
		['mailto:user@example.com. Thanks', 'mailto:[]. Thanks'],
		['/REMI/user@example.com/NAME/Example Shop', '/REMI/[]/NAME/Example Shop'],
		['Example Pay*user@example.com', 'Example Pay*[]'],
		['a@example.com;b@example.com', '[];[]'],
		['first.last#orders@example.com', 'first.last#[]'],
		['a@example.com.x@example.org', '[][]'],
		['..a.@example.com', '..[]'],
		['user*@example.com', 'user*@example.com'],
		['"example user"@example.com', '"example user"@example.com'],
		['Example Shop @example.com', 'Example Shop @example.com'],
		['A @ B', 'A @ B'],
		['@handle', '@handle'],
		['3 @ 2.50', '3 @ 2.50'],
	])('reads %j, written in ASCII, as the ASCII rule does', (text, left) => {
		expect(replaceEmails(text, '[]')).toBe(left);
		expect(text.replace(MAIL_OF_ASCII_LETTERS, '[]')).toBe(left);
	});

	it.each([
		['testé@example.com', '[]'],
		['éva.test@example.com', '[]'],
		['тест@пример.рф', '[]'],
		['テスト@例え.テスト', '[]'],
		['user@mail.exämple.de', '[]'],
		['/REMI/testé@example.com/NAME/Example Shop', '/REMI/[]/NAME/Example Shop'],
		['Example Pay*testé@example.com', 'Example Pay*[]'],
		['müller@example.com', '[]'],
		['user@example.com\u212a1', '[]\u212a1'],
		['user@example.comтестuser@example.org', '[]'],
		['é@example.comuser@example.org', '[]'],
	])('counts letters of any script in %j', (text, left) => {
		expect(replaceEmails(text, '[]')).toBe(left);
	});

	it.each(['a.', 'é.', 'a.é', 'a@', 'é@a.'])('reads a long text of %j without an address in linear time', (part) => {
		const text = `${part.repeat(50_000)}@`;
		const start = performance.now();
		replaceEmails(text, '[]');
		expect(performance.now() - start).toBeLessThan(1_000);
	});
});

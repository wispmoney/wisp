import {EMAIL_PATTERN} from './addresses';

const MAIL_OF_ASCII_LETTERS = /\b[\w.+-]+@[\w.-]+\.[A-Z]{2,}\b/gi;
const without = (text: string, pattern: RegExp) => text.replace(pattern, '[]');

describe('EMAIL_PATTERN', () => {
	it.each([
		['contact user@example.com today', 'contact [] today'],
		['Example Shop <first.last+tag@mail.example.com>, order', 'Example Shop <[]>, order'],
		['mailto:user@example.com. Thanks', 'mailto:[]. Thanks'],
		['/REMI/user@example.com/NAME/Example Shop', '/REMI/[]/NAME/Example Shop'],
		['Example Pay*user@example.com', 'Example Pay*[]'],
		['a@example.com;b@example.com', '[];[]'],
		['first.last#orders@example.com', 'first.last#[]'],
		['user*@example.com', 'user*@example.com'],
		['"example user"@example.com', '"example user"@example.com'],
		['Example Shop @example.com', 'Example Shop @example.com'],
		['A @ B', 'A @ B'],
		['@handle', '@handle'],
		['3 @ 2.50', '3 @ 2.50'],
	])('reads %j, written in ASCII, as the ASCII rule does', (text, left) => {
		expect(without(text, EMAIL_PATTERN)).toBe(left);
		expect(without(text, MAIL_OF_ASCII_LETTERS)).toBe(left);
	});

	it.each([
		['testé@example.com', '[]'],
		['éva.test@example.com', '[]'],
		['тест@пример.рф', '[]'],
		['テスト@例え.テスト', '[]'],
		['user@mail.exämple.de', '[]'],
		['/REMI/testé@example.com/NAME/Example Shop', '/REMI/[]/NAME/Example Shop'],
		['Example Pay*testé@example.com', 'Example Pay*[]'],
		['user@example.comтестuser@example.org', '[][]'],
		['é@example.comuser@example.org', 'é@[]'],
	])('counts letters of any script in %j', (text, left) => {
		expect(without(text, EMAIL_PATTERN)).toBe(left);
	});
});

import Anthropic from '@anthropic-ai/sdk';
import {Logger} from '@nestjs/common';
import {createServer} from 'node:http';

import type {AiUsageRecorder} from '@core/anthropic/ai-usage-recorder.service';

import {configurationWith} from '../../../../../../test/fixtures/configuration.fixture';
import {createWorkbook} from '../../../../../../test/fixtures/statement-file.fixture';
import {statementFile} from '../../../../../../test/utils/import-files';
import {sampleTable} from '../../parsers/tables/table-sample';
import {LAYOUT_MAPPER_TIMEOUT_MS, LayoutMapper, LayoutMapperError} from './layout-mapper';
import {
	LAYOUT_ANSWER_JSON_SCHEMA,
	LAYOUT_MAPPER_INSTRUCTIONS,
	LayoutAnswer,
	toMapperInput,
} from './layout-mapper.contract';

const FIXTURE = statementFile('any-bank/csv-debit-credit');
const FIXTURE_CONTENT = [
	'Example',
	'Beispiel',
	'GmbH',
	'Kartenzahlung',
	'Miete',
	'Gehalt',
	'Girokonto',
	'Kontonummer',
	'2026',
	'02.03',
	'12,50',
	'850',
	'2.500',
	'39,99',
	'DE89',
	'3704',
	'0130',
];

const ANSWER: LayoutAnswer = {
	bankName: 'Example Bank',
	dateFormat: 'DD.MM.YYYY',
	bookingDate: 0,
	valueDate: 1,
	transactionDate: null,
	pending: null,
	amount: {kind: 'debitCredit', moneyOutColumn: 4, moneyInColumn: 5},
	decimalMark: ',',
	thousandsSeparator: '.',
	currency: {column: 6},
	balance: null,
	counterpartyName: 2,
	counterpartyAccount: null,
	description: [3],
	account: {line: 1},
};

function reply(text: string, overrides: Record<string, unknown> = {}) {
	return {stop_reason: 'end_turn', content: [{type: 'text', text}], usage: {}, ...overrides};
}

function mapperConfig(apiKey: string | null = 'synthetic-api-key') {
	return configurationWith({
		ANTHROPIC_API_KEY: apiKey ?? undefined,
		FILE_IMPORT_MAPPER_MODEL: 'claude-sonnet-5-5',
	});
}

function setup(apiKey?: string | null) {
	const create = jest.fn();
	return {mapper: new LayoutMapper(mapperConfig(apiKey), usage(), {messages: {create}} as never), create};
}

const apiError = (status: number, type: string) =>
	Anthropic.APIError.generate(
		status,
		{type: 'error', error: {type, message: 'synthetic upstream message'}},
		undefined,
		new Headers(),
	);

const input = () => toMapperInput(sampleTable(FIXTURE)!);
const ACCOUNT_ID = '00000000-0000-4000-8000-0000000000a1';
const usage = () => ({record: jest.fn()}) as unknown as AiUsageRecorder;

describe('LayoutMapper', () => {
	it('asks once, without tools and within 30 seconds, sending the header and nothing else of the file as written', async () => {
		const {mapper, create} = setup();
		const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
		create.mockResolvedValue(
			reply(JSON.stringify(ANSWER), {usage: {input_tokens: 1200, output_tokens: 90, cache_read_input_tokens: 0}}),
		);

		await expect(mapper.mapLayout(input(), ACCOUNT_ID)).resolves.toEqual(ANSWER);
		const lines = log.mock.calls.map(([message]) => String(message));
		log.mockRestore();
		expect(lines).toEqual([
			expect.stringMatching(
				/^Claude layout mapping call: items 4, claude-sonnet-5-5 low, \d+ ms, stop end_turn, input 1200, cache read 0, cache write 0, output 90, web searches 0$/,
			),
		]);

		expect(create).toHaveBeenCalledTimes(1);
		const [request, options] = create.mock.calls[0] as [Record<string, unknown>, Record<string, unknown>];
		expect(request).toEqual({
			model: 'claude-sonnet-5-5',
			max_tokens: expect.any(Number),
			system: LAYOUT_MAPPER_INSTRUCTIONS,
			messages: [{role: 'user', content: expect.any(String)}],
			output_config: {effort: 'low', format: {type: 'json_schema', schema: LAYOUT_ANSWER_JSON_SCHEMA}},
		});
		expect(options).toEqual({timeout: LAYOUT_MAPPER_TIMEOUT_MS, maxRetries: 0});
		const body = JSON.stringify(request);
		expect(body).toContain('Auftraggeber/Empfänger');
		const sent = JSON.parse((request.messages as {content: string}[])[0].content) as {
			columns: {shapes: string[]; sameValue: boolean}[];
		};
		expect(sent.columns).toHaveLength(7);
		expect(sent.columns[5]).toEqual({shapes: ['', '9.999,99'], sameValue: true});
		expect(sent.columns[6]).toEqual({shapes: ['AAA'], sameValue: true});
		expect(LAYOUT_MAPPER_INSTRUCTIONS).toMatch(/columns lists/);
		for (const value of FIXTURE_CONTENT) expect(body).not.toContain(value);
		const examples = sampleTable(FIXTURE)!
			.examples.slice(0, 6)
			.map((example) => example!.text);
		expect(examples).toEqual([
			'02.03.2026',
			'02.03.2026',
			'Example Shop GmbH',
			'Kartenzahlung Example Shop',
			'12,50',
			'2.500,00',
		]);
		for (const example of examples) expect(body).not.toContain(example);
		for (const value of FIXTURE_CONTENT) expect(lines.join('\n')).not.toContain(value);
	});

	it('sends a card statement workbook masked, its total line, holder and card number included', async () => {
		const {mapper, create} = setup();
		create.mockResolvedValue(reply(JSON.stringify(ANSWER)));
		const workbook = statementFile('se/sj-prio/xlsx-total-row');

		await mapper.mapLayout(toMapperInput(sampleTable(workbook)!), ACCOUNT_ID);

		const [request] = create.mock.calls[0] as [{messages: {content: string}[]}];
		const sent = JSON.parse(request.messages[0].content) as {
			linesAbove: {cells: string[]}[];
			linesBelow: string[][];
		};
		expect(sent.linesAbove[1].cells).toEqual(['Aaaaaaaaaa 999999******9999', '', 'Aaaaaaa Aaaaaa']);
		expect(sent.linesBelow).toEqual([['Aaaaaa aaaaaa', '', '', '', '', '', '999.9']]);
		for (const value of ['Example', 'Person', 'Totalt', '000000', '46297', '125.5', '387.2']) {
			expect(request.messages[0].content).not.toContain(value);
		}
	});

	it('sends text that spills past the header masked, in every cell it fills', async () => {
		const {mapper, create} = setup();
		create.mockResolvedValue(reply(JSON.stringify(ANSWER)));
		const file = statementFile('at/livebank/csv-spilling-text');

		await mapper.mapLayout(toMapperInput(sampleTable(file)!), ACCOUNT_ID);

		const request = JSON.stringify(create.mock.calls[0]);
		expect(request).toContain('Umsatztext');
		for (const value of [
			'Example',
			'EXAMPLE0001',
			'Bonuszins',
			'Gesamtzinssatz',
			'00000000',
			'1.100,00',
			'2026-10-05',
		]) {
			expect(request).not.toContain(value);
		}
	});

	it.each([
		{
			name: 'less than half the lines below it start with a date, the total counted',
			rows: [
				['Datum', 'Example Person', 'Belopp'],
				[46297, 'Example Shop', 125.5],
				['pending', 'Example Cafe', 48.3],
				['Totalt belopp', null, 125.5],
			],
		},
		{
			name: 'only the total has a date under a heading that names one',
			rows: [
				['Trans.', 'Value date', 'Example Person'],
				['2026-10-02', null, -12.5],
				['Period total', '2026-10-31', -12.5],
			],
		},
	])('sends a workbook header masked when $name', async ({rows}) => {
		const {mapper, create} = setup();
		create.mockResolvedValue(reply(JSON.stringify(ANSWER)));

		await mapper.mapLayout(toMapperInput(sampleTable(createWorkbook(rows))!), ACCOUNT_ID);

		expect(create).toHaveBeenCalledTimes(1);
		expect(JSON.stringify(create.mock.calls[0])).not.toContain('Person');
	});

	it.each([
		{name: 'text that is not JSON', response: reply('The date is in column 1.')},
		{name: 'an answer outside the schema', response: reply(JSON.stringify({...ANSWER, bookingDate: 'Datum'}))},
		{name: 'an answer with an extra field', response: reply(JSON.stringify({...ANSWER, script: 'x'}))},
		{name: 'a reply cut off at the limit', response: reply(JSON.stringify(ANSWER), {stop_reason: 'max_tokens'})},
		{
			name: 'a reply that used a tool',
			response: {
				stop_reason: 'end_turn',
				content: [
					{type: 'server_tool_use', name: 'web_search', input: {}},
					{type: 'text', text: JSON.stringify(ANSWER)},
				],
				usage: {},
			},
		},
	])('refuses $name as an invalid answer, after one call', async ({response}) => {
		const {mapper, create} = setup();
		create.mockResolvedValue(response);

		await expect(mapper.mapLayout(input(), ACCOUNT_ID)).rejects.toEqual(new LayoutMapperError('invalid'));
		expect(create).toHaveBeenCalledTimes(1);
	});

	it.each([
		{name: 'a timeout', error: new Anthropic.APIConnectionTimeoutError(), reason: 'APIConnectionTimeoutError'},
		{name: 'a rejected key', error: apiError(401, 'authentication_error'), reason: '401 authentication_error'},
		{name: 'no credit', error: apiError(400, 'invalid_request_error'), reason: '400 invalid_request_error'},
		{name: 'an overload', error: apiError(529, 'overloaded_error'), reason: '529 overloaded_error'},
	])('is unavailable on $name, without a second call, and logs only the kind of failure', async ({error, reason}) => {
		const {mapper, create} = setup();
		const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
		create.mockRejectedValue(error);

		await expect(mapper.mapLayout(input(), ACCOUNT_ID)).rejects.toEqual(new LayoutMapperError('unavailable'));
		const warnings = warn.mock.calls;
		warn.mockRestore();
		expect(create).toHaveBeenCalledTimes(1);
		expect(warnings).toEqual([[`Claude layout mapping call failed: ${reason}`]]);
	});

	it('is unavailable without an API key, and asks nothing', async () => {
		const {mapper, create} = setup(null);

		await expect(mapper.mapLayout(input(), ACCOUNT_ID)).rejects.toEqual(new LayoutMapperError('unavailable'));
		expect(create).not.toHaveBeenCalled();
	});

	it('prints neither the API key nor an upstream error body when SDK debug logging is on', async () => {
		const server = createServer((_req, res) => {
			res.writeHead(500, {'content-type': 'text/plain'});
			res.end('synthetic-leaked-statement-text');
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		const address = server.address() as {port: number};
		const previous = {log: process.env.ANTHROPIC_LOG, base: process.env.ANTHROPIC_BASE_URL};
		process.env.ANTHROPIC_LOG = 'debug';
		process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${address.port}`;
		const spies = (['debug', 'info', 'warn', 'error', 'log'] as const).map((method) =>
			jest.spyOn(console, method).mockImplementation(() => undefined),
		);
		try {
			await expect(new LayoutMapper(mapperConfig(), usage()).mapLayout(input(), ACCOUNT_ID)).rejects.toEqual(
				new LayoutMapperError('unavailable'),
			);
			const logged = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
			expect(logged).not.toContain('synthetic-leaked-statement-text');
			expect(logged).not.toContain('synthetic-api-key');
		} finally {
			spies.forEach((spy) => spy.mockRestore());
			process.env.ANTHROPIC_LOG = previous.log;
			process.env.ANTHROPIC_BASE_URL = previous.base;
			if (previous.log === undefined) delete process.env.ANTHROPIC_LOG;
			if (previous.base === undefined) delete process.env.ANTHROPIC_BASE_URL;
			await new Promise<void>((resolve) => server.close(() => resolve()));
		}
	});
});

describe('LAYOUT_MAPPER_INSTRUCTIONS', () => {
	const sent = (id: string) => toMapperInput(sampleTable(statementFile(id))!);

	it.each([
		{
			rule: 'labelled cells are description',
			says: /cell that carries its own label before a colon[^.]*\) is description, never counterpartyName or counterpartyAccount\./,
			fixture: 'pl/pko-bp/csv-labelled-cells',
			cue: (input: ReturnType<typeof sent>) => [input.header?.[7], input.rows[0][7]],
			shows: ['', 'Aaaaa aaaaaaaa: Aaaaaaa Aaaaaaa'],
		},
		{
			rule: "source and target account columns are not the holder's account",
			says: /Source and target account columns, between which the holder's account moves with the direction[^:]*: neither is account\./,
			fixture: 'pl/pekao/csv-source-target',
			cue: (input: ReturnType<typeof sent>) => [...(input.header?.slice(4, 6) ?? []), input.columns[5].sameValue],
			shows: ['Rachunek źródłowy', 'Rachunek docelowy', false],
		},
	])('says $rule', ({says, fixture, cue, shows}) => {
		expect(LAYOUT_MAPPER_INSTRUCTIONS).toMatch(says);
		expect(cue(sent(fixture))).toEqual(shows);
	});
});

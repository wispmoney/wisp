import {ConfigurationService} from '@core/config/config.service';

import {EnableBankingClient} from './enable-banking.client';
import {EnableBankingDeleteAdapter} from './provider-delete-adapter';

function jsonResponse(status: number, body?: unknown): Response {
	return new Response(body === undefined ? null : JSON.stringify(body), {
		status,
		headers: {'content-type': 'application/json'},
	});
}

describe('EnableBankingDeleteAdapter', () => {
	let adapter: EnableBankingDeleteAdapter;
	let fetchMock: jest.SpyInstance;

	beforeEach(() => {
		const values: Record<string, string> = {
			ENABLE_BANKING_API_URL: 'https://api.example.test',
			ENABLE_BANKING_APPLICATION_ID: 'application-id',
			ENABLE_BANKING_PRIVATE_KEY_B64: Buffer.from('test-key').toString('base64'),
		};
		const client = new EnableBankingClient({get: (key: string) => values[key]} as unknown as ConfigurationService);
		jest.spyOn(client as unknown as {createJwt: () => string}, 'createJwt').mockReturnValue('test.jwt');
		fetchMock = jest.spyOn(globalThis, 'fetch');
		adapter = new EnableBankingDeleteAdapter(client);
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	it.each([
		['a confirmed delete', () => jsonResponse(200, {})],
		['an empty confirmed delete', () => jsonResponse(204)],
		['a session the provider no longer has', () => jsonResponse(404, {error: 'NOT_FOUND'})],
		['an ended session', () => jsonResponse(422, {error: 'CLOSED_SESSION', message: 'example-session'})],
		['an expired session, in another spelling', () => jsonResponse(400, {code: 'expired-session'})],
	])('counts %s as gone', async (_case, reply) => {
		fetchMock.mockImplementation(async () => reply());

		await expect(adapter.delete('session', 'example-session')).resolves.toBeNull();
		expect(fetchMock).toHaveBeenCalledWith(
			'https://api.example.test/sessions/example-session',
			expect.objectContaining({method: 'DELETE'}),
		);
	});

	it.each([
		[
			'a refusal by code and status',
			() => jsonResponse(503, {error: 'ASPSP_ERROR'}),
			'provider_ASPSP_ERROR (HTTP 503)',
		],
		[
			'a body that is not JSON',
			() => new Response('<html>', {status: 502}),
			'provider_invalid_provider_response (HTTP 502)',
		],
		[
			'an error code echoing the reference',
			() => jsonResponse(500, {error: 'example-session'}),
			'provider_unrecognized_error (HTTP 500)',
		],
	])('reports %s without the reference or the provider message', async (_case, reply, failure) => {
		fetchMock.mockImplementation(async () => reply());

		await expect(adapter.delete('session', 'example-session')).resolves.toBe(failure);
	});

	it('reports an unreachable provider', async () => {
		fetchMock.mockRejectedValue(new TypeError('fetch failed'));

		await expect(adapter.delete('session', 'example-session')).resolves.toBe('provider_provider_unreachable');
	});

	it.each(['connection', 'user'] as const)('refuses a %s reference without calling the provider', async (kind) => {
		await expect(adapter.delete(kind, 'example-reference')).resolves.toBe(`unsupported_kind_${kind}`);
		expect(fetchMock).not.toHaveBeenCalled();
	});
});

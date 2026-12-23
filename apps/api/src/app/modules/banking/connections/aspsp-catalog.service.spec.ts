import {Logger} from '@nestjs/common';

import type {ConfigurationService} from '@core/config/config.service';

import {configurationWith} from '../../../../../test/fixtures/configuration.fixture';
import {EnableBankingClientError} from '../sync/enable-banking.client';
import {AspspCatalogService} from './aspsp-catalog.service';

const CATALOG = [{name: 'Example Bank', country: 'XX', maximumConsentValiditySeconds: 86_400}];

function createAspspCatalogService({
	configurationService = configurationWith({BANKING_INTEGRATION_ENABLED: true}),
	enableBankingClient = {getAspsps: jest.fn().mockResolvedValue(CATALOG)},
	redis = {get: jest.fn().mockResolvedValue(null), set: jest.fn().mockResolvedValue('OK')},
}: {configurationService?: ConfigurationService; enableBankingClient?: unknown; redis?: unknown} = {}) {
	return new AspspCatalogService(configurationService, enableBankingClient as never, redis as never);
}

describe('AspspCatalogService', () => {
	it('refuses the bank list without contacting the provider when the integration is disabled', async () => {
		const enableBankingClient = {getAspsps: jest.fn()};
		const service = createAspspCatalogService({
			configurationService: configurationWith({BANKING_INTEGRATION_ENABLED: false}),
			enableBankingClient,
		});

		await expect(service.findSupportedAspsps()).rejects.toMatchObject({status: 503, code: 'bank_sync_unavailable'});
		expect(enableBankingClient.getAspsps).not.toHaveBeenCalled();
	});

	it('serves the cached country catalog and fills the cache on a miss', async () => {
		const enableBankingClient = {getAspsps: jest.fn().mockResolvedValue(CATALOG)};
		const redis = {
			get: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(JSON.stringify(CATALOG)),
			set: jest.fn().mockResolvedValue('OK'),
		};
		const service = createAspspCatalogService({enableBankingClient, redis});
		const signal = new AbortController().signal;

		await expect(service.getAspsps('XX', signal)).resolves.toEqual(CATALOG);
		await expect(service.getAspsps('XX', signal)).resolves.toEqual(CATALOG);

		expect(enableBankingClient.getAspsps).toHaveBeenCalledTimes(1);
		expect(enableBankingClient.getAspsps).toHaveBeenCalledWith('XX', signal);
		expect(redis.set).toHaveBeenCalledWith('banking:aspsp-catalog:XX', JSON.stringify(CATALOG), 'EX', 3600);
	});

	it('falls back to the provider when the cache is unavailable', async () => {
		const service = createAspspCatalogService({
			redis: {
				get: jest.fn().mockRejectedValue(new Error('redis down')),
				set: jest.fn().mockRejectedValue(new Error('redis down')),
			},
		});

		await expect(service.getAspsps('XX')).resolves.toEqual(CATALOG);
	});

	it('answers a provider failure with the bank-list-unavailable error and logs its code or class, status and a valid country, not provider text', async () => {
		const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
		const service = createAspspCatalogService({
			enableBankingClient: {
				getAspsps: jest
					.fn()
					.mockRejectedValue(new EnableBankingClientError('Refused for user@example.com', 503)),
			},
		});

		await expect(service.getAspsps('XX')).rejects.toMatchObject({status: 502, code: 'banks_unavailable'});
		expect(warn).toHaveBeenCalledWith('Bank catalog request for XX failed: provider_failed HTTP 503');
		await expect(service.getAspsps('X\n')).rejects.toMatchObject({status: 502, code: 'banks_unavailable'});
		expect(warn).toHaveBeenLastCalledWith('Bank catalog request failed: provider_failed HTTP 503');

		const wispCode = createAspspCatalogService({
			enableBankingClient: {
				getAspsps: jest.fn().mockRejectedValue(new EnableBankingClientError('invalid_provider_response', 429)),
			},
		});
		await expect(wispCode.getAspsps('XX')).rejects.toMatchObject({status: 502, code: 'banks_unavailable'});
		expect(warn).toHaveBeenLastCalledWith('Bank catalog request for XX failed: invalid_provider_response HTTP 429');

		const providerCode = createAspspCatalogService({
			enableBankingClient: {
				getAspsps: jest.fn().mockRejectedValue(new EnableBankingClientError('ASPSP_ERROR', 503)),
			},
		});
		await expect(providerCode.getAspsps('XX')).rejects.toMatchObject({status: 502, code: 'banks_unavailable'});
		expect(warn).toHaveBeenLastCalledWith('Bank catalog request for XX failed: ASPSP_ERROR HTTP 503');
		warn.mockRestore();
	});

	it('logs a bank list request the caller cancelled as cancelled', async () => {
		const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
		const controller = new AbortController();
		controller.abort();
		const service = createAspspCatalogService({
			enableBankingClient: {
				getAspsps: jest
					.fn()
					.mockRejectedValue(new EnableBankingClientError('provider_response_unreadable', 429)),
			},
		});

		await expect(service.getAspsps('XX', controller.signal)).rejects.toMatchObject({
			status: 502,
			code: 'banks_unavailable',
		});
		expect(warn).toHaveBeenCalledWith('Bank catalog request for XX failed: cancelled HTTP 429');
		warn.mockRestore();
	});
});

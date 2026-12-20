import {Logger} from '@nestjs/common';

import {
	BANKING_INTEGRATION_OFF,
	BANKING_SUPPORTED_BANKS_UNAVAILABLE,
} from '../api/constants/banking-messages.constants';
import {AspspCatalogService} from './aspsp-catalog.service';
import {EnableBankingClientError} from './enable-banking.client';

const CATALOG = [{name: 'Example Bank', country: 'XX', maximumConsentValiditySeconds: 86_400}];

function createAspspCatalogService({
	configurationService = {get: jest.fn(() => true)},
	enableBankingClient = {getAspsps: jest.fn().mockResolvedValue(CATALOG)},
	redis = {get: jest.fn().mockResolvedValue(null), set: jest.fn().mockResolvedValue('OK')},
}: Partial<Record<'configurationService' | 'enableBankingClient' | 'redis', unknown>> = {}) {
	return new AspspCatalogService(configurationService as never, enableBankingClient as never, redis as never);
}

describe('AspspCatalogService', () => {
	it('refuses the bank list without contacting the provider when the integration is disabled', async () => {
		const enableBankingClient = {getAspsps: jest.fn()};
		const service = createAspspCatalogService({
			configurationService: {
				get: jest.fn((key: string) => (key === 'BANKING_INTEGRATION_ENABLED' ? false : undefined)),
			},
			enableBankingClient,
		});

		await expect(service.findSupportedAspsps()).rejects.toThrow(BANKING_INTEGRATION_OFF);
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

		await expect(service.getAspsps('XX')).rejects.toThrow(BANKING_SUPPORTED_BANKS_UNAVAILABLE);
		expect(warn).toHaveBeenCalledWith('Bank catalog request for XX failed: provider_failed HTTP 503');
		await expect(service.getAspsps('X\n')).rejects.toThrow(BANKING_SUPPORTED_BANKS_UNAVAILABLE);
		expect(warn).toHaveBeenLastCalledWith('Bank catalog request failed: provider_failed HTTP 503');

		const wispCode = createAspspCatalogService({
			enableBankingClient: {
				getAspsps: jest.fn().mockRejectedValue(new EnableBankingClientError('invalid_provider_response', 429)),
			},
		});
		await expect(wispCode.getAspsps('XX')).rejects.toThrow(BANKING_SUPPORTED_BANKS_UNAVAILABLE);
		expect(warn).toHaveBeenLastCalledWith('Bank catalog request for XX failed: invalid_provider_response HTTP 429');

		const providerCode = createAspspCatalogService({
			enableBankingClient: {
				getAspsps: jest.fn().mockRejectedValue(new EnableBankingClientError('ASPSP_ERROR', 503)),
			},
		});
		await expect(providerCode.getAspsps('XX')).rejects.toThrow(BANKING_SUPPORTED_BANKS_UNAVAILABLE);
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

		await expect(service.getAspsps('XX', controller.signal)).rejects.toThrow(BANKING_SUPPORTED_BANKS_UNAVAILABLE);
		expect(warn).toHaveBeenCalledWith('Bank catalog request for XX failed: cancelled HTTP 429');
		warn.mockRestore();
	});
});

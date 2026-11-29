import {Request} from 'express';
import * as geoip from 'fast-geoip';
import Redis from 'ioredis';

import {ConfigurationService} from '@core/config/config.service';
import {PersonalAccessTokenService} from '@core/personal-access-token/personal-access-token.service';

import {AuthenticatedSession} from './authenticated-session.interface';
import {SessionService} from './session.service';

jest.mock('fast-geoip', () => ({lookup: jest.fn()}));
const lookup = jest.mocked(geoip.lookup);

const PUBLIC_IP = '8.8.8.8';
type GeoData = Awaited<ReturnType<typeof geoip.lookup>>;

function buildService() {
	const config = {
		get: (key: string) => ({SESSION_REDIS_KEY: 'wisp:session', SESSION_EXPIRATION: '7d'})[key],
	} as unknown as ConfigurationService;
	return new SessionService({} as Redis, config, {} as PersonalAccessTokenService);
}

async function locationFor(ip: string | undefined) {
	const session = {passport: {user: 'account-1'}} as AuthenticatedSession;
	const request = {session, ip, headers: {'user-agent': 'Mozilla/5.0'}} as unknown as Request;
	await buildService().initializeSessionMetadata(request);
	return session.metadata!.location;
}

describe('SessionService session location', () => {
	beforeEach(() => lookup.mockReset());

	it.each<[string, GeoData, string]>([
		['city and country', {city: 'Amsterdam', region: 'NH', country: 'NL'} as GeoData, 'Amsterdam, NL'],
		['region and country', {city: '', region: 'NH', country: 'NL'} as GeoData, 'NH, NL'],
		['country only', {city: '', region: '', country: 'NL'} as GeoData, 'NL'],
		['an address the database cannot place', null, ''],
		['a lookup with no parts', {city: '', region: '', country: ''} as GeoData, ''],
	])('stores the place for %s', async (_case, geoData, expected) => {
		lookup.mockResolvedValue(geoData);
		await expect(locationFor(PUBLIC_IP)).resolves.toBe(expected);
	});

	it('stores an empty place when the lookup fails or the request has no address', async () => {
		lookup.mockRejectedValue(new Error('Synthetic lookup failure'));
		await expect(locationFor(PUBLIC_IP)).resolves.toBe('');
		await expect(locationFor(undefined)).resolves.toBe('');
	});
});

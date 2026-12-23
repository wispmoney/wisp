import {Injectable, Logger} from '@nestjs/common';

import {ConfigurationService} from '@core/config/config.service';
import {safeErrorName} from '@core/errors/safe-error-name';

import {SVG_RENDER_SIZE} from './merchant-svg';

const API_URL = 'https://api.logo.dev/v2/brands/logo';
const TIMEOUT_MS = 8000;
const DOWNLOAD_SIZE = '256';
const DAY_MS = 24 * 60 * 60 * 1000;
// logo.dev: free credits renew monthly.
const OUT_OF_CREDITS_RETRY_MS = 7 * DAY_MS;

// logo.dev: always enlarges the download to the requested size, and charges nothing while it is still indexing a
// domain or out of the month's free credits.
export type LogoDevResult =
	{status: 'found'; url: string; size: number} | {status: 'none'} | {status: 'later'; retryAfterMs: number};

@Injectable()
export class LogoDevClient {
	private readonly logger = new Logger(LogoDevClient.name);

	constructor(private readonly configurationService: ConfigurationService) {}

	async findLogo(domain: string): Promise<LogoDevResult> {
		const key = this.configurationService.get('LOGO_DEV_SECRET_KEY');
		if (!key) return {status: 'none'};
		try {
			const response = await fetch(`${API_URL}?domain=${encodeURIComponent(domain)}`, {
				headers: {Authorization: `Bearer ${key}`, Accept: 'application/json'},
				redirect: 'error',
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
			if (response.status === 401 || response.status === 403)
				this.logger.warn(`logo.dev refused the secret key: HTTP ${response.status}`);
			if (response.status !== 200) {
				await response.body?.cancel();
				return toLogoDevResult(response.status, null);
			}
			return toLogoDevResult(200, await response.json());
		} catch (error) {
			this.logger.warn(`logo.dev lookup failed: ${safeErrorName(error)}`);
			return {status: 'later', retryAfterMs: DAY_MS};
		}
	}
}

type LogoResponse = {
	data?: {url?: unknown; source?: {width?: unknown; height?: unknown; is_vector?: unknown}};
};

export function toLogoDevResult(status: number, body: unknown): LogoDevResult {
	if (status === 404) return {status: 'none'};
	if (status === 402) return {status: 'later', retryAfterMs: OUT_OF_CREDITS_RETRY_MS};
	if (status !== 200) return {status: 'later', retryAfterMs: DAY_MS};
	const {url, source} = (body as LogoResponse | null)?.data ?? {};
	if (typeof url !== 'string' || !source) return {status: 'none'};
	const {width, height, is_vector: vector} = source;
	const size = vector === true ? SVG_RENDER_SIZE : Math.min(Number(width) || 0, Number(height) || 0);
	let download: URL;
	try {
		download = new URL(url);
	} catch {
		return {status: 'none'};
	}
	download.searchParams.set('format', 'png');
	download.searchParams.set('size', DOWNLOAD_SIZE);
	return {status: 'found', url: download.href, size};
}

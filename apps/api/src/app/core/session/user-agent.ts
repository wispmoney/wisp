import {UAParser} from 'ua-parser-js';

import {UNKNOWN} from './session-response.dto';

export function describeUserAgent(userAgent: string | undefined) {
	if (!userAgent) return {name: UNKNOWN, deviceType: UNKNOWN, browserType: UNKNOWN};

	const {browser, os, device} = new UAParser(userAgent).getResult();
	const deviceType = device.type ?? 'desktop';
	const system = [os.name, os.name && os.version].filter(Boolean).join(' ');
	const name =
		[browser.name, system].filter(Boolean).join(' on ') || deviceType.charAt(0).toUpperCase() + deviceType.slice(1);

	return {name, deviceType, browserType: browser.name ?? UNKNOWN};
}

export function knownBrowserName(userAgent: string | undefined): string | null {
	const {name, browserType} = describeUserAgent(userAgent);
	return browserType === UNKNOWN ? null : name;
}

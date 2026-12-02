/** The Core Web Vitals the web app measures on each page load. */
export const WEB_VITAL_METRICS = ['LCP', 'INP', 'CLS', 'TTFB'] as const;
export type WebVitalMetric = (typeof WEB_VITAL_METRICS)[number];

/** Longest route template a speed report may name, in characters. */
export const WEB_VITALS_ROUTE_MAX_LENGTH = 200;

/** A route parameter as the web app's router names it (`$accountId`), or a fixed lowercase path word. */
const KEPT_ROUTE_SEGMENT = /^(\$[A-Za-z]+|[a-z]+(-[a-z]+)*)$/;

/**
 * The route template of a page path, as speed samples and error events name pages: the query and fragment dropped, and
 * every segment that is not a router parameter or a fixed lowercase word (an id, a month, a key) replaced by `$id`, so
 * no stored route names an account's data.
 */
export function routeTemplate(path: string): string {
	const segments = path
		.split(/[?#]/, 1)[0]
		.split('/')
		.filter((segment) => segment !== '')
		.map((segment) => (KEPT_ROUTE_SEGMENT.test(segment) ? segment : '$id'));
	return `/${segments.join('/')}`;
}

/** One measurement: milliseconds for LCP, INP and TTFB; the unitless layout shift score for CLS. */
export type WebVitalSample = {
	metric: WebVitalMetric;
	value: number;
};

/**
 * `POST /web-vitals` body, from a signed-in session; answered 204. `route` is the page's route template
 * (`/accounts/$accountId`), stored through {@link routeTemplate}.
 */
export type WebVitalsReport = {
	route: string;
	/** At most one per metric. */
	samples: WebVitalSample[];
};

/** The 75th percentile of one metric on one route. */
export type OperatorWebVital = {
	route: string;
	metric: WebVitalMetric;
	p75: number;
	samples: number;
};

/** `GET /operator/web-vitals`: real-user speed over the last 28 days, by route and metric. */
export type OperatorWebVitals = {
	/** The first and last day counted, `YYYY-MM-DD` in Amsterdam time. */
	from: string;
	to: string;
	/** By route, then metric in {@link WEB_VITAL_METRICS} order. */
	vitals: OperatorWebVital[];
};

/** `GET /error-tracking`, open without a login: where the web app sends its errors, or `null` to send none. */
export type ErrorTrackingConfig = {
	dsn: string | null;
};

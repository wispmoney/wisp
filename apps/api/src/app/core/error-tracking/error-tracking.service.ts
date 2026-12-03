import {Injectable, OnApplicationShutdown, OnModuleInit} from '@nestjs/common';
import * as Sentry from '@sentry/node';
import {Request} from 'express';

import {ConfigurationService} from '@core/config/config.service';

import {scrubErrorEvent} from './error-event-scrub';

/** Sends the API's unexpected errors to the error tracker; without `BUGSINK_DSN` nothing starts and nothing is sent. */
@Injectable()
export class ErrorTrackingService implements OnModuleInit, OnApplicationShutdown {
	private client: Sentry.NodeClient | undefined;

	constructor(private readonly config: ConfigurationService) {}

	onModuleInit() {
		const dsn = this.config.get('BUGSINK_DSN');
		if (!dsn) return;
		// Without the default integrations the SDK adds no request data, console or HTTP breadcrumbs, source lines or
		// tracing; these only capture errors and their causes.
		this.client = Sentry.initWithoutDefaultIntegrations({
			dsn,
			release: this.config.get('IMAGE_REVISION'),
			dataCollection: {
				userInfo: false,
				cookies: false,
				httpHeaders: false,
				httpBodies: [],
				urlQueryParams: false,
				databaseQueryData: false,
				queues: false,
				stackFrameVariables: false,
				frameContextLines: 0,
				genAI: {inputs: false, outputs: false},
				mcp: {inputs: false, outputs: false},
			},
			maxBreadcrumbs: 0,
			integrations: [
				Sentry.eventFiltersIntegration(),
				Sentry.functionToStringIntegration(),
				Sentry.linkedErrorsIntegration(),
				Sentry.dedupeIntegration(),
				Sentry.onUncaughtExceptionIntegration(),
				Sentry.onUnhandledRejectionIntegration(),
			],
			beforeBreadcrumb: () => null,
			beforeSend: scrubErrorEvent,
		});
	}

	async onApplicationShutdown() {
		await this.client?.close(2000);
	}

	/** An error a request failed with; the event names the route template, never the URL. */
	reportRequestError(exception: unknown, request: Request) {
		if (!this.client) return;
		const route = (request.route as {path?: unknown} | undefined)?.path;
		Sentry.withScope((scope) => {
			scope.setTransactionName(`${request.method} ${typeof route === 'string' ? route : 'unmatched route'}`);
			Sentry.captureException(exception);
		});
	}
}

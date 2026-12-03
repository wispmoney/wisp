import {CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor} from '@nestjs/common';
import {Request} from 'express';
import {Observable, from, switchMap} from 'rxjs';
import {DataSource} from 'typeorm';

import {AuthenticatedSession} from '@core/session/authenticated-session.interface';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';

import {recordVisit} from './account-counts';
import {Account} from './account.entity';

/**
 * Stores the day a signed-in session used the app, for the account counts. Personal access tokens (MCP, scripts) are
 * not visits. The account is read fresh for every request, so a day already stored costs nothing more.
 */
@Injectable()
export class AccountVisitInterceptor implements NestInterceptor {
	private readonly logger = new Logger(AccountVisitInterceptor.name);

	constructor(
		private readonly dataSource: DataSource,
		private readonly clock: Clock,
	) {}

	intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
		if (context.getType() !== 'http') return next.handle();
		const request = context.switchToHttp().getRequest<Request>();
		const account = request.user as Account | undefined;
		const session = request.session as AuthenticatedSession | undefined;
		if (!account || !session?.passport?.user || session.passport.user !== account.id) return next.handle();

		const today = dateInAppTimeZone(this.clock.now());
		if (account.lastVisitOn === today) return next.handle();
		return from(this.record(account.id, today)).pipe(switchMap(() => next.handle()));
	}

	private async record(accountId: string, today: string): Promise<void> {
		try {
			await recordVisit(this.dataSource.manager, accountId, today);
		} catch {
			this.logger.warn('Failed to record a visit for the account counts.');
		}
	}
}

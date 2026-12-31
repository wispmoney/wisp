import {CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor} from '@nestjs/common';
import {Request} from 'express';
import {Observable, concatMap, from, switchMap} from 'rxjs';
import {DataSource} from 'typeorm';

import {AuthenticatedSession} from '@core/session/authenticated-session.interface';
import {dateInAppTimeZone} from '@core/time/app-time-zone';
import {Clock} from '@core/time/clock';

import {recordVisit} from './account-counts';
import {Account} from './account.entity';
import {isDemoUseDue, recordDemoUse} from './demo-account';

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
		const before = visitorOf(request);
		return from(this.record(before)).pipe(
			switchMap(() => next.handle()),
			concatMap(async (answer: unknown) => {
				const after = visitorOf(request);
				if (after?.id !== before?.id) await this.record(after);
				return answer;
			}),
		);
	}

	private async record(visitor: Account | undefined): Promise<void> {
		if (!visitor) return;
		const now = this.clock.now();
		const today = dateInAppTimeZone(now);
		try {
			if (isDemoUseDue(visitor, now)) await recordDemoUse(this.dataSource.manager, visitor.id, now);
			if (visitor.lastVisitOn !== today) await recordVisit(this.dataSource.manager, visitor.id, today);
		} catch {
			this.logger.warn('Failed to record a visit.');
		}
	}
}

function visitorOf(request: Request): Account | undefined {
	const account = request.user as Account | undefined;
	const session = request.session as AuthenticatedSession | undefined;
	return account && session?.passport?.user === account.id ? account : undefined;
}

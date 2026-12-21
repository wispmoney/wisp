import {CallHandler, ExecutionContext, Injectable, NestInterceptor} from '@nestjs/common';
import {Request} from 'express';
import {Observable, mergeMap} from 'rxjs';
import {DataSource} from 'typeorm';

import {Account} from '@modules/account/account.entity';

import {settleTotalsCurrency} from '../amount-conversion/reporting-currency';

// apps/api/docs/reporting-currency.md, "Changing the currency": a response whose currency changed during the request carries `baseCurrency: null`.
@Injectable()
export class TotalsCurrencyInterceptor implements NestInterceptor {
	constructor(private readonly dataSource: DataSource) {}

	intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
		const owner = context.switchToHttp().getRequest<Request & {user?: Account}>().user;
		return next
			.handle()
			.pipe(mergeMap((body) => (owner ? settleTotalsCurrency(this.dataSource.manager, owner, body) : [body])));
	}
}

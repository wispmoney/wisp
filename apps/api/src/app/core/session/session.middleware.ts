import {Injectable, NestMiddleware} from '@nestjs/common';
import {NextFunction, Request, Response} from 'express';

import {SessionService} from '@core/session/session.service';

@Injectable()
export class SessionMiddleware implements NestMiddleware {
	constructor(private readonly sessionService: SessionService) {}

	/** Runs before Passport reads the session, so a stale session never signs the request in. */
	endStaleSession(req: Request, _res: Response, next: NextFunction): void {
		if (!req.session) return next();
		this.sessionService.endIfStale(req).then(() => next(), next);
	}

	use(req: Request, _res: Response, next: NextFunction): void {
		if (!req.session) return next();
		this.sessionService.updateLastSeen(req.session);
		next();
	}
}

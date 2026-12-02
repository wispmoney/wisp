import {Injectable} from '@nestjs/common';

/** The current instant, injectable so E2E specs can set the day that counting rules compare against. */
@Injectable()
export class Clock {
	now(): Date {
		return new Date();
	}
}

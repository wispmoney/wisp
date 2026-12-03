import {
	BadRequestException,
	ForbiddenException,
	ServiceUnavailableException,
	UnauthorizedException,
} from '@nestjs/common';
import type {CodedErrorResponse} from '@wisp/contracts';

const EXCEPTIONS = {
	400: BadRequestException,
	401: UnauthorizedException,
	403: ForbiddenException,
	503: ServiceUnavailableException,
} as const;

const ERRORS: Record<CodedStatus, string> = {
	400: 'Bad Request',
	401: 'Unauthorized',
	403: 'Forbidden',
	503: 'Service Unavailable',
};

export type CodedStatus = keyof typeof EXCEPTIONS;

export function codedErrorBody<Code extends string>(
	status: CodedStatus,
	code: Code,
	message: string,
): CodedErrorResponse<Code> {
	return {statusCode: status, error: ERRORS[status], message, code};
}

/** The Nest exception for `status` with a coded body; clients branch on `code`. */
export function codedException<Status extends CodedStatus, Code extends string>(
	status: Status,
	code: Code,
	message: string,
): InstanceType<(typeof EXCEPTIONS)[Status]> {
	return new EXCEPTIONS[status](codedErrorBody(status, code, message)) as InstanceType<(typeof EXCEPTIONS)[Status]>;
}

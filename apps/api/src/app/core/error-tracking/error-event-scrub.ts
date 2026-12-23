import type {ErrorEvent, EventHint, Exception, StackFrame} from '@sentry/node';
import {errorEventTitle} from '@wisp/contracts';
import {basename} from 'node:path';

const SOURCE_FILE = /^(\/|node:)/;

// Bugsink: keeps events after the request, and their tags after the events.
export function scrubErrorEvent(event: ErrorEvent, {originalException}: EventHint): ErrorEvent {
	return {
		type: event.type,
		event_id: event.event_id,
		timestamp: event.timestamp,
		platform: event.platform,
		level: event.level,
		release: event.release,
		environment: event.environment,
		sdk: event.sdk,
		transaction: event.transaction,
		fingerprint: event.fingerprint,
		server_name: 'api',
		...(event.exception?.values && {
			exception: {
				values: event.exception.values.map((exception) => scrubException(exception, originalException)),
			},
		}),
		...(event.contexts?.runtime && {contexts: {runtime: event.contexts.runtime}}),
	};
}

function scrubException({type, value: message, module, mechanism, stacktrace}: Exception, thrown: unknown): Exception {
	const frames = stacktrace?.frames?.filter((frame) => isCodeFrame(frame, message));
	const isCause = mechanism?.parent_id !== undefined;
	return {
		type,
		value: errorEventTitle(isCause ? undefined : thrown, placeOf(frames)),
		module,
		...(mechanism && {
			mechanism: {
				type: mechanism.type,
				handled: mechanism.handled,
				source: mechanism.source,
				exception_id: mechanism.exception_id,
				parent_id: mechanism.parent_id,
			},
		}),
		...(frames && {stacktrace: {frames: frames.map(scrubFrame)}}),
	};
}

function placeOf(frames: StackFrame[] = []): string | undefined {
	const frame = frames.filter(({in_app}) => in_app).at(-1) ?? frames.at(-1);
	return frame?.filename && `at ${frame.function ?? '?'} (${basename(frame.filename)})`;
}

// Sentry: reads the later lines of a message that spans several as stack frames.
function isCodeFrame({filename = '', lineno}: StackFrame, message = ''): boolean {
	return lineno !== undefined && SOURCE_FILE.test(filename) && !message.includes(filename);
}

function scrubFrame({filename, abs_path, module, function: name, lineno, colno, in_app}: StackFrame): StackFrame {
	return {filename, abs_path, module, function: name, lineno, colno, in_app};
}

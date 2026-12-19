import type {ErrorEvent, Exception, StackFrame} from '@sentry/node';

// Bugsink: keeps events after the request, and their tags after the events.
export function scrubErrorEvent(event: ErrorEvent): ErrorEvent {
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
		...(event.exception?.values && {exception: {values: event.exception.values.map(scrubException)}}),
		...(event.contexts?.runtime && {contexts: {runtime: event.contexts.runtime}}),
	};
}

function scrubException({type, value, module, mechanism, stacktrace}: Exception): Exception {
	return {
		type,
		value,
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
		...(stacktrace?.frames && {stacktrace: {frames: stacktrace.frames.map(scrubFrame)}}),
	};
}

function scrubFrame({filename, abs_path, module, function: name, lineno, colno, in_app}: StackFrame): StackFrame {
	return {filename, abs_path, module, function: name, lineno, colno, in_app};
}

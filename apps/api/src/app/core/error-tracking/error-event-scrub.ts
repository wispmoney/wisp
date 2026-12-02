import type {ErrorEvent, Exception, StackFrame} from '@sentry/node';

/**
 * What an error event may keep: the error's type and message, where in the code it happened, the route template, the
 * release and the runtime. Everything else is dropped, whatever an SDK or integration added: the request with its URL,
 * query, headers, cookies and body, the user and their address, the host name, tags, extra data, breadcrumbs, local
 * variables and source lines. Events outlive the request in Bugsink, and its tags outlive the events.
 */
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

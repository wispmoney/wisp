import type {Breadcrumb, ErrorEvent, Exception, StackFrame} from '@sentry/browser';
import {routeTemplate} from '@wisp/contracts';

/**
 * What an error event may keep: the error's type and message, where in the code it happened (with the debug ids that
 * match it to its source map), the route template, the release and the route templates navigated through. Everything
 * else is dropped, whatever the SDK or an integration added: the page address with its query, the request with its
 * headers and cookies, the user, tags, extra data and every other breadcrumb.
 */
export function scrubErrorEvent(event: ErrorEvent): ErrorEvent {
  const breadcrumbs = event.breadcrumbs?.flatMap((breadcrumb) => scrubBreadcrumb(breadcrumb) ?? []);
  return {
    type: event.type,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    release: event.release,
    environment: event.environment,
    sdk: event.sdk,
    ...(event.transaction && {transaction: routeTemplate(event.transaction)}),
    fingerprint: event.fingerprint,
    debug_meta: event.debug_meta,
    ...(event.exception?.values && {
      exception: {values: event.exception.values.map(scrubException)},
    }),
    ...(breadcrumbs?.length && {breadcrumbs}),
  };
}

/** Keeps only navigations, as their route templates. */
export function scrubBreadcrumb({category, timestamp, data}: Breadcrumb): Breadcrumb | null {
  if (category !== 'navigation') return null;
  const path = (value: unknown) => routeTemplate(typeof value === 'string' ? value : '');
  return {category, timestamp, data: {from: path(data?.from), to: path(data?.to)}};
}

function scrubException({type, value, mechanism, stacktrace}: Exception): Exception {
  return {
    type,
    value,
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

function scrubFrame({
  filename,
  abs_path,
  function: name,
  lineno,
  colno,
  in_app,
}: StackFrame): StackFrame {
  return {
    filename: filename && scriptAddress(filename),
    abs_path: abs_path && scriptAddress(abs_path),
    function: name,
    lineno,
    colno,
    in_app,
  };
}

/**
 * A frame's script without its query or fragment. Code that runs from the page itself (an inline handler) is named by
 * the page's address, which becomes its route template.
 */
function scriptAddress(address: string): string {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return address;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return address;
  const path = url.pathname.endsWith('.js') ? url.pathname : routeTemplate(url.pathname);
  return url.origin + path;
}

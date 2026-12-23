import type {Breadcrumb, ErrorEvent, EventHint, Exception, StackFrame} from '@sentry/browser';
import {errorEventTitle, routeTemplate} from '@wisp/contracts';

const SCRIPT_ADDRESS = /^[a-z-]+:\/\//;

// apps/web/docs/env-boundaries.md, "Production image": error reports keep only route templates.
export function scrubErrorEvent(event: ErrorEvent, {originalException}: EventHint): ErrorEvent {
  const route = event.transaction && routeTemplate(event.transaction);
  const title = errorEventTitle(originalException, route && `on ${route}`);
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
    ...(route && {transaction: route}),
    fingerprint: event.fingerprint,
    debug_meta: event.debug_meta,
    ...(event.exception?.values && {
      exception: {
        values: event.exception.values.map((exception) => scrubException(exception, title)),
      },
    }),
    ...(breadcrumbs?.length && {breadcrumbs}),
  };
}

export function scrubBreadcrumb({category, timestamp, data}: Breadcrumb): Breadcrumb | null {
  if (category !== 'navigation') return null;
  const path = (value: unknown) => routeTemplate(typeof value === 'string' ? value : '');
  return {category, timestamp, data: {from: path(data?.from), to: path(data?.to)}};
}

function scrubException(
  {type, value: message, mechanism, stacktrace}: Exception,
  title?: string,
): Exception {
  const isCause = mechanism?.parent_id !== undefined;
  return {
    type,
    value: isCause ? undefined : title,
    ...(mechanism && {
      mechanism: {
        type: mechanism.type,
        handled: mechanism.handled,
        source: mechanism.source,
        exception_id: mechanism.exception_id,
        parent_id: mechanism.parent_id,
      },
    }),
    ...(stacktrace?.frames && {
      stacktrace: {
        frames: stacktrace.frames.filter((frame) => isCodeFrame(frame, message)).map(scrubFrame),
      },
    }),
  };
}

// Sentry: reads the later lines of a message that spans several as stack frames.
function isCodeFrame({filename = '', lineno}: StackFrame, message = ''): boolean {
  return lineno !== undefined && SCRIPT_ADDRESS.test(filename) && !message.includes(filename);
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

// Chrome: names the page's address as the file of code that runs from the page itself, such as an inline handler.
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

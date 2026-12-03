import {onlineManager} from '@tanstack/react-query';
import type {TwoFactorErrorCode} from '@wisp/contracts';
import {toast} from 'sonner';

import {formatRetryAfter, parseRetryAfter} from './retry-after';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfterSeconds?: number,
    public code?: string,
  ) {
    super(message);
  }

  toasted = false;

  /** The error reply's JSON body, when it had one: routes with typed refusals carry more than a message. */
  body: unknown = undefined;
}

export class NetworkError extends HttpError {
  constructor() {
    super(0, "Can't reach Wisp. Try again when the connection returns.");
  }
}

/** The session is gone (401); handled app-wide by sending the user to /login. */
export class SessionExpiredError extends HttpError {}

/** The tab signed out or in while the request was open; its reply belongs to another session. */
export class SessionChangedError extends Error {}

/** The API refused the request until the email is verified; handled app-wide via /verify-email. */
export class EmailNotVerifiedError extends HttpError {}

export const isAuthError = (error: unknown) =>
  error instanceof SessionExpiredError || error instanceof EmailNotVerifiedError;

/** Whether the api wrapper already toasted this failure, so the call site must not add its own. */
export const wasToasted = (error: unknown) => error instanceof HttpError && error.toasted;

/** Tells the owner about a rate limit, with the server's wait, and marks the error as told. */
export function reportRateLimit<E extends HttpError>(error: E): E {
  toast.error('Too many requests', {
    description: formatRetryAfter(error.retryAfterSeconds),
    id: 'rate-limit-exceeded',
  });
  return toasted(error);
}

function toasted<E extends HttpError>(error: E): E {
  error.toasted = true;
  return error;
}

/** Message the API's auth guard sends with a 403 for accounts that have not verified their email. */
const EMAIL_NOT_VERIFIED_MESSAGE = 'Email not verified.';

/** Message the API sends with a 401 when a signed-in account's password confirmation is wrong. */
export const INVALID_PASSWORD_MESSAGE = 'Invalid password.';

const TWO_FACTOR_ERROR_CODES: readonly TwoFactorErrorCode[] = [
  'two_factor_required',
  'two_factor_invalid',
];

export const isTwoFactorErrorCode = (code: unknown): code is TwoFactorErrorCode =>
  TWO_FACTOR_ERROR_CODES.includes(code as TwoFactorErrorCode);

const API_BASE_URL = import.meta.env.VITE_API_URL;

let sessionEpoch = 0;
let sessionController = new AbortController();
let signedOut = false;

/** Whether this tab has signed out and not signed in since, so a 401 is expected rather than news. */
export const isSignedOut = () => signedOut;

/** Records a session this tab found by itself, such as one another tab signed in, so its end is news again. */
export const markSignedIn = () => {
  signedOut = false;
};

export const getSessionSignal = () => sessionController.signal;

const PENDING_LOGOUT_KEY = 'wisp-pending-logout';
let logoutRequest: Promise<void> | undefined;
let unpersistedLogout = false;

let pageLeft = false;

/**
 * The browser froze this page in its back-forward cache. If it is restored, it reloads, and until then the session's
 * cookie may belong to another account, so it sends nothing, drops replies to what it sent, and leaves the data all
 * tabs share alone.
 */
export function leavePage() {
  pageLeft = true;
  changeSession();
}

export const hasLeftPage = () => pageLeft;

/**
 * A logout this browser refused to save lives only in this page. The page signed out when it began, so a restored
 * page holding one is kept instead of reloaded, and finishes the logout before any other request.
 */
export function keepRestoredPageForLogout() {
  if (!unpersistedLogout) return false;
  pageLeft = false;
  return true;
}

function hasPendingLogout() {
  try {
    return unpersistedLogout || localStorage.getItem(PENDING_LOGOUT_KEY) === 'true';
  } catch {
    return unpersistedLogout;
  }
}

/** Only logout is completed after reconnection. User changes are never queued or replayed. */
export async function completePendingLogout() {
  if (pageLeft || !hasPendingLogout()) return;
  if (logoutRequest) return logoutRequest;
  logoutRequest = (async () => {
    await navigator.locks.request('wisp-logout', async () => {
      // Another tab may have completed the logout while this tab waited for the lock.
      if (pageLeft || !hasPendingLogout()) return;
      if (!onlineManager.isOnline()) throw new NetworkError();
      const response = await fetch(`${API_BASE_URL}/auth/logout`, {
        method: 'POST',
        credentials: 'include',
        signal: AbortSignal.timeout(15000),
      }).catch(() => {
        onlineManager.setOnline(false);
        throw new NetworkError();
      });
      if (!response.ok && response.status !== 401) {
        throw new HttpError(response.status, 'Wisp could not confirm the logout.');
      }
      try {
        localStorage.removeItem(PENDING_LOGOUT_KEY);
      } catch {
        /* Storage may be disabled; the marker was then never stored. */
      }
      unpersistedLogout = false;
    });
  })();
  try {
    await logoutRequest;
  } finally {
    logoutRequest = undefined;
  }
}

export function beginLogout() {
  changeSession();
  // Keep this signal cancelled until signOut/signIn establishes the next session.
  sessionController.abort();
  try {
    localStorage.setItem(PENDING_LOGOUT_KEY, 'true');
  } catch {
    unpersistedLogout = true;
    toast.warning('Keep Wisp open until logout is confirmed', {
      description: "This browser didn't let Wisp save the unfinished logout.",
    });
  }
}

/**
 * Starts a new session in this tab. Responses to requests started before this call are discarded,
 * so a late reply can neither restore a signed-out account nor sign out the next one.
 * `signedIn` records whether the new session has an account; logout intent leaves it as it was.
 */
export function changeSession(signedIn?: boolean) {
  if (signedIn !== undefined) signedOut = !signedIn;
  sessionEpoch++;
  sessionController.abort();
  sessionController = new AbortController();
}

function assertSameSession(epoch: number) {
  if (epoch !== sessionEpoch) throw new SessionChangedError('Session changed');
}

type RequestOptions = RequestInit & {
  parseJson?: boolean;
  /**
   * A 401 is an answer the caller handles, such as a wrong password, rather than an ended session.
   * It is then thrown as a plain HttpError, without the session-expired toast and sign-out.
   * A message limits this to a 401 with that message; any other 401 is an ended session.
   */
  expectUnauthorized?: boolean | string;
  /**
   * A write the user did not start: offline, a lost connection, an ended session or a rate limit throws without a
   * toast.
   */
  quiet?: boolean;
};
type WriteOptions = Omit<RequestOptions, 'body'>;

function request(resource: string, init?: RequestOptions & {parseJson: false}): Promise<Response>;
function request<T = unknown>(resource: string, init?: RequestOptions): Promise<T>;
async function request<T = unknown>(
  resource: string,
  init?: RequestOptions,
): Promise<T | Response> {
  if (pageLeft) throw new SessionChangedError('Page left');
  init?.signal?.throwIfAborted();
  await completePendingLogout();
  if (pageLeft) throw new SessionChangedError('Page left');
  init?.signal?.throwIfAborted();
  const url = API_BASE_URL + resource;
  // A multipart body sets its own content type with the boundary.
  const headers =
    init?.body instanceof FormData
      ? {...init.headers}
      : {'Content-Type': 'application/json', ...init?.headers};

  const epoch = sessionEpoch;
  const isWrite = !['GET', 'HEAD'].includes(init?.method ?? 'GET');
  if (isWrite && !onlineManager.isOnline()) {
    if (init?.quiet) throw new NetworkError();
    toast.error("Wisp can't save changes while it's unreachable.");
    throw toasted(new NetworkError());
  }
  const response = await fetch(url, {
    headers,
    credentials: 'include',
    ...init,
    signal: init?.signal ?? (!isWrite ? AbortSignal.timeout(15000) : undefined),
  }).catch((error: unknown) => {
    // A foreground lifecycle cancellation is not a lost connection or an unconfirmed write.
    if (init?.signal?.aborted && error instanceof DOMException && error.name === 'AbortError')
      throw error;
    onlineManager.setOnline(false);
    if (!isWrite || init?.quiet) throw new NetworkError();
    toast.error(
      "Can't reach Wisp, so your change wasn't confirmed. Check whether it saved before you try again.",
    );
    throw toasted(new NetworkError());
  });
  // Any reply, including an error status, proves Wisp is reachable. The API itself answers 502/503
  // when the bank provider fails, so only a failed request means the connection is down.
  init?.signal?.throwIfAborted();
  onlineManager.setOnline(true);
  assertSameSession(epoch);

  if (!response.ok) {
    if (response.status === 401 && init?.expectUnauthorized !== true) {
      const expectedMessage = init?.expectUnauthorized;
      if (expectedMessage) {
        const body: unknown = await response.json().catch(() => null);
        assertSameSession(epoch);
        init?.signal?.throwIfAborted();
        if (
          body !== null &&
          typeof body === 'object' &&
          'message' in body &&
          body.message === expectedMessage
        )
          throw new HttpError(response.status, expectedMessage);
        // A route that asks for the password again also asks for the two-factor code when it's on.
        if (
          body !== null &&
          typeof body === 'object' &&
          'code' in body &&
          'message' in body &&
          typeof body.message === 'string' &&
          isTwoFactorErrorCode(body.code)
        )
          throw new HttpError(response.status, body.message, undefined, body.code);
      }
      // Views still on screen while a signed-out tab leaves for /login are refused too; that is no news.
      if (init?.quiet || signedOut)
        throw new SessionExpiredError(response.status, response.statusText);
      toast.error('Your session has expired', {
        description: 'Log in again to keep using Wisp.',
        id: 'session-expired',
      });
      throw toasted(new SessionExpiredError(response.status, response.statusText));
    }
    if (response.status === 429) {
      let retryAfterSeconds = parseRetryAfter(response);
      if (retryAfterSeconds === undefined) {
        const body: unknown = await response.json().catch(() => null);
        assertSameSession(epoch);
        init?.signal?.throwIfAborted();
        if (body !== null && typeof body === 'object' && 'retryAfterSeconds' in body) {
          const seconds = body.retryAfterSeconds;
          if (
            typeof seconds === 'number' &&
            Number.isFinite(seconds) &&
            seconds >= 0 &&
            seconds <= Number.MAX_SAFE_INTEGER
          ) {
            retryAfterSeconds = seconds;
          }
        }
      }
      if (!isWrite || init?.quiet)
        throw new HttpError(response.status, response.statusText, retryAfterSeconds);
      throw reportRateLimit(new HttpError(response.status, response.statusText, retryAfterSeconds));
    }
    if (response.status >= 500) {
      const unavailable = new HttpError(
        response.status,
        'Wisp is temporarily unavailable. Try again.',
      );
      // A busy refusal is a 503 with a typed body the caller can tell apart from an outage.
      unavailable.body = await response.json().catch(() => undefined);
      throw unavailable;
    }

    if (init?.parseJson === false) {
      throw new HttpError(response.status, response.statusText);
    }
    // A proxy in front of the API can answer with a page rather than JSON (an upload over its size limit).
    const error = ((await response.json().catch(() => null)) ?? {
      message: response.statusText,
    }) as {message: string; code?: unknown};
    if (response.status === 403 && error.message === EMAIL_NOT_VERIFIED_MESSAGE) {
      toast.error('Email not verified', {
        description: 'Verify your email to keep using Wisp.',
        id: 'email-not-verified',
      });
      throw toasted(new EmailNotVerifiedError(response.status, error.message));
    }
    const httpError = new HttpError(
      response.status,
      error.message,
      undefined,
      typeof error.code === 'string' ? error.code : undefined,
    );
    httpError.body = error;
    throw httpError;
  }

  if (response.status === 204) {
    return null as T;
  }

  if (init?.parseJson === false) {
    return response;
  }

  const body = (await response.json()) as T;
  assertSameSession(epoch);
  init?.signal?.throwIfAborted();
  return body;
}

function head(resource: string, init: RequestOptions = {}): Promise<Response> {
  return request(resource, {...init, method: 'HEAD', parseJson: false});
}

function get<T = unknown>(resource: string, init?: RequestOptions): Promise<T> {
  return request<T>(resource, {...init, method: 'GET'});
}

const json = (body: unknown) =>
  body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body);

function post<T = unknown>(resource: string, body?: unknown, init?: WriteOptions): Promise<T> {
  return request<T>(resource, {...init, method: 'POST', body: json(body)});
}

function put<T = unknown>(resource: string, body?: unknown, init?: WriteOptions): Promise<T> {
  return request<T>(resource, {...init, method: 'PUT', body: json(body)});
}

function patch<T = unknown>(resource: string, body?: unknown, init?: WriteOptions): Promise<T> {
  return request<T>(resource, {...init, method: 'PATCH', body: json(body)});
}

function _delete<T = unknown>(resource: string, body?: unknown, init?: WriteOptions): Promise<T> {
  return request<T>(resource, {...init, method: 'DELETE', body: json(body)});
}

/**
 * Downloads a file the API sends, saved under the name its reply gives (else `fallbackName`). Waits up to a minute,
 * since a file is built for the request.
 */
async function download(resource: string, fallbackName: string): Promise<void> {
  const response = await request(resource, {
    method: 'GET',
    parseJson: false,
    signal: AbortSignal.timeout(60_000),
  });
  const name =
    /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ??
    fallbackName;
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // The browser reads the file after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const api = {head, get, post, put, patch, delete: _delete, download};

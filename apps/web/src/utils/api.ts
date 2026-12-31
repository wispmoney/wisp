import {onlineManager} from '@tanstack/react-query';
import {
  AUTH_ERROR_COPY,
  EMAIL_NOT_VERIFIED_CODE,
  TWO_FACTOR_ERROR_CODES,
  tooManyRequestsCopy,
} from '@wisp/contracts';

import {notice} from '@/components/core/notice';

import {anySignal} from './any-signal';
import {parseRetryAfter} from './retry-after';
import {saveFile} from './save-file';
import {readStorage, writeStorage} from './storage';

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

  body: unknown = undefined;
}

export class NetworkError extends HttpError {
  constructor(
    public wispAnswers = false,
    public sent = false,
  ) {
    super(0, "Can't reach Wisp. Try again in a moment.");
  }
}

export class SessionExpiredError extends HttpError {}

export class SessionChangedError extends Error {}

export class EmailNotVerifiedError extends HttpError {}

export const isAuthError = (error: unknown) =>
  error instanceof SessionExpiredError || error instanceof EmailNotVerifiedError;

export function errorCode<C extends string>(error: unknown, codes: readonly C[]): C | undefined {
  return error instanceof HttpError ? codes.find((code) => code === error.code) : undefined;
}

export const wasToasted = (error: unknown) => error instanceof HttpError && error.toasted;

export const isReportedElsewhere = (error: unknown) =>
  wasToasted(error) || isAuthError(error) || error instanceof SessionChangedError;

export function reportSessionExpired() {
  const {title, description} = AUTH_ERROR_COPY.session_expired;
  notice.failure(title, {description, id: 'session-expired', outlivesSession: true});
}

export function reportRateLimit<E extends HttpError>(error: E): E {
  const {title, description} = tooManyRequestsCopy(error.retryAfterSeconds);
  notice.failure(title, {description, id: 'rate-limit-exceeded'});
  return toasted(error);
}

export function reportedAsOfflineOrRateLimit(error: unknown) {
  if (error instanceof NetworkError && error.sent)
    notice.failure(
      "Can't reach Wisp, so the change may not be saved. Check it before you try again.",
      {id: 'change-unconfirmed'},
    );
  else if (error instanceof NetworkError)
    notice.failure("Can't reach Wisp, so changes can't be saved.", {id: 'wisp-unreachable'});
  else if (error instanceof HttpError && error.status === 429) reportRateLimit(error);
  else return false;
  toasted(error);
  return true;
}

function reportUnreachable(error: NetworkError) {
  notice.failure("Can't reach Wisp", {id: 'wisp-unreachable'});
  toasted(error);
}

function toasted<E extends HttpError>(error: E): E {
  error.toasted = true;
  return error;
}

const isTwoFactorErrorCode = (code: string | undefined) =>
  TWO_FACTOR_ERROR_CODES.some((twoFactorCode) => twoFactorCode === code);

const API_BASE_URL = import.meta.env.VITE_API_URL;

export async function checkWispAnswers(signal?: AbortSignal): Promise<boolean> {
  const timeout = AbortSignal.timeout(5000);
  try {
    const response = await fetch(`${API_BASE_URL}/health`, {
      cache: 'no-store',
      signal: signal ? anySignal([signal, timeout]) : timeout,
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function checkOnThisConnection(): Promise<boolean> {
  const connectionReturned = new AbortController();
  window.addEventListener('online', () => connectionReturned.abort(), {
    signal: connectionReturned.signal,
  });
  const answers = await checkWispAnswers();
  if (!answers && connectionReturned.signal.aborted) return checkOnThisConnection();
  connectionReturned.abort();
  return answers;
}

let checkAfterFailure: Promise<boolean> | undefined;

function wispStillAnswers() {
  checkAfterFailure ??= checkOnThisConnection().finally(() => {
    checkAfterFailure = undefined;
  });
  return checkAfterFailure;
}

let connectionLosses = 0;
onlineManager.subscribe((isOnline) => {
  if (!isOnline) connectionLosses++;
});

let sessionEpoch = 0;
let sessionController = new AbortController();
let signedOut = false;

export const isSignedOut = () => signedOut;

export const markSignedIn = () => {
  signedOut = false;
};

export const getSessionSignal = () => sessionController.signal;

const PENDING_LOGOUT_KEY = 'wisp-pending-logout';
const ACCOUNT_SIGNAL_KEY = 'wisp-logout-signal';
const ANSWER_HANDOVER_MS = 250;

let logoutRequest: Promise<void> | undefined;
let logoutTry: AbortController | undefined;
let giveUpFirstTry = () => {};
let unpersistedLogout = false;
let dropSavedCopies: (() => void) | undefined;
let sentAfterRestore = false;

let pageLeft = false;

export function leavePage() {
  pageLeft = true;
  changeSession();
}

export const hasLeftPage = () => pageLeft;

const EXPIRED = 'expired';

export function announceAccountChange(signedInAccountId: string | null, {expired = false} = {}) {
  if (pageLeft) return;
  const change = expired ? EXPIRED : signedInAccountId;
  const signal = crypto.randomUUID();
  writeStorage('local', ACCOUNT_SIGNAL_KEY, change ? `${signal} ${change}` : signal);
}

export function hasSomeoneElseSignedIn(accountId: string | undefined) {
  const change = readStorage('local', ACCOUNT_SIGNAL_KEY)?.split(' ')[1];
  return !!change && change !== EXPIRED && change !== accountId;
}

export function onAccountChangeElsewhere(
  listener: (signedInAccountId: string | null, options: {expired: boolean}) => void,
) {
  window.addEventListener('storage', (event) => {
    if (event.key !== ACCOUNT_SIGNAL_KEY || event.newValue === null) return;
    const change = event.newValue.split(' ')[1] ?? null;
    const expired = change === EXPIRED;
    listener(expired ? null : change, {expired});
  });
}

export const firstLogoutTryGivenUp = () =>
  new Promise<void>((resolve) => (giveUpFirstTry = resolve));

export function finishLogoutOnRestoredPage(dropCopies: () => void) {
  if (!unpersistedLogout) return false;
  pageLeft = false;
  dropSavedCopies = dropCopies;
  const staleTry = logoutTry;
  logoutTry = undefined;
  // Chrome: hands over an answer that came while the page was frozen just after its pageshow.
  window.setTimeout(() => {
    giveUpFirstTry();
    if (navigator.onLine) staleTry?.abort();
  }, ANSWER_HANDOVER_MS);
  void completePendingLogout().catch(() => {});
  return true;
}

function hasPendingLogout() {
  return unpersistedLogout || readStorage('local', PENDING_LOGOUT_KEY) === 'true';
}

async function sendLogout(): Promise<void> {
  const thisTry = new AbortController();
  logoutTry = thisTry;
  if (dropSavedCopies) sentAfterRestore = true;
  const response = await fetch(`${API_BASE_URL}/auth/logout`, {
    method: 'POST',
    credentials: 'include',
    signal: anySignal([thisTry.signal, AbortSignal.timeout(15000)]),
  }).catch(() => undefined);
  if (response?.ok || response?.status === 401) return;
  if (logoutTry !== thisTry) {
    giveUpFirstTry();
    return sendLogout();
  }
  if (response) throw new HttpError(response.status, "Couldn't finish logging out.");
  onlineManager.setOnline(false);
  throw new NetworkError();
}

export async function completePendingLogout() {
  if (pageLeft || !hasPendingLogout()) return;
  if (logoutRequest) return logoutRequest;
  logoutRequest = (async () => {
    await navigator.locks.request('wisp-logout', async () => {
      if (pageLeft || !hasPendingLogout()) return;
      if (!onlineManager.isOnline()) throw new NetworkError();
      await sendLogout();
      writeStorage('local', PENDING_LOGOUT_KEY, null);
      unpersistedLogout = false;
      if (sentAfterRestore) {
        dropSavedCopies?.();
        announceAccountChange(null);
      }
      dropSavedCopies = undefined;
      sentAfterRestore = false;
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
  sessionController.abort();
  if (!writeStorage('local', PENDING_LOGOUT_KEY, 'true')) {
    unpersistedLogout = true;
    notice.warning("Keep Wisp open until you're logged out", {
      description: "Logging out isn't finished yet.",
      outlivesSession: true,
    });
  }
}

export function changeSession(signedIn?: boolean) {
  if (signedIn !== undefined) signedOut = !signedIn;
  sessionEpoch++;
  sessionController.abort();
  sessionController = new AbortController();
}

function assertSameSession(epoch: number) {
  if (epoch !== sessionEpoch) throw new SessionChangedError('Session changed');
}

const READ_TIMEOUT_MS = 15_000;

const isCancelled = (signal?: AbortSignal | null) =>
  !!signal?.aborted &&
  !(signal.reason instanceof DOMException && signal.reason.name === 'TimeoutError');

type RequestOptions = RequestInit & {
  parseJson?: boolean;
  expectUnauthorized?: boolean | string;
  quiet?: boolean;
  quietIfUnanswered?: boolean;
  failsInPlace?: boolean;
  startsByItself?: boolean;
  neededByWholeApp?: boolean;
};
type WriteOptions = Omit<RequestOptions, 'body'>;
type WriteBody = (object | Record<string, unknown>) & {
  [Option in 'quiet' | 'quietIfUnanswered' | 'failsInPlace' | 'startsByItself']?: never;
};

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
  // https://fetch.spec.whatwg.org/#concept-bodyinit-extract: a FormData body sets its own multipart content
  // type with the boundary.
  const headers =
    init?.body instanceof FormData
      ? {...init.headers}
      : {'Content-Type': 'application/json', ...init?.headers};

  const epoch = sessionEpoch;
  const isWrite = !['GET', 'HEAD'].includes(init?.method ?? 'GET');
  if (isWrite && !onlineManager.isOnline()) {
    const unsent = new NetworkError();
    if (!init?.quiet && !init?.failsInPlace) reportedAsOfflineOrRateLimit(unsent);
    throw unsent;
  }
  const lossesWhenSent = connectionLosses;
  const response = await fetch(url, {
    headers,
    credentials: 'include',
    ...init,
    signal: init?.signal ?? (!isWrite ? AbortSignal.timeout(READ_TIMEOUT_MS) : undefined),
  }).catch(async (error: unknown) => {
    if (isCancelled(init?.signal)) throw error;
    const wispAnswers = !init?.neededByWholeApp && (await wispStillAnswers());
    if (isCancelled(init?.signal)) init?.signal?.throwIfAborted();
    if (!wispAnswers) onlineManager.setOnline(false);
    const unanswered = new NetworkError(wispAnswers, true);
    if (init?.startsByItself) reportUnreachable(unanswered);
    else if (isWrite && !init?.quiet && !init?.quietIfUnanswered && !init?.failsInPlace)
      reportedAsOfflineOrRateLimit(unanswered);
    throw unanswered;
  });
  init?.signal?.throwIfAborted();
  if (lossesWhenSent === connectionLosses) onlineManager.setOnline(true);
  assertSameSession(epoch);

  if (!response.ok) {
    // Nginx: can answer with its own page rather than JSON, as for an upload over its size limit.
    const body: unknown = await response.json().catch(() => null);
    assertSameSession(epoch);
    init?.signal?.throwIfAborted();
    const reply = body !== null && typeof body === 'object' ? body : undefined;
    const code =
      reply && 'code' in reply && typeof reply.code === 'string' ? reply.code : undefined;

    if (response.status === 401 && init?.expectUnauthorized !== true) {
      const expectedCode = init?.expectUnauthorized;
      if (expectedCode && (code === expectedCode || isTwoFactorErrorCode(code)))
        throw new HttpError(
          response.status,
          reply && 'message' in reply && typeof reply.message === 'string'
            ? reply.message
            : response.statusText,
          undefined,
          code,
        );
      if (init?.quiet || signedOut)
        throw new SessionExpiredError(response.status, response.statusText);
      reportSessionExpired();
      throw toasted(new SessionExpiredError(response.status, response.statusText));
    }
    if (response.status === 429) {
      let retryAfterSeconds = parseRetryAfter(response);
      if (retryAfterSeconds === undefined && reply && 'retryAfterSeconds' in reply) {
        const seconds = reply.retryAfterSeconds;
        if (
          typeof seconds === 'number' &&
          Number.isFinite(seconds) &&
          seconds >= 0 &&
          seconds <= Number.MAX_SAFE_INTEGER
        ) {
          retryAfterSeconds = seconds;
        }
      }
      const limited = new HttpError(response.status, response.statusText, retryAfterSeconds, code);
      if (!isWrite || init?.quiet || init?.failsInPlace) throw limited;
      throw reportRateLimit(limited);
    }
    if (response.status >= 500) {
      const unavailable = new HttpError(
        response.status,
        'Something went wrong on our side. Try again in a moment.',
        undefined,
        code,
      );
      unavailable.body = body ?? undefined;
      throw unavailable;
    }

    if (init?.parseJson === false) {
      throw new HttpError(response.status, response.statusText, undefined, code);
    }
    const error = (body ?? {message: response.statusText}) as {message: string};
    if (response.status === 403 && code === EMAIL_NOT_VERIFIED_CODE) {
      const {title, description} = AUTH_ERROR_COPY.email_not_verified;
      notice.failure(title, {description, id: 'email-not-verified'});
      throw toasted(new EmailNotVerifiedError(response.status, error.message, undefined, code));
    }
    const httpError = new HttpError(response.status, error.message, undefined, code);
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
  const signal = init?.signal && anySignal([init.signal, AbortSignal.timeout(READ_TIMEOUT_MS)]);
  return request<T>(resource, {...init, method: 'GET', signal});
}

const json = (body: unknown) => {
  if (body === undefined) return undefined;
  if (body instanceof FormData) return body;
  return JSON.stringify(body);
};

function post<T = unknown>(resource: string, body?: WriteBody, init?: WriteOptions): Promise<T> {
  return request<T>(resource, {...init, method: 'POST', body: json(body)});
}

function put<T = unknown>(resource: string, body?: WriteBody, init?: WriteOptions): Promise<T> {
  return request<T>(resource, {...init, method: 'PUT', body: json(body)});
}

function patch<T = unknown>(resource: string, body?: WriteBody, init?: WriteOptions): Promise<T> {
  return request<T>(resource, {...init, method: 'PATCH', body: json(body)});
}

function _delete<T = unknown>(resource: string, body?: WriteBody, init?: WriteOptions): Promise<T> {
  return request<T>(resource, {...init, method: 'DELETE', body: json(body)});
}

async function download(resource: string, fallbackName: string): Promise<void> {
  const response = await request(resource, {
    method: 'GET',
    parseJson: false,
    signal: AbortSignal.timeout(60_000),
  });
  const name =
    /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ??
    fallbackName;
  saveFile(await response.blob(), name);
}

export const api = {head, get, post, put, patch, delete: _delete, download};

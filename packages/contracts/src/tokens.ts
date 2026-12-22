import {z} from 'zod';

import {passwordReauthRequestSchema} from './auth.js';
import {trimmedText} from './request-fields.js';

/** Days a new personal access token lives; null keeps it until revoked. */
export const PERSONAL_ACCESS_TOKEN_LIFETIMES = [30, 90, 365] as const;
export type PersonalAccessTokenLifetime = (typeof PERSONAL_ACCESS_TOKEN_LIFETIMES)[number];

export const PERSONAL_ACCESS_TOKEN_SCOPES = ['read'] as const;
export type PersonalAccessTokenScope = (typeof PERSONAL_ACCESS_TOKEN_SCOPES)[number];

/** One entry of `GET /personal-access-tokens`. */
export type PersonalAccessToken = {
	id: string;
	name: string;
	prefix: string;
	scopes: PersonalAccessTokenScope[];
	createdAt: string;
	lastUsedAt: string | null;
	/** Null when the token never expires. */
	expiresAt: string | null;
};

/** `POST /personal-access-tokens`: the only response that carries the secret. */
export type CreatedPersonalAccessToken = PersonalAccessToken & {token: string};

/** `POST /personal-access-tokens` */
export const personalAccessTokenCreateRequestSchema = passwordReauthRequestSchema.extend({
	/** Cut of surrounding spaces. */
	name: trimmedText(1, 100),
	/** Null for a token that never expires; omitted means 90. */
	expiresInDays: z.literal(PERSONAL_ACCESS_TOKEN_LIFETIMES).nullable().default(90),
});
export type PersonalAccessTokenCreateRequest = z.input<typeof personalAccessTokenCreateRequestSchema>;

/**
 * - `access_token_not_found`: why `DELETE /personal-access-tokens/:id` answered 404. No token of the account's that is
 *   still active has this id.
 * - `access_token_refused`: why a request with an access token answered 401. A wrong, malformed, expired and revoked
 *   token get the same reply, and so does a request without one to the AI tools address, which accepts only tokens.
 * - `access_token_not_allowed`: why a request with a working token answered 403. Tokens can't use this address or method.
 */
export type PersonalAccessTokenErrorCode =
	'access_token_not_found' | 'access_token_refused' | 'access_token_not_allowed';

export const PERSONAL_ACCESS_TOKEN_ERROR_MESSAGES: Record<PersonalAccessTokenErrorCode, string> = {
	access_token_not_found: "Wisp couldn't find this access token. It may already be revoked.",
	access_token_refused: 'This needs a working Wisp access token. Create one in Settings › Integrations.',
	access_token_not_allowed: "Access tokens can't do this. They can only read some of your data.",
};

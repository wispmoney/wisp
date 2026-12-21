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

/** Why `DELETE /personal-access-tokens/:id` answered 404: no token of the account's that is still active has this id. */
export type PersonalAccessTokenErrorCode = 'access_token_not_found';

export const PERSONAL_ACCESS_TOKEN_ERROR_MESSAGES: Record<PersonalAccessTokenErrorCode, string> = {
	access_token_not_found: "Wisp couldn't find this access token. It may already be revoked.",
};

import {z} from 'zod';

import {type ErrorCopy, errorMessages} from './errors.js';
import {characterText, emailAddress, nullAsMissing, passwordText} from './request-fields.js';

const droppedUnlessText = () => z.string().optional().catch(undefined);

/**
 * `POST /auth/signup`: answered with 204 whether the address is new, unconfirmed or already has an account, and never
 * signs in. Confirming the emailed code signs in.
 */
export const signUpRequestSchema = z.object({
	email: emailAddress(),
	password: passwordText(),
	/** The browser's IANA time zone; a missing or unsupported one stores the default (`Europe/Amsterdam`). */
	timeZone: droppedUnlessText(),
	/** The `?ref=` the visitor arrived with (letters, digits, `.`, `_`, `-`, up to 64); any other value is dropped. */
	ref: droppedUnlessText(),
	/** The host of the site that linked to Wisp; a full address is cut to its host, and a value that is neither is dropped. */
	referrer: droppedUnlessText(),
});
export type SignUpRequest = z.output<typeof signUpRequestSchema>;

/**
 * Why sign-up was refused: `disposable_email` (400) for an address on the disposable-domain list, `sign_up_paused`
 * (503) once the day's sign-ups reach the operator's limit, or always while that limit is 0.
 */
export type SignUpErrorCode = 'disposable_email' | 'sign_up_paused';

const twoFactorCode = nullAsMissing(characterText(1, 32));

/** `POST /auth/login` */
export const logInRequestSchema = z.object({
	email: emailAddress(),
	password: passwordText(),
	/** Required when the account has two-factor authentication: the authenticator app's six digits or an unused backup code. */
	twoFactorCode,
});
export type LogInRequest = z.output<typeof logInRequestSchema>;

/**
 * Why a login or a risky action answered 401 about the second step: the account has two-factor authentication and the request
 * carried no code, or a wrong or already used one.
 */
export const TWO_FACTOR_ERROR_CODES = ['two_factor_required', 'two_factor_invalid'] as const;
export type TwoFactorErrorCode = (typeof TWO_FACTOR_ERROR_CODES)[number];

/** Why the password asked again before a risky action answered 401: it is wrong. An ended session answers 401 with `session_expired`, or with no code once its cookie names no session. */
export const INVALID_PASSWORD_CODE = 'invalid_password';

/** Why a signed-in request answered 403: the account's email isn't verified yet. */
export const EMAIL_NOT_VERIFIED_CODE = 'email_not_verified';

/** Sent with the password before a risky action. */
export const reauthRequestSchema = z.object({
	/** Required when the account has two-factor authentication: the authenticator app's six digits or an unused backup code. */
	twoFactorCode,
});
export type ReauthRequest = z.output<typeof reauthRequestSchema>;

/** `POST /auth/two-factor/setup` */
export const twoFactorSetupRequestSchema = z.object({password: passwordText()});
export type TwoFactorSetupRequest = z.output<typeof twoFactorSetupRequestSchema>;

/** `POST /auth/two-factor/setup`: a new secret for an authenticator app. Two-factor authentication turns on only after `enable`. */
export type TwoFactorSetup = {
	/** Base32, for typing into the app by hand. */
	secret: string;
	/** The `otpauth://` URI the QR code holds. */
	otpauthUrl: string;
};

/** `POST /auth/two-factor/enable` */
export const twoFactorEnableRequestSchema = z.object({
	/** Six digits from the app, proving it holds the secret from `setup`; surrounding spaces are allowed. */
	code: z.string().regex(/^\s*\d{6}\s*$/, 'Must be six digits.'),
});
export type TwoFactorEnableRequest = z.output<typeof twoFactorEnableRequestSchema>;

/** `POST /auth/two-factor/enable`: the backup codes, shown once. Each one works once in place of the app's code. */
export type TwoFactorEnabled = {
	backupCodes: string[];
};

/** The password asked again before a risky action, with the two-factor code when it is on. */
export const passwordReauthRequestSchema = reauthRequestSchema.extend({password: passwordText()});
export type PasswordReauthRequest = z.output<typeof passwordReauthRequestSchema>;

/** `POST /auth/two-factor/disable` */
export type TwoFactorDisableRequest = PasswordReauthRequest;

/** `POST /auth/signup/verify`: confirms the address and signs in, answering with the account. */
export const emailVerifyRequestSchema = z.object({
	code: z.string().regex(/^[0-9]{6}$/, 'Verification code must be 6 digits.'),
	email: emailAddress(),
	/** The password chosen at sign-up; a wrong one fails like a wrong code. */
	password: characterText(1, 255),
});
export type EmailVerifyRequest = z.output<typeof emailVerifyRequestSchema>;

/** `POST /auth/signup/resend`: answered alike for every address; only an unconfirmed one is sent a new code. */
export const signUpResendRequestSchema = z.object({email: emailAddress()});
export type SignUpResendRequest = z.output<typeof signUpResendRequestSchema>;

/** `POST /auth/change-email/request` */
export const emailChangeRequestSchema = reauthRequestSchema.extend({
	newEmail: emailAddress(),
	currentPassword: passwordText(),
});
export type EmailChangeRequest = z.output<typeof emailChangeRequestSchema>;

/** `POST /auth/change-email/verify` */
export const emailChangeVerifyRequestSchema = z.object({token: z.uuidv4(), email: emailAddress()});
export type EmailChangeVerifyRequest = z.output<typeof emailChangeVerifyRequestSchema>;

/**
 * `GET /auth/change-email`: the address an email change waits to be confirmed for, until its link expires; null when
 * none waits. `DELETE /auth/change-email` cancels it (204), so its link no longer works and the email stays as it is.
 */
export type PendingEmailChange = {pending: {email: string; expiresAt: string} | null};

/** `POST /auth/change-password` */
export const passwordChangeRequestSchema = reauthRequestSchema.extend({
	currentPassword: passwordText(),
	newPassword: passwordText(),
});
export type PasswordChangeRequest = z.output<typeof passwordChangeRequestSchema>;

/** `POST /auth/reset-password/request` */
export const passwordResetRequestSchema = z.object({email: emailAddress()});
export type PasswordResetRequest = z.output<typeof passwordResetRequestSchema>;

/** `POST /auth/reset-password/verify` */
export const passwordResetVerifyRequestSchema = z.object({token: z.uuidv4(), newPassword: passwordText()});
export type PasswordResetVerifyRequest = z.output<typeof passwordResetVerifyRequestSchema>;

/** Why `POST /auth/reset-password/verify` answered 400: the link is unknown, used or replaced, or the password is the current one. */
export type PasswordResetErrorCode = 'invalid_token' | 'password_unchanged';

/**
 * Why an account or session request was refused: a wrong email or password at login (`invalid_credentials`, 401), a
 * session whose account can't be loaded (`session_expired`, 401), a wrong or expired sign-up code or a wrong password with it
 * (`verification_code_invalid`, 400), an email change link that is unknown, used, replaced or expired, or whose address
 * can't be used (`email_change_link_invalid`, 400), an address already verified (`email_already_verified`, 400),
 * two-factor authentication already on (`two_factor_already_on`, 409), a two-factor setup that expired
 * (`two_factor_setup_expired`, 400), a wrong code while turning it on (`two_factor_setup_code_invalid`, 400), a device that isn't logged in (`session_not_found`, 404), or
 * the device the request came from (`current_session`, 409), or an account that no longer exists
 * (`account_not_found`, 404).
 */
export type AccountAccessErrorCode =
	| 'invalid_credentials'
	| 'session_expired'
	| 'verification_code_invalid'
	| 'email_change_link_invalid'
	| 'email_already_verified'
	| 'two_factor_already_on'
	| 'two_factor_setup_expired'
	| 'two_factor_setup_code_invalid'
	| 'session_not_found'
	| 'current_session'
	| 'account_not_found';

export type AuthErrorCode =
	| SignUpErrorCode
	| TwoFactorErrorCode
	| typeof INVALID_PASSWORD_CODE
	| typeof EMAIL_NOT_VERIFIED_CODE
	| PasswordResetErrorCode
	| AccountAccessErrorCode;

/**
 * The wording of `verification_code_invalid`. The API never says whether the code or the password was wrong; a screen
 * that asks for the code alone leaves the password out.
 */
export function verificationCodeInvalidMessage({asksPassword}: {asksPassword: boolean}): string {
	return asksPassword
		? 'The code or password is wrong, or the code has expired. Check both, or ask for a new code.'
		: 'This code is wrong or has expired. Check it, or ask for a new one.';
}

export const AUTH_ERROR_COPY = {
	email_not_verified: {
		title: "Your email isn't verified yet",
		description: 'Verify it to keep using Wisp.',
	},
	invalid_token: {
		title: "This link doesn't work or has expired",
		description: 'Ask for a new password reset link to choose another password.',
	},
	session_expired: {
		title: 'Your session has expired',
		description: 'Log in again to keep using Wisp.',
	},
	email_change_link_invalid: {
		title: "This verification link doesn't work or has expired",
		description: 'Change your email again in Settings › Profile to get a new link.',
	},
	session_not_found: {
		title: "Couldn't find that device",
		description: 'It may already be logged out.',
	},
} satisfies Partial<Record<AuthErrorCode, ErrorCopy>>;

export const AUTH_ERROR_MESSAGES: Record<AuthErrorCode, string> = {
	...errorMessages(AUTH_ERROR_COPY),
	disposable_email: "This looks like a disposable email address. Sign up with an address you'll keep.",
	sign_up_paused: 'Sign-ups are paused for today. Try again tomorrow.',
	two_factor_required: 'Enter the code from your authenticator app or a backup code.',
	two_factor_invalid: "That code didn't work. Enter a new code from your authenticator app or an unused backup code.",
	invalid_password: 'That password is wrong. Enter your current password.',
	password_unchanged: 'This is your current password. Choose a new one.',
	invalid_credentials: 'The email or password is wrong.',
	verification_code_invalid: verificationCodeInvalidMessage({asksPassword: true}),
	email_already_verified: 'Your email is already verified.',
	two_factor_already_on: 'Two-factor authentication is already on.',
	two_factor_setup_expired: 'This setup expired. Start again to get a new QR code.',
	two_factor_setup_code_invalid: "That code didn't work. Enter a new code from your authenticator app.",
	current_session: "This is the device you're using. Use Log out instead.",
	account_not_found: "Wisp couldn't find your account.",
};

/** `DELETE /auth/sessions/:sessionId`: the id of one entry of `GET /auth/sessions`. */
export const sessionRevokeParamsSchema = z.object({sessionId: characterText(32, 32)});
export type SessionRevokeParams = z.output<typeof sessionRevokeParamsSchema>;

/** One entry of `GET /auth/sessions`. Unknown metadata reads `Unknown`. */
export type Session = {
	id: string;
	ip: string;
	deviceType: string;
	browserType: string;
	name: string;
	/** Where the sign-in address is (city or region and country, or a local or private network); empty when it could not be placed. */
	location: string;
	createdAt: string;
	lastSeenAt: string;
	isCurrent: boolean;
};

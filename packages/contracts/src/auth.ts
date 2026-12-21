/**
 * `POST /auth/signup`: answered with 202 and the same message whether the address is new, unconfirmed or already has
 * an account, and never signs in. Confirming the emailed code signs in.
 */
export type SignUpRequest = {
	email: string;
	password: string;
	/** The browser's IANA time zone; a missing or unsupported one stores the default (`Europe/Amsterdam`). */
	timeZone?: string;
	/** The `?ref=` the visitor arrived with (letters, digits, `.`, `_`, `-`, up to 64); any other value is dropped. */
	ref?: string;
	/** The host of the site that linked to Wisp; a full address is cut to its host, and a value that is neither is dropped. */
	referrer?: string;
};

/**
 * Why sign-up was refused: `disposable_email` (400) for an address on the disposable-domain list, `sign_up_paused`
 * (503) once the day's sign-ups reach the operator's limit, or always while that limit is 0.
 */
export type SignUpErrorCode = 'disposable_email' | 'sign_up_paused';

/** `POST /auth/login` */
export type LogInRequest = {
	email: string;
	password: string;
	/** Required when the account has two-factor authentication: the authenticator app's six digits or an unused backup code. */
	twoFactorCode?: string;
};

/**
 * Why a login or a risky action answered 401 about the second step: the account has two-factor authentication and the request
 * carried no code, or a wrong or already used one.
 */
export const TWO_FACTOR_ERROR_CODES = ['two_factor_required', 'two_factor_invalid'] as const;
export type TwoFactorErrorCode = (typeof TWO_FACTOR_ERROR_CODES)[number];

/** Why the password asked again before a risky action answered 401: it is wrong. A 401 without a code is an ended session. */
export const INVALID_PASSWORD_CODE = 'invalid_password';

/** Why a signed-in request answered 403: the account's email isn't verified yet. */
export const EMAIL_NOT_VERIFIED_CODE = 'email_not_verified';

/** Sent with the password before a risky action. */
export type ReauthRequest = {
	/** Required when the account has two-factor authentication: the authenticator app's six digits or an unused backup code. */
	twoFactorCode?: string;
};

/** `POST /auth/two-factor/setup` */
export type TwoFactorSetupRequest = {
	password: string;
};

/** `POST /auth/two-factor/setup`: a new secret for an authenticator app. Two-factor authentication turns on only after `enable`. */
export type TwoFactorSetup = {
	/** Base32, for typing into the app by hand. */
	secret: string;
	/** The `otpauth://` URI the QR code holds. */
	otpauthUrl: string;
};

/** `POST /auth/two-factor/enable` */
export type TwoFactorEnableRequest = {
	/** Six digits from the app, proving it holds the secret from `setup`. */
	code: string;
};

/** `POST /auth/two-factor/enable`: the backup codes, shown once. Each one works once in place of the app's code. */
export type TwoFactorEnabled = {
	backupCodes: string[];
};

/** The password asked again before a risky action, with the two-factor code when it is on. */
export type PasswordReauthRequest = ReauthRequest & {
	password: string;
};

/** `POST /auth/two-factor/disable` */
export type TwoFactorDisableRequest = PasswordReauthRequest;

/** `POST /auth/signup/verify`: confirms the address and signs in, answering with the account. */
export type EmailVerifyRequest = {
	/** Six digits. */
	code: string;
	email: string;
	/** The password chosen at sign-up; a wrong one fails like a wrong code. */
	password: string;
};

/** `POST /auth/signup/resend`: answered alike for every address; only an unconfirmed one is sent a new code. */
export type SignUpResendRequest = {
	email: string;
};

/** `POST /auth/change-email/request` */
export type EmailChangeRequest = ReauthRequest & {
	newEmail: string;
	currentPassword: string;
};

/** `POST /auth/change-email/verify` */
export type EmailChangeVerifyRequest = {
	token: string;
	email: string;
};

/**
 * `GET /auth/change-email`: the address an email change waits to be confirmed for, until its link expires; null when
 * none waits. `DELETE /auth/change-email` cancels it (204), so its link no longer works and the email stays as it is.
 */
export type PendingEmailChange = {pending: {email: string; expiresAt: string} | null};

/** `POST /auth/change-password` */
export type PasswordChangeRequest = ReauthRequest & {
	currentPassword: string;
	newPassword: string;
};

/** `POST /auth/reset-password/request` */
export type PasswordResetRequest = {
	email: string;
};

/** `POST /auth/reset-password/verify` */
export type PasswordResetVerifyRequest = {
	token: string;
	newPassword: string;
};

/** Why `POST /auth/reset-password/verify` answered 400: the link is unknown, used or replaced, or the password is the current one. */
export type PasswordResetErrorCode = 'invalid_token' | 'password_unchanged';

/**
 * Why an account or session request was refused: a wrong email or password at login (`invalid_credentials`, 401), a
 * wrong or expired emailed code or link (`verification_code_invalid`, 400), an address already verified
 * (`email_already_verified`, 400), two-factor authentication already on (`two_factor_already_on`, 409), a two-factor
 * setup that expired (`two_factor_setup_expired`, 400), a device that isn't logged in (`session_not_found`, 404), or
 * the device the request came from (`current_session`, 409), or an account that no longer exists
 * (`account_not_found`, 404).
 */
export type AccountAccessErrorCode =
	| 'invalid_credentials'
	| 'verification_code_invalid'
	| 'email_already_verified'
	| 'two_factor_already_on'
	| 'two_factor_setup_expired'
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

export const AUTH_ERROR_MESSAGES: Record<AuthErrorCode, string> = {
	disposable_email: "This looks like a disposable email address. Sign up with an address you'll keep.",
	sign_up_paused: 'Sign-ups are paused for today. Try again tomorrow.',
	two_factor_required: 'Enter the code from your authenticator app or a backup code.',
	two_factor_invalid: "That code didn't work. Enter a new code from your authenticator app or an unused backup code.",
	invalid_password: 'That password is wrong. Enter your current password.',
	email_not_verified: "Your email isn't verified yet. Verify it to keep using Wisp.",
	invalid_token: "This password reset link doesn't work or has expired. Ask for a new one.",
	password_unchanged: 'This is your current password. Choose a new one.',
	invalid_credentials: 'The email or password is wrong.',
	verification_code_invalid: 'This verification code is wrong or has expired. Ask for a new one.',
	email_already_verified: 'Your email is already verified.',
	two_factor_already_on: 'Two-factor authentication is already on.',
	two_factor_setup_expired: 'This setup expired. Start again to get a new QR code.',
	session_not_found: "Wisp couldn't find that device. It may already be logged out.",
	current_session: "This is the device you're using. Use Log out instead.",
	account_not_found: "Wisp couldn't find your account.",
};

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

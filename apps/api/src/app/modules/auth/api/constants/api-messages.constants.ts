export const PASSWORD_RESET_CONFIRMATION =
	'If an account uses this email, Wisp is sending a password reset link to it.';
export const PASSWORD_RESET_INVALID_TOKEN = 'This password reset link is invalid or has expired. Ask for a new one.';
export const PASSWORD_RESET_SUCCESS = 'New password saved.';
export const PASSWORD_CHANGE_SUCCESS = 'Password changed.';
export const PASSWORD_SAME_AS_OLD = 'This is your current password. Choose a new one.';

export const EMAIL_INVALID_TOKEN = 'This verification code is wrong or has expired. Ask for a new one.';
export const EMAIL_ALREADY_VERIFIED = 'Email is already verified.';
export const EMAIL_VERIFICATION_SENT = 'If this email needs verifying, Wisp is sending a verification email to it.';
export const EMAIL_CHANGE_SUCCESS = 'Email changed.';
export const EMAIL_NOT_VERIFIED = "Your email isn't verified yet. Verify it to keep using Wisp.";

export const DISPOSABLE_EMAIL_REFUSED =
	"This looks like a disposable email address. Sign up with an address you'll keep.";
export const SIGN_UP_PAUSED = 'Sign-ups are paused for today. Try again tomorrow.';
export const SIGN_UP_PAUSED_ALERT_SUBJECT = 'Wisp: sign-ups paused for today';

export const LOGOUT_SUCCESS = 'Logged out.';
export const LOGIN_SUCCESS = 'Logged in.';

export const INVALID_CREDENTIALS = 'Invalid email or password.';
/** Sent with a 401 when a signed-in account's password confirmation is wrong, unlike a missing session. */
export const INVALID_PASSWORD = 'That password is wrong. Enter your current password.';

export const TWO_FACTOR_REQUIRED = 'Enter the code from your authenticator app or a backup code.';
export const TWO_FACTOR_INVALID =
	"That code didn't work. Enter a new code from your authenticator app or an unused backup code.";
export const TWO_FACTOR_ALREADY_ON = 'Two-factor authentication is already on.';
export const TWO_FACTOR_SETUP_EXPIRED = 'This setup expired. Start again to get a new QR code.';
export const TWO_FACTOR_DISABLED = 'Two-factor authentication is off.';

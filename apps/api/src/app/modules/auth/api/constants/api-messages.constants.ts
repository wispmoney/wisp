export const PASSWORD_RESET_CONFIRMATION = 'If an account with this email exists, a password reset link has been sent.';
export const PASSWORD_RESET_INVALID_TOKEN = 'Invalid or expired password reset token.';
export const PASSWORD_RESET_SUCCESS = 'Password has been reset.';
export const PASSWORD_CHANGE_SUCCESS = 'Password has been changed.';
export const PASSWORD_SAME_AS_OLD = 'New password cannot be the same as the current password.';

export const EMAIL_INVALID_TOKEN = 'Invalid or expired email verification code.';
export const EMAIL_ALREADY_VERIFIED = 'Email is already verified.';
export const EMAIL_VERIFICATION_SENT = 'Verification email sent.';
export const EMAIL_VERIFICATION_SUCCESS = 'Email has been verified.';
export const EMAIL_ALREADY_IN_USE = 'This email is already in use.';
export const EMAIL_CHANGE_SUCCESS = 'Email has been changed.';
export const EMAIL_NOT_VERIFIED = 'Email not verified.';

export const DISPOSABLE_EMAIL_REFUSED =
	"This looks like a disposable email address. Sign up with an address you'll keep.";
export const SIGN_UP_PAUSED = 'Sign-ups are paused for today. Try again tomorrow.';
export const SIGN_UP_PAUSED_ALERT_SUBJECT = 'Wisp: sign-ups paused for today';

export const LOGOUT_SUCCESS = 'User logged out.';
export const LOGIN_SUCCESS = 'User logged in.';

export const INVALID_CREDENTIALS = 'Invalid credentials.';
/** Sent with a 401 when a signed-in account's password confirmation is wrong, unlike a missing session. */
export const INVALID_PASSWORD = 'Invalid password.';

export const TWO_FACTOR_REQUIRED = 'Enter the code from your authenticator app or a backup code.';
export const TWO_FACTOR_INVALID =
	"That code didn't work. Enter a new code from your authenticator app or an unused backup code.";
export const TWO_FACTOR_ALREADY_ON = 'Two-factor authentication is already on.';
export const TWO_FACTOR_SETUP_EXPIRED = 'This setup expired. Start again to get a new QR code.';
export const TWO_FACTOR_DISABLED = 'Two-factor authentication is off.';

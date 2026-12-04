/**
 * The password typed at sign-up or login, kept in this tab's memory only, so confirming the code doesn't ask for it
 * again. A reload or another tab forgets it, and the verify screen asks for it once.
 */
let remembered: {email: string; password: string} | null = null;

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function rememberSignUpPassword(email: string, password: string) {
  remembered = {email: normalizeEmail(email), password};
}

export function signUpPasswordFor(email: string): string | undefined {
  return remembered?.email === normalizeEmail(email) ? remembered.password : undefined;
}

export function forgetSignUpPassword() {
  remembered = null;
}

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

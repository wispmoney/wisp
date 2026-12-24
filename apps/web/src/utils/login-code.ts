const AUTHENTICATOR_CODE_LENGTH = 6;
const BACKUP_CODE_MAX_LENGTH = 32;

export const authenticatorCode = (typed: string) =>
  typed.replace(/\D/g, '').slice(0, AUTHENTICATOR_CODE_LENGTH);

export const backupCode = (typed: string) => typed.trim().slice(0, BACKUP_CODE_MAX_LENGTH);

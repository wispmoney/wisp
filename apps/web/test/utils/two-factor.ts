import {Secret, TOTP} from 'otpauth';

export function authenticatorCode(secret: string, stepsAhead = 0): string {
  return new TOTP({secret: Secret.fromBase32(secret)}).generate({
    timestamp: Date.now() + stepsAhead * 30_000,
  });
}

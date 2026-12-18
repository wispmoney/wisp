import {Secret, TOTP} from 'otpauth';
import TestAgent from 'supertest/lib/agent';

export function authenticatorCode(secret: string, stepsAhead = 0): string {
	return new TOTP({secret: Secret.fromBase32(secret)}).generate({timestamp: Date.now() + stepsAhead * 30_000});
}

export async function enableTwoFactor(
	agent: TestAgent,
	password: string,
): Promise<{secret: string; backupCodes: string[]}> {
	const {body: setup} = await agent.post('/auth/two-factor/setup').send({password}).expect(201);
	const {body} = await agent
		.post('/auth/two-factor/enable')
		.send({code: authenticatorCode(setup.secret)})
		.expect(200);
	return {secret: setup.secret, backupCodes: body.backupCodes};
}

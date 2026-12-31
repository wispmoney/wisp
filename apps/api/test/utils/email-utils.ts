import {getQueueToken} from '@nestjs/bullmq';
import {Queue} from 'bullmq';
import ms from 'ms';

import type {EmailJobData} from '@core/email/email.service';
import {EMAIL_QUEUE} from '@core/queue/queue.constants';
import {Account} from '@modules/account/account.entity';
import {AfterAnswerService} from '@modules/auth/services/after-answer.service';

import {getApp} from '../setup/e2e.setup';
import {MailpitMessageSummaryResponse, MailpitResponse} from '../types/mailpit';
import {SIX_DIGIT_REGEX, UUID_REGEX, UUID_VALIDATION_REGEX} from '../types/regex.constants';
import {waitFor} from './wait-utils';

export const MAILPIT_API_URL = `http://127.0.0.1:${process.env.EMAIL_UI_PORT ?? '8025'}`;

const PENDING_EMAIL_STATES = ['waiting', 'active', 'delayed', 'prioritized', 'waiting-children'] as const;

const SLOW_EMAIL_QUEUE_MS = 1_000;

export const FIREFOX_ON_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
export const CHROME_ON_WINDOWS =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
export const UNKNOWN_BROWSER = 'ExampleClient/1.0 (X11; Linux x86_64)';
export const SECURITY_EMAIL_TIME_ZONE = 'Asia/Kathmandu';

const isEmpty = (counts: Record<string, number>) => Object.values(counts).every((count) => count === 0);

/** Mailpit: derives the plain-text part from the HTML. */
const emailFooterText = (webUrl: string) =>
	`Wisp sent this email about your account. Questions? Write to support@wispmoney.com.
Wisp's official addresses ( ${webUrl}/help#official-addresses )`;

const expiresIn = (expiration: string) => ms(ms(expiration as ms.StringValue), {long: true});

const RESET_PASSWORD_ADVICE =
	"If this wasn't you, reset your password from the login page. That logs out all your devices, and your access tokens stop working.";

export class EmailUtils {
	static async clearEmails(apiUrl: string) {
		await fetch(`${apiUrl}/api/v1/messages`, {method: 'DELETE'});
	}

	static async findEmailByRecipient(recipientEmail: string, apiUrl: string, subject?: string) {
		const email = (await this.messagesTo(recipientEmail, apiUrl)).find(
			(msg) => !subject || msg.Subject === subject,
		);
		if (!email) return undefined;

		return this.wholeEmail(email, apiUrl);
	}

	static async wholeEmail(message: {ID: string}, apiUrl: string) {
		const res = await fetch(`${apiUrl}/api/v1/message/${message.ID}`);
		return (await res.json()) as MailpitMessageSummaryResponse;
	}

	static async findEmailsByRecipient(recipientEmail: string, apiUrl: string) {
		return (await this.messagesTo(recipientEmail, apiUrl)).reverse();
	}

	static async expectSeparateConversationsWithoutAutoReplies(messages: {ID: string}[], apiUrl: string) {
		const headers = await Promise.all(messages.map((message) => this.headersOf(message, apiUrl)));
		for (const header of headers) {
			expect(header['References']).toEqual([expect.stringMatching(/^<[^<>\s]+@[^<>\s]+>$/)]);
			expect(header['Auto-Submitted']).toEqual(['auto-generated']);
			expect(header['X-Auto-Response-Suppress']).toEqual(['OOF, AutoReply']);
			expect(header).not.toHaveProperty('List-Unsubscribe');
			expect(header).not.toHaveProperty('List-Unsubscribe-Post');
		}
		expect(new Set(headers.map((header) => header['References'][0])).size).toBe(messages.length);
	}

	static async headersOf(message: {ID: string}, apiUrl: string) {
		const res = await fetch(`${apiUrl}/api/v1/message/${message.ID}/headers`);
		return (await res.json()) as Record<string, string[]>;
	}

	private static async messagesTo(recipientEmail: string, apiUrl: string) {
		await this.waitForEmailQueue();
		const res = await fetch(`${apiUrl}/api/v1/messages`);
		const data = (await res.json()) as MailpitResponse;
		return data.messages.filter((msg) =>
			msg.To.some((r) => r.Address.toLowerCase() === recipientEmail.toLowerCase()),
		);
	}

	private static async waitForEmailQueue() {
		await getApp().get(AfterAnswerService).settled();
		const queue = getApp().get<Queue<EmailJobData>>(getQueueToken(EMAIL_QUEUE));
		const startedAt = Date.now();
		let reported = false;
		await waitFor(async () => {
			const counts = await queue.getJobCounts(...PENDING_EMAIL_STATES);
			if (!reported && !isEmpty(counts) && Date.now() - startedAt > SLOW_EMAIL_QUEUE_MS) {
				reported = true;
				await this.reportPendingEmails(queue);
			}
			return counts;
		}, isEmpty);
	}

	private static async reportPendingEmails(queue: Queue<EmailJobData>) {
		const now = Date.now();
		const jobs = await queue.getJobs([...PENDING_EMAIL_STATES]);
		const details = await Promise.all(
			jobs.map(async (job) => ({
				state: await job.getState(),
				subject: job.data.subject,
				attemptsMade: job.attemptsMade,
				failedReason: job.failedReason,
				queuedMsAgo: now - job.timestamp,
				startedMsAgo: job.processedOn ? now - job.processedOn : undefined,
			})),
		);
		console.warn(
			`${expect.getState().currentTestName}: email queue still busy after ${SLOW_EMAIL_QUEUE_MS} ms`,
			JSON.stringify(details),
		);
	}

	static async getVerificationCode(recipientEmail: string, apiUrl: string) {
		const email = await this.findEmailByRecipient(recipientEmail, apiUrl);
		const code = this.extractCode(email?.Text);
		expect(code).toMatch(/^\d{6}$/);
		return code;
	}

	static async getToken(recipientEmail: string, apiUrl: string) {
		const email = await this.findEmailByRecipient(recipientEmail, apiUrl);
		const token = this.extractToken(email?.Text);
		expect(token).toMatch(UUID_VALIDATION_REGEX);
		return token;
	}

	static extractCode(body?: string) {
		if (!body) return '';
		const pattern = new RegExp(`^(${SIX_DIGIT_REGEX.source})\\s*$`, 'm');
		const match = body.match(pattern);
		return match ? match[1] : '';
	}

	static extractToken(body?: string): string {
		if (!body) return '';
		// MIME: in quoted-printable, `=3D` is `=`, and `=` at a line end is a soft line break.
		const decodedBody = body.replace(/=3D/g, '=').replace(/=\r?\n/g, '');

		const pattern = new RegExp(`[?&]token=(${UUID_REGEX.source})`, 'i');
		const match = decodedBody.match(pattern);
		return match ? match[1] : '';
	}

	static normalizeEmailText(text?: string) {
		if (!text) return '';
		let cleaned = text.replace(/\*/g, '');
		cleaned = cleaned.replace(/\r\n/g, '\n');
		cleaned = cleaned.replace(/\n+/g, '\n');
		return cleaned.trim();
	}

	static expectMomentLineSince(text: string | undefined, since: number, browser: string | null) {
		const moment = /^This happened on (.+) GMT\+5:45\b/m;
		expect(this.normalizeEmailText(text)).toMatch(moment);
		const time = moment.exec(this.normalizeEmailText(text))![1];
		const at = Date.parse(`${time.replace(' at ', ' ')} GMT+0545`);
		expect(at).toBeGreaterThan(since - 60_000);
		expect(at).toBeLessThanOrEqual(Date.now());
		return `This happened on ${time} GMT+5:45${browser ? ` in ${browser}` : ''}.`;
	}

	static getWelcomeEmailBody(email: Account['email'], webUrl: string, code: string, expiration: string) {
		return `Confirm your email
Use the button, or enter the code below it, to finish signing up.
Confirm email ( ${webUrl}/verify-email?email=${encodeURIComponent(email)}&code=${code} )
${code}
The link and code expire in ${expiresIn(expiration)}.
If you didn't sign up for Wisp, you can ignore this email.
${emailFooterText(webUrl)}`;
	}

	static getPasswordResetEmailBody(email: Account['email'], webUrl: string, token: string, expiration: string) {
		return `Reset your Wisp password
You asked to reset your Wisp password. Use the button below to choose a new one.
Reset password ( ${webUrl}/reset-password?email=${encodeURIComponent(email)}&token=${token} )
This link expires in ${expiresIn(expiration)}.
If you didn't ask for this, you can ignore this email. Your password stays the same.
${emailFooterText(webUrl)}`;
	}

	static getVerifyNewEmailBody(email: Account['email'], webUrl: string, token: string, expiration: string) {
		return `Confirm your new email
You asked to use this address for your Wisp account. Confirm it to finish the change.
Confirm email ( ${webUrl}/verify-email-change?email=${encodeURIComponent(email)}&token=${token} )
This link expires in ${expiresIn(expiration)}. Your current email keeps working until you confirm.
If you didn't ask for this, you can ignore this email.
${emailFooterText(webUrl)}`;
	}

	static getPasswordChangedBody(email: Account['email'], webUrl: string, moment: string) {
		return `Your Wisp password was changed
The password for ${email} was changed, and your other devices were logged out.
${moment}
${RESET_PASSWORD_ADVICE}
${emailFooterText(webUrl)}`;
	}

	static getTwoFactorTurnedOffBody(email: Account['email'], webUrl: string, moment: string) {
		return `Two-factor authentication was turned off
Logging in to ${email} now asks only for the password.
${moment}
${RESET_PASSWORD_ADVICE}
${emailFooterText(webUrl)}`;
	}

	static getTwoFactorTurnedOnBody(email: Account['email'], webUrl: string, moment: string) {
		return `Two-factor authentication was turned on
Logging in to ${email} now asks for a code as well as the password.
${moment}
If this wasn't you, reset your password from the login page, then email support@wispmoney.com to turn it off.
${emailFooterText(webUrl)}`;
	}

	static getAccessTokenCreatedBody(name: string, expiry: string, webUrl: string, moment: string) {
		return `An access token was created
The access token ${name} can read your accounts, transactions and tags, but can't change anything. ${expiry}
${moment}
View access tokens ( ${webUrl}/settings/integrations )
${RESET_PASSWORD_ADVICE}
${emailFooterText(webUrl)}`;
	}

	static getEmailChangedBody(oldEmail: Account['email'], newEmail: Account['email'], webUrl: string, moment: string) {
		return `Your Wisp email was changed
You now log in with ${newEmail} instead of ${oldEmail}.
${moment}
If this wasn't you, email support@wispmoney.com.
${emailFooterText(webUrl)}`;
	}

	static getSignUpAttemptBody(email: Account['email'], webUrl: string) {
		return `You already have a Wisp account
Someone tried to sign up with ${email}. That email already has an account. Nothing changed.
If it was you, log in.
Log in ( ${webUrl}/login )
Forgot your password? Reset it from the login page.
If it wasn't you, you can ignore this email.
${emailFooterText(webUrl)}`;
	}

	static getEmailChangeAttemptBody(email: Account['email'], webUrl: string) {
		return `This email already has a Wisp account
Someone tried to change another Wisp account's email to ${email}. It already belongs to your account, so nothing changed.
If it was you, use a different email for the other account. If it wasn't, you can ignore this email.
${emailFooterText(webUrl)}`;
	}
}

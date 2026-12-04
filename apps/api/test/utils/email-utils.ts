import {getQueueToken} from '@nestjs/bullmq';
import {Queue} from 'bullmq';
import ms from 'ms';

import type {EmailJobData} from '@core/email/email.service';
import {EMAIL_QUEUE} from '@core/queue/queue.constants';
import {Account} from '@modules/account/account.entity';

import {getApp} from '../setup/e2e.setup';
import {MailpitMessageSummaryResponse, MailpitResponse} from '../types/mailpit';
import {SIX_DIGIT_REGEX, UUID_REGEX} from '../types/regex.constants';
import {waitFor} from './wait-utils';

/** Mailpit's HTTP API on the host port `scripts/e2e-stack.mjs` passes as `EMAIL_UI_PORT`. */
export const MAILPIT_API_URL = `http://127.0.0.1:${process.env.EMAIL_UI_PORT ?? '8025'}`;

const PENDING_EMAIL_STATES = ['waiting', 'active', 'delayed', 'prioritized', 'waiting-children'] as const;

/** A single email normally leaves the queue in under 100 ms; past this, the wait is logged, early enough to fit Jest's 5 s timeout. */
const SLOW_EMAIL_QUEUE_MS = 1_000;

const isEmpty = (counts: Record<string, number>) => Object.values(counts).every((count) => count === 0);

/** The plain-text footer every email ends with, as Mailpit derives it from the HTML. */
export const emailFooterText = (webUrl: string) =>
	`Wisp sent this email about your account. Questions? Email support@wispmoney.com.
Wisp's official addresses ( ${webUrl}/help#official-addresses )`;

export class EmailUtils {
	static async clearEmails(apiUrl: string) {
		await fetch(`${apiUrl}/api/v1/messages`, {method: 'DELETE'});
	}

	static async findEmailByRecipient(recipientEmail: string, apiUrl: string, subject?: string) {
		await this.waitForEmailQueue();
		const res = await fetch(`${apiUrl}/api/v1/messages`);
		const data = (await res.json()) as MailpitResponse;
		const email = data.messages.find((msg) => {
			const isRecipient = msg.To.some((r) => r.Address.toLowerCase() === recipientEmail.toLowerCase());
			return isRecipient && (!subject || msg.Subject === subject);
		});
		if (!email) return undefined;

		const fullEmail = await fetch(`${apiUrl}/api/v1/message/${email.ID}`);
		return (await fullEmail.json()) as MailpitMessageSummaryResponse;
	}

	/** Every email to the address, oldest first, once the queue has sent what was asked for. */
	static async findEmailsByRecipient(recipientEmail: string, apiUrl: string) {
		await this.waitForEmailQueue();
		const res = await fetch(`${apiUrl}/api/v1/messages`);
		const data = (await res.json()) as MailpitResponse;
		return data.messages
			.filter((msg) => msg.To.some((r) => r.Address.toLowerCase() === recipientEmail.toLowerCase()))
			.reverse();
	}

	/**
	 * Resolves once the email queue has sent, or given up on, every email queued so far, so Mailpit holds every email
	 * the earlier requests asked for.
	 */
	private static async waitForEmailQueue() {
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

	/**
	 * Logs the jobs still holding the queue, so a slow run's CI log shows whether a send is stuck, retrying or not
	 * picked up, even when Jest's timeout ends the test first.
	 */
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
		expect(token).toMatch(new RegExp(`^${UUID_REGEX.source}$`));
		return token;
	}

	static extractCode(body?: string) {
		if (!body) return '';
		const pattern = new RegExp(`You can also enter the code below.?\\s*(${SIX_DIGIT_REGEX.source})`, 'i');
		const match = body.match(pattern);
		return match ? match[1] : '';
	}

	static extractToken(body?: string): string {
		if (!body) return '';
		// Quoted-printable: `=3D` is `=`, and `=` at a line end is a soft line break.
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

	static getWelcomeEmailBody(
		email: Account['email'],
		name: Account['name'],
		webUrl: string,
		code: string,
		expiration: string,
	) {
		const ex = ms(ms(expiration as ms.StringValue), {long: true});

		return `Welcome to Wisp${name ? `, ${name}` : ''}
Confirm your email address to finish signing up.
Confirm email ( ${webUrl}/verify-email?email=${encodeURIComponent(email)}&code=${code} )
The link and code expire in ${ex}. You can also enter the code below.
${code}
If you didn't sign up for Wisp, you can ignore this email.
${emailFooterText(webUrl)}`;
	}

	static getPasswordResetEmailBody(email: Account['email'], webUrl: string, token: string, expiration: string) {
		const ex = ms(ms(expiration as ms.StringValue), {long: true});

		return `Reset your Wisp password
You asked to reset your Wisp password. Use the button below to choose a new one.
Reset password ( ${webUrl}/reset-password?email=${encodeURIComponent(email)}&token=${token} )
This link expires in ${ex}.
If you didn't ask for this, you can ignore this email. Your password stays the same.
${emailFooterText(webUrl)}`;
	}

	static getVerifyNewEmailBody(email: Account['email'], webUrl: string, token: string, expiration: string) {
		const ex = ms(ms(expiration as ms.StringValue), {long: true});

		return `Confirm your new email
You asked to use this address for your Wisp account. Confirm it to finish the change.
Confirm email ( ${webUrl}/verify-email-change?email=${encodeURIComponent(email)}&token=${token} )
This link expires in ${ex}. Your current email keeps working until you confirm.
If you didn't ask for this, you can ignore this email.
${emailFooterText(webUrl)}`;
	}

	static getPasswordChangedBody(email: Account['email'], webUrl: string) {
		return `Your Wisp password was changed
The password for ${email} was changed, and Wisp logged out your other devices.
If you didn't make this change, reset your password and email support@wispmoney.com right away.
${emailFooterText(webUrl)}`;
	}

	static getTwoFactorTurnedOffBody(email: Account['email'], webUrl: string) {
		return `Two-factor authentication was turned off
Logging in to ${email} now asks only for the password.
If you didn't make this change, reset your password and email support@wispmoney.com right away.
${emailFooterText(webUrl)}`;
	}

	static getEmailChangedBody(
		name: Account['name'],
		oldEmail: Account['email'],
		newEmail: Account['email'],
		webUrl: string,
	) {
		return `Your Wisp email was changed, ${name}
You now log in with ${newEmail} instead of ${oldEmail}.
If you didn't make this change, reset your password and email support@wispmoney.com right away.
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
		return `Someone tried to use your email
Someone tried to change the email on another Wisp account to ${email}. That email belongs to your account. Nothing changed.
You don't need to do anything.
${emailFooterText(webUrl)}`;
	}
}

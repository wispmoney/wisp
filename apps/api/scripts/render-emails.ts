import {mkdirSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import 'reflect-metadata';

import type {ConfigurationService} from '../src/app/core/config/config.service';
import {createMailerOptions} from '../src/app/core/email/email.module';
import {EMAIL_SAMPLES} from './email-samples';

const WEB_BASE_URL = process.env.WEB_BASE_URL ?? 'http://localhost:5173';
const mailerOptions = createMailerOptions({
	get: (key: string) => (key === 'WEB_BASE_URL' ? WEB_BASE_URL : undefined),
} as unknown as ConfigurationService);

void renderAll(resolve(process.argv[2] ?? 'rendered-emails'));

async function renderAll(folder: string) {
	mkdirSync(folder, {recursive: true});
	for (const file of readdirSync(folder)) if (file.endsWith('.html')) rmSync(join(folder, file));
	for (const [template, {typical, long}] of Object.entries(EMAIL_SAMPLES)) {
		writeFileSync(join(folder, `${template}.html`), await render(template, typical));
		writeFileSync(join(folder, `${template}.long.html`), await render(template, long));
	}
	console.log(`Emails rendered to ${folder}`);
}

function render(template: string, context: object) {
	const mail: {data: {template: string; context: object; html?: string}} = {data: {template, context}};
	return new Promise<string>((resolveHtml, reject) =>
		mailerOptions.template.adapter.compile(
			mail,
			(error) => (error ? reject(error) : resolveHtml(mail.data.html ?? '')),
			mailerOptions,
		),
	);
}

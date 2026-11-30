import * as tsParser from '@typescript-eslint/parser';
import {RuleTester} from 'eslint';
import path from 'node:path';

import wisp from './wisp';

const API = path.join(__dirname, '..');
const inApi = (file: string) => path.join(API, file);

const ruleTester = new RuleTester({languageOptions: {parser: tsParser}});
// The single-writer rules read types to tell an entity's field from a local object's.
const typedRuleTester = new RuleTester({
	languageOptions: {
		parser: tsParser,
		parserOptions: {projectService: {allowDefaultProject: ['src/app/*.ts']}, tsconfigRootDir: API},
	},
});
const TYPED_FILE = inApi('src/app/planted.ts');

ruleTester.run('wisp/disable-reason', wisp.rules['disable-reason'], {
	valid: [
		'// eslint-disable-next-line no-console -- the CLI prints its result\nconsole.log(1);',
		'/* eslint-disable no-console -- a CLI script */\nconsole.log(1);',
		'// eslint-enable no-console\n',
		'// eslint-disable-next-line -- the generated declaration needs this syntax\nconsole.log(1);',
		'/* eslint-disable -- a generated file */\nconsole.log(1);',
	],
	invalid: [
		{code: '// eslint-disable-next-line no-console\nconsole.log(1);', errors: [{messageId: 'reason'}]},
		{code: 'console.log(1); /* eslint-disable-line no-console -- */', errors: [{messageId: 'reason'}]},
		{code: '/* eslint-disable no-console */\nconsole.log(1);', errors: [{messageId: 'reason'}]},
	],
});

ruleTester.run('wisp/module-boundaries', wisp.rules['module-boundaries'], {
	valid: [
		{
			code: "import {normalizeIban} from '@modules/banking/own-transfer/iban';",
			filename: inApi('src/app/modules/file-import/parsers/ofx.ts'),
		},
		{code: "import {checkedDate} from './dates';", filename: inApi('src/app/modules/file-import/parsers/ofx.ts')},
		{
			code: "import {normalizeIban} from '../../banking/own-transfer/iban';",
			filename: inApi('src/app/modules/file-import/parsers/ofx.ts'),
			options: [{allow: ['src/app/modules/banking/own-transfer/iban']}],
		},
		{
			code: "import {BankAccount} from '../bank-account.entity';",
			filename: inApi('src/app/modules/banking/services/x.service.ts'),
		},
		{
			code: "import {Public} from '@modules/auth/decorators/public.decorator';",
			filename: inApi('src/app/core/health/health.controller.ts'),
		},
	],
	invalid: [
		{
			code: "import {normalizeIban} from '../../banking/own-transfer/iban';",
			filename: inApi('src/app/modules/file-import/parsers/ofx.ts'),
			errors: [{messageId: 'alias', data: {module: 'banking'}}],
		},
		{
			code: "import {BankAccount} from '../../banking/bank-account.entity';",
			filename: inApi('src/app/modules/file-import/parsers/ofx.ts'),
			options: [{allow: ['src/app/modules/banking/own-transfer/iban']}],
			errors: [{messageId: 'alias', data: {module: 'banking'}}],
		},
		{
			code: "import contract from '../../modules/banking/categorization/contract.json';",
			filename: inApi('src/app/core/config/config.schema.ts'),
			errors: [{messageId: 'alias', data: {module: 'banking'}}],
		},
		{
			code: "export {Account} from '../../account/account.entity';",
			filename: inApi('src/app/modules/banking/services/x.ts'),
			errors: [{messageId: 'alias', data: {module: 'account'}}],
		},
	],
});

ruleTester.run('wisp/service-errors', wisp.rules['service-errors'], {
	valid: [
		"throw new BankingAuthorizationStateError('state_superseded');",
		'throw new BadRequestException(MESSAGE);',
		'const error = new Error("kept for a cause");',
	],
	invalid: [
		{code: "throw new Error('Bank connection authorization was superseded.');", errors: 1},
		{code: "throw Error('superseded');", errors: 1},
	],
});

ruleTester.run('wisp/positional-doubles', wisp.rules['positional-doubles'], {
	valid: [
		'buildAuthService({pushNotificationService: push as unknown as PushNotificationService});',
		'layouts.save({accountId, layout: {} as never});',
	],
	invalid: [
		{code: 'new AuthService({} as never, {} as never, push as never);', errors: 2},
		{code: 'build({} as never);', errors: 1},
	],
});

ruleTester.run('wisp/forward-ref', wisp.rules['forward-ref'], {
	valid: ["import {Inject, Injectable} from '@nestjs/common';"],
	invalid: [
		{code: "import {Inject, forwardRef} from '@nestjs/common';", errors: 1},
		{code: "import * as nest from '@nestjs/common';\nnest.forwardRef(() => ExampleModule);", errors: 1},
	],
});

ruleTester.run('wisp/test-titles', wisp.rules['test-titles'], {
	valid: [
		"it('finds a monthly transfer to a person', () => {});",
		"describe('images', () => {});",
		"it('keeps still images', () => {});",
		"it.each(['EUR'])('reports balances in %s', check);",
	],
	invalid: [
		{code: "it('still finds a monthly transfer to a person', () => {});", errors: 1},
		{code: "test.only('Still sends one email', () => {});", errors: 1},
		{code: 'it(`still counts ${kind}`, () => {});', errors: 1},
		{code: "it.each(['EUR'])('still reports balances in %s', check);", errors: 1},
		{code: "test.each([1])('still handles %s', check);", errors: 1},
		{code: "describe.each([1])('still handles %s', () => {});", errors: 1},
		{code: "describe('still sends one email', () => {});", errors: 1},
		{code: "it.each`a\n${1}`('still handles $a', check);", errors: 1},
	],
});

const ENTITIES = `
class BankTransaction { category: string | null = null; amountInBaseCurrency: string | null = null; }
class Account { baseCurrency: string | null = null; }
declare const repository: any;
declare const transaction: BankTransaction;
declare const account: Account | undefined;
`;

typedRuleTester.run('wisp/category-fields', wisp.rules['category-fields'], {
	valid: [
		{
			code: `${ENTITIES} repository.update({id: 1, categoryStatus: 'PENDING'}, {categoryInputHash: 'h'});`,
			filename: TYPED_FILE,
		},
		{
			code: `${ENTITIES} repository.createQueryBuilder().update().set(manualCategoryValues('FOOD', hash));`,
			filename: TYPED_FILE,
		},
		{code: `${ENTITIES} new Map().set('key', {category: 'FOOD'});`, filename: TYPED_FILE},
		{code: `${ENTITIES} const applied = {category: false}; applied.category = true;`, filename: TYPED_FILE},
		{code: `${ENTITIES} repository.find({where: {categorySource: 'MANUAL'}});`, filename: TYPED_FILE},
		{code: `${ENTITIES} query.andWhere('"categorySource" = :manual');`, filename: TYPED_FILE},
		{
			code: `${ENTITIES} runner.query('INSERT INTO bank_history_changes ("transactionId", weight) SELECT id, 1 FROM bank_transactions WHERE "categoryStatus" = $1');`,
			filename: TYPED_FILE,
		},
		{
			code: `${ENTITIES} const where = {categorySource: 'MANUAL'}; repository.update(where, {categoryInputHash: 'h'});`,
			filename: TYPED_FILE,
		},
	],
	invalid: [
		{
			code: `${ENTITIES} repository.update({id: 1}, {categoryStatus: 'PENDING', categoryInputHash: 'h'});`,
			filename: TYPED_FILE,
			errors: [{messageId: 'owner', data: {field: 'categoryStatus'}}],
		},
		{
			code: `${ENTITIES} repository.createQueryBuilder().update().set({...manualCategoryValues('FOOD', ''), categoryAppliedInputHash: sql});`,
			filename: TYPED_FILE,
			errors: [{messageId: 'owner', data: {field: 'categoryAppliedInputHash'}}],
		},
		{
			code: `${ENTITIES} repository.createQueryBuilder().insert().values([{category: 'FOOD'}]);`,
			filename: TYPED_FILE,
			errors: [{messageId: 'owner', data: {field: 'category'}}],
		},
		{
			code: `${ENTITIES} const values = {categoryStatus: 'PENDING'}; repository.createQueryBuilder().update().set(values);`,
			filename: TYPED_FILE,
			errors: [{messageId: 'owner', data: {field: 'categoryStatus'}}],
		},
		{
			code: `${ENTITIES} const rows = [{category: 'FOOD'}]; repository.createQueryBuilder().insert().values(rows);`,
			filename: TYPED_FILE,
			errors: [{messageId: 'owner', data: {field: 'category'}}],
		},
		{
			code: `${ENTITIES} transaction.category = 'FOOD';`,
			filename: TYPED_FILE,
			errors: [{messageId: 'owner', data: {field: 'category'}}],
		},
		{
			code: `${ENTITIES} runner.query(\`UPDATE bank_transactions SET "categorySource" = 'HISTORY' WHERE id = $1\`);`,
			filename: TYPED_FILE,
			errors: [{messageId: 'owner', data: {field: 'categorySource'}}],
		},
		{
			code: `${ENTITIES} const changes: Partial<BankTransaction> = {}; changes.category = 'FOOD'; repository.update({id: 1}, changes);`,
			filename: TYPED_FILE,
			errors: [{messageId: 'owner', data: {field: 'category'}}],
		},
		{
			code: `${ENTITIES} runner.query('INSERT INTO bank_transactions (id, "categoryStatus") VALUES ($1, $2)');`,
			filename: TYPED_FILE,
			errors: [{messageId: 'owner', data: {field: 'categoryStatus'}}],
		},
		{
			code: `${ENTITIES} runner.query('INSERT INTO "bank_transactions" AS row (id, category) VALUES ($1, $2)');`,
			filename: TYPED_FILE,
			errors: [{messageId: 'owner', data: {field: 'category'}}],
		},
	],
});

typedRuleTester.run('wisp/base-currency', wisp.rules['base-currency'], {
	valid: [
		{code: `${ENTITIES} const choice = {baseCurrency: 'EUR'}; choice.baseCurrency = 'USD';`, filename: TYPED_FILE},
		{code: `${ENTITIES} repository.findOne({where: {baseCurrency: 'EUR'}});`, filename: TYPED_FILE},
	],
	invalid: [
		{code: `${ENTITIES} repository.update({id: 1}, {baseCurrency: 'EUR'});`, filename: TYPED_FILE, errors: 1},
		{
			code: `${ENTITIES} const changes = {baseCurrency: 'USD'}; repository.update({id: 1}, changes);`,
			filename: TYPED_FILE,
			errors: 1,
		},
		{code: `${ENTITIES} account!.baseCurrency = 'EUR';`, filename: TYPED_FILE, errors: 1},
		{
			code: `${ENTITIES} const changes: Record<string, string> = {}; changes.baseCurrency = 'USD'; repository.save(changes);`,
			filename: TYPED_FILE,
			errors: 1,
		},
		{
			code: `${ENTITIES} manager.query('UPDATE accounts SET "baseCurrency" = $1');`,
			filename: TYPED_FILE,
			errors: 1,
		},
	],
});

typedRuleTester.run('wisp/converted-amounts', wisp.rules['converted-amounts'], {
	valid: [{code: `${ENTITIES} query.select('SUM("amountInBaseCurrency")');`, filename: TYPED_FILE}],
	invalid: [
		{code: `${ENTITIES} transaction.amountInBaseCurrency = null;`, filename: TYPED_FILE, errors: 1},
		{
			code: `${ENTITIES} manager.query('UPDATE bank_transactions SET "amount" = $1, "baseAmountMethod" = NULL');`,
			filename: TYPED_FILE,
			errors: [{messageId: 'owner', data: {field: 'baseAmountMethod'}}],
		},
	],
});

ruleTester.run('wisp/pending-status', wisp.rules['pending-status'], {
	valid: [
		`query.andWhere("UPPER(transaction.transactionStatus) IS DISTINCT FROM 'PDNG'");`,
		`const sql = \`AND UPPER(BTRIM(COALESCE("transaction"."transactionStatus", ''))) <> 'PDNG'\`;`,
		"const raw = Raw((column) => `UPPER(BTRIM(COALESCE(${column}, ''))) <> 'PDNG'`);",
		`const pending = \`UPPER(BTRIM("transactionStatus")) = 'PDNG'\`;`,
		"query.andWhere('transaction.transactionStatus IS DISTINCT FROM :pending', {pending: 'PDNG'});",
		`const sql = \`COALESCE("transactionStatus", '') NOT IN (:...statuses)\`;`,
		`const sql = \`UPPER(COALESCE("transactionStatus", ''::text)) <> 'PDNG'\`;`,
		"const html = '<>';",
		`query.andWhere(\`("transactionStatus" <> 'PDNG' OR "transactionStatus" IS NULL)\`);`,
		`const sql = \`WHERE (t."transactionStatus" IS NULL OR t."transactionStatus" NOT IN (:...statuses))\`;`,
		`query.andWhere(\`"transactionStatus" IS DISTINCT FROM 'PDNG'\`);`,
		`const sql = \`("transactionStatus" NOT IN ('PDNG', 'RJCT') OR "transactionStatus" IS NULL)\`;`,
		`const sql = \`("transactionStatus" <> :pending OR "transactionStatus" IS NULL)\`;`,
		`const sql = \`(UPPER(t."transactionStatus") <> 'PDNG' OR UPPER(t."transactionStatus") IS NULL)\`;`,
		`const sql = \`WHERE ("transactionStatus" <> 'PDNG') OR "transactionStatus" IS NULL\`;`,
		`const sql = \`WHERE ("transactionStatus" <> 'PDNG') OR ("transactionStatus" IS NULL)\`;`,
		`const sql = \`WHERE (("transactionStatus" NOT IN ('PDNG', 'RJCT')) OR "transactionStatus" IS NULL)\`;`,
	],
	invalid: [
		{code: `query.andWhere(\`"transactionStatus" <> 'PDNG'\`);`, errors: 1},
		{code: `const sql = "WHERE COALESCE(\\"amount\\", 0) > 0 AND \\"transactionStatus\\" != 'PDNG'";`, errors: 1},
		{code: `const sql = "WHERE \\"transactionStatus\\" NOT IN ('PDNG', 'RJCT')";`, errors: 1},
		{code: "repository.find({where: {transactionStatus: Not('PDNG')}});", errors: 1},
		{code: "query.andWhere('transaction.transactionStatus <> :pending', {pending: 'PDNG'});", errors: 1},
		{code: `query.andWhere(\`"transactionStatus" != 'BOOK'\`);`, errors: 1},
		{code: `const sql = \`"transactionStatus" NOT IN (:...statuses)\`;`, errors: 1},
		{code: `const sql = \`COALESCE("transactionStatus", 'PDNG') <> 'PDNG'\`;`, errors: 1},
		{code: `const sql = \`COALESCE("transactionStatus", 'PDNG'::text) <> 'PDNG'\`;`, errors: 1},
		{code: `const sql = \`COALESCE("transactionStatus", :fallback) <> 'PDNG'\`;`, errors: 1},
		{code: `const sql = \`COALESCE("transactionStatus", "bookingStatus") <> 'PDNG'\`;`, errors: 1},
		{code: 'repository.find({where: {transactionStatus: Not(status)}});', errors: 1},
		{code: `const sql = \`("transactionStatus" <> 'PDNG' OR "bookingStatus" IS NULL)\`;`, errors: 1},
		{code: `const sql = \`("transactionStatus" <> 'PDNG' AND "transactionStatus" IS NULL)\`;`, errors: 1},
		{code: `const sql = \`"transactionStatus" IS NULL AND "transactionStatus" <> 'PDNG'\`;`, errors: 1},
		{code: `const sql = \`b."transactionStatus" IS NULL OR "transactionStatus" <> 'PDNG'\`;`, errors: 1},
		{code: `const sql = \`COALESCE(NULLIF("transactionStatus", ''), 'PDNG') <> 'PDNG'\`;`, errors: 1},
		{
			code: `const sql = \`EXISTS (SELECT 1 FROM t WHERE "transactionStatus" <> 'PDNG') OR "transactionStatus" IS NULL\`;`,
			errors: 1,
		},
		{
			code: `const sql = \`("transactionStatus" <> 'PDNG') AND ("amount" > 0 OR "transactionStatus" IS NULL)\`;`,
			errors: 1,
		},
		{
			code: `const sql = \`"transactionStatus" <> 'PDNG' OR "transactionStatus" IS NULL AND "amount" > 0\`;`,
			errors: 1,
		},
	],
});

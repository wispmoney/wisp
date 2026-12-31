import * as tsParser from '@typescript-eslint/parser';
import {RuleTester} from 'eslint';
import path from 'node:path';

import wisp from './wisp';

const API = path.join(__dirname, '..');
const inApi = (file: string) => path.join(API, file);

const ruleTester = new RuleTester({languageOptions: {parser: tsParser}});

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
			code: "import {normalizeIban} from '@modules/banking/bank-text/iban';",
			filename: inApi('src/app/modules/file-import/parsers/formats/ofx.ts'),
		},
		{
			code: "import {checkedDate} from '../values/dates';",
			filename: inApi('src/app/modules/file-import/parsers/formats/ofx.ts'),
		},
		{
			code: "import {normalizeIban} from '../../../banking/bank-text/iban';",
			filename: inApi('src/app/modules/file-import/parsers/formats/ofx.ts'),
			options: [{allow: ['src/app/modules/banking/bank-text/iban']}],
		},
		{
			code: "import {BankAccount} from '../bank-account.entity';",
			filename: inApi('src/app/modules/banking/sync/x.service.ts'),
		},
		{
			code: "import {Public} from '@modules/auth/decorators/public.decorator';",
			filename: inApi('src/app/core/health/health.controller.ts'),
		},
	],
	invalid: [
		{
			code: "import {normalizeIban} from '../../../banking/bank-text/iban';",
			filename: inApi('src/app/modules/file-import/parsers/formats/ofx.ts'),
			errors: [{messageId: 'alias', data: {module: 'banking'}}],
		},
		{
			code: "import {BankAccount} from '../../../banking/bank-account.entity';",
			filename: inApi('src/app/modules/file-import/parsers/formats/ofx.ts'),
			options: [{allow: ['src/app/modules/banking/bank-text/iban']}],
			errors: [{messageId: 'alias', data: {module: 'banking'}}],
		},
		{
			code: "import contract from '../../modules/banking/categorization/contract.json';",
			filename: inApi('src/app/core/config/config.schema.ts'),
			errors: [{messageId: 'alias', data: {module: 'banking'}}],
		},
		{
			code: "export {Account} from '../../account/account.entity';",
			filename: inApi('src/app/modules/banking/sync/x.ts'),
			errors: [{messageId: 'alias', data: {module: 'account'}}],
		},
	],
});

ruleTester.run('wisp/service-errors', wisp.rules['service-errors'], {
	valid: [
		"throw new BankingAuthorizationStateError('state_superseded');",
		"throw new WispError(409, 'account_busy', MESSAGE);",
		'const error = new Error("kept for a cause");',
	],
	invalid: [
		{code: "throw new Error('Bank connection authorization was superseded.');", errors: 1},
		{code: "throw Error('superseded');", errors: 1},
	],
});

ruleTester.run('wisp/http-exceptions', wisp.rules['http-exceptions'], {
	valid: [
		"throw new WispError(403, 'bank_sync_not_enabled', MESSAGE);",
		"import {HttpException} from '@nestjs/common';\nif (error instanceof HttpException) throw error;",
		"import {Injectable} from '@nestjs/common';\nclass BankingSyncCooldownError extends Error {}",
		"import {ThrottlerException} from './throttler';\nthrow new ThrottlerException();",
		"import {Logger} from '@nestjs/common';\nconst logger = new Logger(BankImportService.name);",
	],
	invalid: [
		{code: "import {NotFoundException} from '@nestjs/common';\nthrow new NotFoundException(MESSAGE);", errors: 1},
		{
			code: "import {ConflictException as Conflict} from '@nestjs/common';\nclass AccountBusyError extends Conflict {}",
			errors: 1,
		},
		{
			code: "import {HttpException, HttpStatus} from '@nestjs/common';\nconst Busy = class extends HttpException {};\nthrow new HttpException(BODY, HttpStatus.CONFLICT);",
			errors: 2,
		},
	],
});

ruleTester.run('wisp/request-limits', wisp.rules['request-limits'], {
	valid: [
		"import {Throttle, minutes} from '@nestjs/throttler';",
		"import {REDIS} from '@core/redis/redis.constants';",
	],
	invalid: [
		{code: "import {SlidingWindowLimiter} from '@core/rate-limit/sliding-window-limiter';", errors: 1},
		{code: "import {SlidingWindowLimiter as Limiter} from '../rate-limit/sliding-window-limiter';", errors: 1},
		{code: "import {SkipThrottle, Throttle} from '@nestjs/throttler';", errors: 1},
		{code: "import {SkipThrottle as Unlimited} from '@nestjs/throttler';", errors: 1},
	],
});

ruleTester.run('wisp/demo-gates', wisp.rules['demo-gates'], {
	valid: [
		"import {ClaudeCalls} from '@core/anthropic/claude-calls.service';",
		'if (error instanceof Anthropic.APIError) throw error;',
		"import {EmailService} from '@core/email/email.service';",
	],
	invalid: [
		{code: 'const client = new Anthropic({apiKey});', errors: 1},
		{code: "import {ISendMailOptions, MailerService} from '@nestjs-modules/mailer';", errors: 1},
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
		"it('refuses a currency the ECB stopped publishing', () => {});",
		"expect(message).toBe('This link no longer works.');",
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
		{code: "it('sends an alert that no longer applies', () => {});", errors: 1},
		{code: "describe('No longer synced accounts', () => {});", errors: 1},
		{code: "it('reads the code instead of the description', () => {});", errors: 1},
		{code: 'it(`shows ${name} instead of its id`, () => {});', errors: 1},
		{code: "it.each([1])('drops %s when it no longer matches', check);", errors: 1},
	],
});

const typedRuleTester = new RuleTester({
	languageOptions: {
		parser: tsParser,
		parserOptions: {
			projectService: {allowDefaultProject: ['*.ts']},
			tsconfigRootDir: path.join(API, 'eslint-rules'),
		},
	},
});
const spied = (code: string) => ({
	filename: inApi('eslint-rules/spied.ts'),
	options: [{allow: ['Clock', 'Fetcher', 'globalThis.fetch', 'DateConstructor']}],
	code: `class Clock { now() {} }
class Fetcher { fetch() {} }
class SyncService { clock = new Clock(); run() {} }
declare const app: {get<T>(type: new () => T): T};
declare const service: SyncService;
${code}`,
});

typedRuleTester.run('wisp/spy-seams', wisp.rules['spy-seams'], {
	valid: [
		spied("jest.spyOn(app.get(Clock), 'now');"),
		spied("jest.spyOn(service.clock, 'now');"),
		spied("jest.spyOn(Fetcher.prototype, 'fetch').mockResolvedValue(undefined);"),
		spied("jest.spyOn(globalThis, 'fetch');"),
		spied("jest.spyOn(Date, 'now');"),
	],
	invalid: [
		{...spied("jest.spyOn(service, 'run');"), errors: [{messageId: 'seam', data: {target: 'SyncService.run'}}]},
		{...spied("jest.spyOn(app.get(SyncService), 'run');"), errors: 1},
		{...spied("jest.spyOn(SyncService.prototype, 'run');"), errors: 1},
		{...spied("jest.spyOn(service as unknown as {fetchAccounts(): void}, 'fetchAccounts');"), errors: 1},
		{...spied("jest.spyOn(service as any, 'run');"), errors: 1},
		{...spied("jest.spyOn(globalThis, 'setTimeout');"), errors: 1},
	],
});

ruleTester.run('wisp/row-rules', wisp.rules['row-rules'], {
	valid: [
		'const booked = `NOT ${sqlPending(alias)} AND NOT ${sqlHiddenAccount(account)}`;',
		'const counted = rows.filter((row) => !isInternalMovement(row) && !isPendingStatus(row.transactionStatus));',
		'const ownTransfers = \'("transaction"."ownTransferEvidence" IS NOT NULL)\';',
		'const response = {isHidden: account.isHidden};',
		"type Settings = Pick<BankAccount, 'isHidden'>;",
		'repository.update({id}, {financialEventType: null});',
		'repository.find({select: {financialEventType: true}, where: {...noFinancialEventCriteria()}});',
	],
	invalid: [
		{code: "const pending = status === 'PDNG';", errors: 1},
		{code: "const pending = status.toLowerCase() === 'pdng';", errors: 1},
		{code: 'const booked = `"transactionStatus" <> \'PDNG\'`;', errors: 1},
		{code: 'const shown = `NOT a."isHidden"`;', errors: 1},
		{code: 'const shown = accounts.filter((account) => !account.isHidden);', errors: 1},
		{code: 'repository.find({where: {isHidden: false}});', errors: 1},
		{code: 'const counted = `"transaction"."financialEventType" IS NULL`;', errors: 1},
		{code: 'const counted = `"transaction"."ownTransferEvidence" IS NULL`;', errors: 1},
		{code: 'const exchange = `"financialEventType" = \'CURRENCY_EXCHANGE\'`;', errors: 1},
		{code: "const exchange = row.financialEventType === 'CURRENCY_EXCHANGE';", errors: 1},
		{code: 'repository.find({where: {financialEventType: IsNull()}});', errors: 1},
		{code: 'const pending = `UPPER("transactionStatus") = \'pdng\'`;', errors: 1},
		{code: 'const counted = `"transaction"."financialEventType"\n\t\t\tIS NOT NULL`;', errors: 1},
		{code: 'repository.update({id, financialEventType: IsNull()}, {categoryInputHash});', errors: 1},
		{code: 'repository.findBy({bankAccount: {isHidden: false}});', errors: 1},
		{code: "repository.countBy({transactionStatus: Not('PDNG'.toLowerCase())});", errors: 2},
		{code: 'repository.find({where: [{ownTransferEvidence: IsNull()}]});', errors: 1},
		{code: 'repository.findBy([{bankAccountId}, {financialEventType: IsNull()}]);', errors: 1},
		{code: "query.andWhere({transactionStatus: Not('BOOK')});", errors: 1},
		{code: 'query.orWhere({bankAccount: {isHidden: false}});', errors: 1},
		{code: 'query.orWhere([{financialEventType: IsNull()}, {id}]);', errors: 1},
	],
});

ruleTester.run('wisp/account-bank', wisp.rules['account-bank'], {
	valid: [
		'const bank = accountBank(account);',
		"type Connection = Pick<BankConnection, 'provider' | 'aspspName'>;",
		'const connection = {aspspName: name};',
	],
	invalid: [
		{code: 'const bank = account.bankConnection.aspspName;', errors: 1},
		{code: 'const rows = `SELECT c."aspspName" AS "bank" FROM "bank_connections" c`;', errors: 1},
		{code: "query.addSelect('connection.aspspName', 'bankName');", errors: 1},
		{code: 'const bank = bankNameSpelling(name);', errors: 1},
		{code: 'const bank = ({bankConnection: {aspspName}}) => aspspName;', errors: 1},
	],
});

ruleTester.run('wisp/raw-sql', wisp.rules['raw-sql'], {
	valid: [
		'const rows = await repository.find({where: {accountId}});',
		"const rows = await manager.createQueryBuilder(Tag, 'tag').where('tag.accountId = :accountId', {accountId}).getMany();",
		'const request = {query: filter};',
	],
	invalid: [
		{
			code: 'const rows = await manager.query(\'SELECT "id" FROM "tags" WHERE "accountId" = $1\', [accountId]);',
			errors: 1,
		},
		{code: 'const [{count}] = await this.dataSource.query<[{count: number}]>(sql, [accountId]);', errors: 1},
		{code: 'const {affected} = await rawQuery(manager, \'DELETE FROM "tags" WHERE "id" = $1\', [id]);', errors: 1},
	],
});

ruleTester.run('wisp/owner-join', wisp.rules['owner-join'], {
	valid: [
		'const rows = `SELECT t."id" FROM "bank_transactions" t WHERE ${ownedTransactionSql(\'$1\', \'t."id"\')}`;',
		'const owners = `SELECT c."accountId" FROM "bank_connections" c GROUP BY c."accountId"`;',
		"repository.createQueryBuilder('connection').leftJoinAndSelect('connection.accounts', 'account').where('connection.accountId = :accountId', {accountId}).getMany();",
		"repository.createQueryBuilder('connection').where(':accountId = connection.accountId', {accountId}).getMany();",
		"repository.createQueryBuilder(BankConnection, 'connection').where('connection.accountId = :accountId', {accountId}).getMany();",
		"manager.createQueryBuilder(BankConnection, 'connection', queryRunner).where('connection.accountId = :accountId', {accountId}).getMany();",
		"repository.createQueryBuilder('connection', queryRunner).where('connection.accountId = :accountId', {accountId}).getMany();",
		'const tags = `FROM "bank_connections" c JOIN "tags" tc ON tc."accountId" = $1`;',
	],
	invalid: [
		{
			code: 'const rows = `SELECT a."id" FROM "bank_accounts" a JOIN "bank_connections" c ON c."id" = a."bankConnectionId" WHERE c."accountId" = $1`;',
			errors: 1,
		},
		{code: 'const owned = `WHERE connection."accountId" = ${placeholder} AND account."isActive"`;', errors: 1},
		{code: 'const owned = \'"connection"."accountId" = ANY($1::uuid[])\';', errors: 1},
		{code: 'const owned = `connection."accountId" IN (${owners})`;', errors: 1},
		{code: "query.where('connection.accountId = :accountId', {accountId});", errors: 1},
		{
			code: "repository.createQueryBuilder('transaction').innerJoin('transaction.bankAccount', 'bankAccount').innerJoin('bankAccount.bankConnection', 'connection').where('connection.accountId = :accountId', {accountId});",
			errors: 1,
		},
		{
			code: "repository.createQueryBuilder('run').innerJoin('run.bankConnection', 'bankConnection').andWhere('bankConnection.accountId = :accountId', {accountId});",
			errors: 1,
		},
		{
			code: "repository.createQueryBuilder('transaction').where('connection.\"accountId\" = :accountId', {accountId});",
			errors: 1,
		},
		{code: 'const owned = `WHERE "bank_connections"."accountId" = $1`;', errors: 1},
		{
			code: 'const sameOwner = `JOIN "bank_connections" connection ON connection."accountId" = hide."accountId"`;',
			errors: 1,
		},
		{code: 'const owner = `FROM "bank_connections" c JOIN "accounts" o ON o."id" = c."accountId"`;', errors: 1},
		{code: 'const owned = `WHERE $1 = connection."accountId"`;', errors: 1},
		{code: 'const owned = `FROM bank_connections bc WHERE bc."accountId" = $1`;', errors: 1},
		{
			code: 'const owned = `JOIN "bank_connections" AS conn ON conn."id" = a."bankConnectionId" WHERE conn."accountId" = ANY($1::uuid[])`;',
			errors: 1,
		},
		{
			code: 'const owned = `FROM "bank_connections" owner_row ${joins} WHERE owner_row."accountId" = ${ownerId}`;',
			errors: 1,
		},
		{code: 'const owned = `WHERE owned_connection."accountId" = ${ownerIdPlaceholder}`;', errors: 1},
		{
			code: 'const owned = `"bankConnectionId" IN (SELECT "id" FROM "bank_connections" WHERE "accountId" = $2 AND "provider" = $3)`;',
			errors: 1,
		},
	],
});

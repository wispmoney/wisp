import {InjectQueue} from '@nestjs/bullmq';
import {Injectable, Logger, OnApplicationBootstrap} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import type {ExampleMerchant} from '@wisp/contracts';
import {Queue} from 'bullmq';
import {createHash} from 'node:crypto';
import {Brackets, DataSource, EntityManager, In, IsNull, LessThanOrEqual, Or, Repository} from 'typeorm';

import {ConfigurationService} from '@core/config/config.service';
import {rawQuery} from '@core/database/raw-query';
import {safeErrorName} from '@core/errors/safe-error-name';
import {addAccountJob} from '@core/queue/add-account-job';
import {bootstrapJobScheduler} from '@core/queue/job-scheduler';
import {isDemoSql} from '@modules/account/demo-account';

import {BankConnection} from '../bank-connection.entity';
import {isInternalMovement, sqlInternalMovement} from '../bank-transaction-row-rules';
import {BankTransaction} from '../bank-transaction.entity';
import {chunkArray} from '../banking.utils';
import {
	toBankTransactionCategorizationInput,
	toCategorizationSearch,
	toMerchantIdentificationName,
} from '../categorization/bank-transaction-categorization-input';
import {BankTransactionCategorizationUnavailableError} from '../categorization/bank-transaction-categorization.provider';
import {
	MerchantIdentification,
	MerchantIdentificationInput,
	MerchantSiteCheckInput,
	MerchantSiteVerdict,
} from '../categorization/bank-transaction-categorization.types';
import {
	getBankTransactionMerchantKey,
	getMerchantKeyName,
	getMerchantKeysForName,
	isTransferDescriptionMerchantKey,
} from '../categorization/bank-transaction-merchant-key';
import {AiLimitsService} from '../categorization/limits/ai-limits.service';
import {ClaudeBankTransactionCategorizationProvider} from '../categorization/providers/claude-bank-transaction-categorization.provider';
import merchantContract from '../categorization/providers/claude-merchant-contract.json';
import siteContract from '../categorization/providers/claude-merchant-site-contract.json';
import {merchantLogoNotFound} from '../errors/banking.error';
import {ownedBankAccountSql} from '../owned-rows-sql';
import {LogoDevClient} from './logo-dev.client';
import {toMerchantDomain} from './merchant-domain';
import {findLogoColor} from './merchant-logo-color';
import {
	CHECK_MERCHANT_SITES_JOB,
	FETCH_MERCHANT_LOGO_JOB,
	FILL_MERCHANT_LOGO_COLORS_JOB,
	IDENTIFY_MERCHANTS_JOB,
	MERCHANT_LOGO_QUEUE,
	MERCHANT_LOGO_RECONCILE_SCHEDULER_ID,
	RECONCILE_MERCHANT_LOGOS_JOB,
} from './merchant-logo-queue.constants';
import {MERCHANT_LOGO_STATUSES, MerchantLogo} from './merchant-logo.entity';
import {
	Homepage,
	MERCHANT_LOGO_SIZE,
	MIN_ICON_SIZE,
	MerchantLogoImage,
	chooseMerchantLogos,
	encodeMerchantLogo,
	iconCandidates,
	isAdvertPicture,
	isDomainSaleAddress,
	isPlatformDefaultIcon,
	needsSiteCheck,
	parseHomepage,
	parseManifestIcons,
} from './merchant-site';
import {MerchantSiteError, MerchantSiteFetcher, toPublicHttpsUrl} from './merchant-site-fetcher';
import {MERCHANT_STATUSES, Merchant} from './merchant.entity';

export type IdentifyMerchantsJobData = {merchantIds: string[]};
export type FetchMerchantLogoJobData = {logoId: string};
export type CheckMerchantSitesJobData = {accountId: string};
export type MerchantLogoJobData =
	IdentifyMerchantsJobData | FetchMerchantLogoJobData | CheckMerchantSitesJobData | Record<string, never>;

const BATCH_SIZE = merchantContract.maxMerchants;
const COLOR_BATCH_SIZE = 20;
const MAX_ATTEMPTS = 3;
const RECONCILE_INTERVAL_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_DELAYS_MS = [DAY_MS, 3 * DAY_MS];
const MISSING_RECHECK_MS = 30 * DAY_MS;
const READY_REFRESH_MS = 180 * DAY_MS;
const HOMEPAGE_BYTES = 512 * 1024;
const MANIFEST_BYTES = 64 * 1024;
const ICON_BYTES = 1024 * 1024;
const FAVICON_SERVICE_URL = 'https://icons.duckduckgo.com/ip3/';

const {PENDING, IDENTIFIED, NONE} = MERCHANT_STATUSES;
const WAITING = 'WAITING';
const {READY, MISSING} = MERCHANT_LOGO_STATUSES;

function failedFetchStatus(keepStored: boolean, parked: boolean, exhausted: boolean): MerchantLogo['status'] {
	if (keepStored && !parked) return READY;
	return exhausted ? MISSING : PENDING;
}

type OpenedPage = {homepage: Homepage | null; parked: boolean};
type SiteText = Pick<MerchantLogo, 'siteNames' | 'siteDescription' | 'siteLanguage'>;
type SourcedIcon = MerchantLogoImage & {source: string};

function largerIcon(current: SourcedIcon | null, candidate: SourcedIcon | null): SourcedIcon | null {
	return candidate && candidate.size > (current?.size ?? 0) ? candidate : current;
}

function siteTextOf(homepage: Homepage | null): SiteText {
	return {
		siteNames: homepage?.names ?? [],
		siteDescription: homepage?.description ?? null,
		siteLanguage: homepage?.language ?? null,
	};
}

function siteTextVersion({siteNames, siteDescription, siteLanguage}: SiteText): string {
	return createHash('sha256')
		.update(JSON.stringify([siteNames, siteDescription, siteLanguage]))
		.digest('hex');
}

function oneAccountPerCall(merchants: Merchant[]): Merchant[] {
	return merchants.filter(({accountId}) => accountId === merchants[0]?.accountId);
}

function logoPath(id: string, version: string): string {
	return `/merchant-logos/${id}/${version}`;
}

@Injectable()
export class MerchantLogoService implements OnApplicationBootstrap {
	private readonly logger = new Logger(MerchantLogoService.name);

	constructor(
		@InjectRepository(Merchant) private readonly merchants: Repository<Merchant>,
		@InjectRepository(MerchantLogo) private readonly logos: Repository<MerchantLogo>,
		@InjectRepository(BankTransaction) private readonly transactions: Repository<BankTransaction>,
		@InjectQueue(MERCHANT_LOGO_QUEUE) private readonly queue: Queue<MerchantLogoJobData>,
		private readonly dataSource: DataSource,
		private readonly configurationService: ConfigurationService,
		private readonly provider: ClaudeBankTransactionCategorizationProvider,
		private readonly fetcher: MerchantSiteFetcher,
		private readonly logoDev: LogoDevClient,
		private readonly aiLimits: AiLimitsService,
	) {}

	private isEnabled(): boolean {
		return this.configurationService.get('MERCHANT_LOGOS_ENABLED');
	}

	private canAcquire(): boolean {
		return this.isEnabled() && !this.configurationService.get('MERCHANT_LOGOS_CACHED_ONLY');
	}

	async onApplicationBootstrap(): Promise<void> {
		const scheduled = await bootstrapJobScheduler(
			this.queue,
			{
				schedulerId: MERCHANT_LOGO_RECONCILE_SCHEDULER_ID,
				jobName: RECONCILE_MERCHANT_LOGOS_JOB,
				everyMs: RECONCILE_INTERVAL_MS,
			},
			{enabled: this.canAcquire(), configurationService: this.configurationService, logger: this.logger},
		);
		if (this.isEnabled() && this.configurationService.get('NODE_ENV') !== 'test')
			await this.enqueueSafely(FILL_MERCHANT_LOGO_COLORS_JOB);
		if (scheduled) await this.enqueueSafely(RECONCILE_MERCHANT_LOGOS_JOB);
	}

	async enqueueForOwnerSafely(accountId: string, transactionIds?: readonly string[]): Promise<void> {
		if (!this.canAcquire()) return;
		try {
			await this.addMerchants(accountId, transactionIds);
			await this.enqueuePendingIdentifications(accountId);
		} catch (error) {
			this.logger.warn(`Merchant logo enqueue failed: ${safeErrorName(error)}`);
		}
	}

	async addKnownMerchants(
		manager: EntityManager,
		accountId: string,
		known: readonly ExampleMerchant[],
	): Promise<MerchantLogo['id'][]> {
		const domains = known.flatMap(({domain}) => domain ?? []).sort();
		if (domains.length > 0)
			await manager
				.createQueryBuilder()
				.insert()
				.into(MerchantLogo)
				.values(domains.map((domain) => ({domain})))
				.orIgnore()
				.execute();
		const logos = await manager
			.getRepository(MerchantLogo)
			.find({select: {id: true, domain: true, status: true}, where: {domain: In(domains)}});
		const logoIds = new Map(logos.map(({id, domain}) => [domain, id]));
		await manager
			.createQueryBuilder()
			.insert()
			.into(Merchant)
			.values(
				known.flatMap(({name, domain}) => {
					const key = getMerchantKeyName(
						getBankTransactionMerchantKey({counterpartyName: name, creditDebitIndicator: 'DBIT'}),
					);
					if (!key) return [];
					return domain
						? {
								accountId,
								key,
								status: IDENTIFIED,
								kind: 'BUSINESS' as const,
								brand: name,
								company: name,
								domain,
								domainConfident: true,
								logoId: logoIds.get(domain),
							}
						: {accountId, key, status: NONE, kind: 'BUSINESS' as const};
				}),
			)
			.orIgnore()
			.execute();
		return logos.filter(({status}) => status === PENDING).map(({id}) => id);
	}

	async enqueueLogosSafely(logoIds: readonly MerchantLogo['id'][]): Promise<void> {
		if (!this.canAcquire()) return;
		try {
			for (const logoId of logoIds) await this.enqueueLogo(logoId);
		} catch (error) {
			this.logger.warn(`Merchant logo enqueue failed: ${safeErrorName(error)}`);
		}
	}

	async reconcile(): Promise<void> {
		if (!this.canAcquire()) return;
		const owners = await this.dataSource
			.getRepository(BankConnection)
			.createQueryBuilder('connection')
			.select('DISTINCT connection.accountId', 'accountId')
			.innerJoin('connection.account', 'owner', `NOT (${isDemoSql('owner')})`)
			.getRawMany<{accountId: string}>();
		for (const {accountId} of owners) await this.addMerchants(accountId);
		await this.enqueuePendingIdentifications();
		const due = await this.logos.find({
			select: {id: true},
			where: [{retryAfter: LessThanOrEqual(new Date())}, {status: PENDING, retryAfter: IsNull()}],
			take: 200,
		});
		for (const {id} of due) await this.enqueueLogo(id);
		await this.enqueueDueSiteChecks();
		await this.enqueueSafely(FILL_MERCHANT_LOGO_COLORS_JOB);
	}

	async identifyMerchants(merchantIds: readonly string[]): Promise<void> {
		if (!this.canAcquire()) return;
		const ids = In([...new Set(merchantIds)].slice(0, BATCH_SIZE));
		const found = await this.merchants.find({
			where: {id: ids, status: PENDING, retryAfter: Or(IsNull(), LessThanOrEqual(new Date()))},
			order: {id: 'ASC'},
		});
		const merchants = oneAccountPerCall(found);
		if (merchants.length > 0 && (await this.aiLimits.freePoolStopped(merchants[0].accountId))) return;
		const byId = new Map(merchants.map((merchant) => [merchant.id, merchant]));
		const evidence = await this.evidenceRows(merchants);
		const inputs: MerchantIdentificationInput[] = [];
		for (const merchant of merchants) {
			const input = this.toIdentificationInput(merchant, evidence.get(merchant.key) ?? []);
			if (input === WAITING) continue;
			if (input) inputs.push(input);
			else
				await this.merchants.update(
					{id: merchant.id, accountId: merchant.accountId, status: PENDING},
					{status: NONE},
				);
		}
		if (!inputs.length) return;
		let results;
		try {
			results = await this.provider.identifyMerchants(inputs, merchants[0].accountId);
		} catch (error) {
			if (error instanceof BankTransactionCategorizationUnavailableError) return;
			for (const {correlationId} of inputs) await this.recordFailedIdentification(correlationId);
			return;
		}
		for (const result of results) {
			const merchant = byId.get(result.correlationId)!;
			const named = result.kind === 'BUSINESS' || result.kind === 'PAYMENT_SERVICE';
			const status = named && result.brand ? IDENTIFIED : NONE;
			const domain = toMerchantDomain(result.domain);
			const logo = status === IDENTIFIED && domain ? await this.findOrCreateLogo(domain) : null;
			const company = status === IDENTIFIED ? await this.identifiedCompany(result, merchant.accountId) : null;
			await this.dataSource.transaction(async (manager) => {
				const {affected} = await manager.update(
					Merchant,
					{id: merchant.id, accountId: merchant.accountId, status: PENDING},
					{
						status,
						kind: result.kind,
						brand: result.brand,
						company,
						domain,
						domainConfident: !!domain && result.domainConfident,
						logoId: logo?.id ?? null,
						siteVerdict: null,
						checkedSiteTextVersion: null,
						attempts: 0,
						retryAfter: null,
					},
				);
				if (affected && merchant.kind !== result.kind)
					await manager
						.createQueryBuilder()
						.insert()
						.into('bank_history_changes', ['accountId', 'transactionId'])
						.values({accountId: merchant.accountId, transactionId: () => 'txid_current()'})
						.orIgnore()
						.execute();
			});
			if (logo?.status === PENDING) await this.enqueueLogo(logo.id);
			if (logo?.status === READY) await this.enqueueDueSiteChecks(logo.id);
		}
	}

	async checkSites(accountId: string): Promise<void> {
		if (!this.canAcquire()) return;
		const due = await this.dueSiteChecks().andWhere('merchant.accountId = :accountId', {accountId}).getMany();
		for (const clear of due.filter((merchant) => !needsSiteCheck(merchant)))
			await this.settleSiteCheck(clear, null);
		for (const batch of chunkArray(due.filter(needsSiteCheck), siteContract.maxMerchants))
			if (!(await this.askAboutSites(accountId, batch))) return;
	}

	async fetchLogo(logoId: string): Promise<void> {
		if (!this.canAcquire()) return;
		const logo = await this.logos
			.createQueryBuilder('logo')
			.addSelect('logo.image')
			.where('logo.id = :logoId', {logoId})
			.getOne();
		if (!logo || (logo.retryAfter && logo.retryAfter > new Date())) return;
		if (!toMerchantDomain(logo.domain)) {
			await this.logos.update(logo.id, {status: MISSING, attempts: 0, retryAfter: null});
			return;
		}
		const origin = `https://${logo.domain}/`;
		const {homepage, parked} = await this.openHomepage(origin, logo.domain);
		const keepStored = logo.status === READY && !(logo.image && (await isAdvertPicture(logo.image)));
		const keepConfirmed = !homepage && keepStored && logo.homepageLoaded;
		let icon: SourcedIcon | null = null;
		let askLogoDevAfterMs: number | null = null;
		if (!parked) {
			const logoDev = await this.logoDev.findLogo(logo.domain);
			if (logoDev.status === 'later') askLogoDevAfterMs = logoDev.retryAfterMs;
			if (logoDev.status === 'found' && logoDev.size >= MIN_ICON_SIZE) {
				const image = await this.fetchIconFrom(logoDev.url);
				if (image) icon = {...image, size: logoDev.size, source: logoDev.url.split('?')[0]};
			}
			if (keepConfirmed) {
				if ((icon?.size ?? 0) < (logo.sourceSize ?? 0)) icon = null;
			} else {
				if ((icon?.size ?? 0) < MERCHANT_LOGO_SIZE)
					icon = largerIcon(icon, await this.fetchSiteIcon(homepage, origin));
				if ((icon?.size ?? 0) < MERCHANT_LOGO_SIZE)
					icon = largerIcon(icon, await this.fetchIconFrom(`${FAVICON_SERVICE_URL}${logo.domain}.ico`));
			}
		}
		const now = new Date();
		const siteText = keepConfirmed ? logo : siteTextOf(homepage);
		const site = {
			homepageLoaded: !!homepage || keepConfirmed,
			siteNames: siteText.siteNames,
			siteDescription: siteText.siteDescription,
			siteLanguage: siteText.siteLanguage,
			siteTextVersion: siteTextVersion(siteText),
		};
		if (icon) {
			const refreshMs = askLogoDevAfterMs ?? (homepage ? READY_REFRESH_MS : MISSING_RECHECK_MS);
			const version = createHash('sha256').update(icon.png).digest('hex');
			await this.logos.update(logo.id, {
				status: READY,
				image: icon.png,
				version,
				mainColor: await this.findColor(logo.id, icon.png),
				mainColorVersion: version,
				sourceUrl: icon.source,
				sourceSize: icon.size,
				monochrome: icon.monochrome,
				...site,
				attempts: 0,
				fetchedAt: now,
				retryAfter: new Date(now.getTime() + refreshMs),
			});
			await this.enqueueDueSiteChecks(logo.id);
			return;
		}
		const attempts = logo.attempts + 1;
		const exhausted = attempts >= MAX_ATTEMPTS || parked;
		await this.logos.update(logo.id, {
			...site,
			status: failedFetchStatus(keepStored, parked, exhausted),
			attempts: exhausted ? 0 : attempts,
			fetchedAt: now,
			retryAfter: new Date(
				now.getTime() + (askLogoDevAfterMs ?? (exhausted ? MISSING_RECHECK_MS : RETRY_DELAYS_MS[attempts - 1])),
			),
		});
		await this.enqueueDueSiteChecks(logo.id);
	}

	async fillColors(): Promise<void> {
		if (!this.isEnabled()) return;
		const logos = await this.logos
			.createQueryBuilder('logo')
			.select(['logo.id', 'logo.version'])
			.addSelect('logo.image')
			.where('logo.status = :ready AND logo.version IS NOT NULL', {ready: READY})
			.andWhere('logo.mainColorVersion IS DISTINCT FROM logo.version')
			.limit(COLOR_BATCH_SIZE)
			.getMany();
		for (const {id, version, image} of logos) {
			const mainColor = image && (await this.findColor(id, image));
			await this.logos.update({id, version: version!}, {mainColor, mainColorVersion: version});
		}
		if (logos.length === COLOR_BATCH_SIZE) await this.enqueueSafely(FILL_MERCHANT_LOGO_COLORS_JOB);
	}

	async getLogoUrls(...query: Parameters<MerchantLogoService['getLogos']>): Promise<Map<string, string>> {
		const logos = await this.getLogos(...query);
		return new Map([...logos].map(([id, {url}]) => [id, url]));
	}

	async getLogos(
		accountId: string,
		transactions: readonly Pick<
			BankTransaction,
			'id' | 'merchantKey' | 'ownTransferEvidence' | 'financialEventType'
		>[],
		manager: EntityManager,
	): Promise<Map<string, {url: string; color: string | null}>> {
		const shown = new Map<string, {url: string; color: string | null}>();
		if (!this.isEnabled()) return shown;
		const merchantRows = transactions.filter((transaction) => !isInternalMovement(transaction));
		const keys = [...new Set(merchantRows.map(({merchantKey}) => getMerchantKeyName(merchantKey)))].filter(
			(key): key is string => key !== null,
		);
		if (!keys.length) return shown;
		const merchants = await manager
			.getRepository(Merchant)
			.createQueryBuilder('merchant')
			.leftJoinAndSelect('merchant.logo', 'logo')
			.where('merchant.accountId = :accountId AND merchant.status = :identified', {
				accountId,
				identified: IDENTIFIED,
			})
			.andWhere(
				new Brackets((query) =>
					query.where('merchant.key IN (:...keys)', {keys}).orWhere('logo.status = :ready', {ready: READY}),
				),
			)
			.getMany();
		const chosen = chooseMerchantLogos(merchants);
		const colors = new Map(
			merchants.flatMap(({logo}) =>
				logo && logo.mainColorVersion === logo.version ? [[logo.id, logo.mainColor] as const] : [],
			),
		);
		for (const transaction of merchantRows) {
			const key = getMerchantKeyName(transaction.merchantKey);
			const logo = key ? chosen.get(key) : undefined;
			if (logo)
				shown.set(transaction.id, {
					url: logoPath(logo.id, logo.version),
					color: colors.get(logo.id) ?? null,
				});
		}
		return shown;
	}

	async getLogoImage(accountId: string, logoId: string, version: string): Promise<Buffer> {
		if (!this.isEnabled()) throw merchantLogoNotFound();
		const logo = await this.logos
			.createQueryBuilder('logo')
			.addSelect('logo.image')
			.innerJoin(Merchant, 'merchant', 'merchant."logoId" = logo.id')
			.where('logo.id = :logoId AND logo.version = :version AND logo.status = :ready', {
				logoId,
				version,
				ready: READY,
			})
			.andWhere('merchant."accountId" = :accountId AND merchant.status = :identified', {
				accountId,
				identified: IDENTIFIED,
			})
			.limit(1)
			.getOne();
		if (!logo?.image) throw merchantLogoNotFound();
		return logo.image;
	}

	private async addMerchants(accountId: string, transactionIds?: readonly string[]): Promise<void> {
		await rawQuery(
			this.dataSource.manager,
			`INSERT INTO merchants ("accountId", key)
			SELECT DISTINCT $1::uuid, merchant.name
			FROM bank_transactions t
			CROSS JOIN LATERAL (SELECT substring(t."merchantKey" from position(':' in t."merchantKey") + 1) AS name) merchant
			WHERE ${ownedBankAccountSql('$1', 't."bankAccountId"')} AND ($2::uuid[] IS NULL OR t.id = ANY($2::uuid[]))
				AND NOT ${sqlInternalMovement('t')}
				AND merchant.name <> ''
			ON CONFLICT ("accountId", key) DO NOTHING`,
			[accountId, transactionIds ?? null],
		);
	}

	private async enqueuePendingIdentifications(accountId?: string): Promise<void> {
		const pending = await this.merchants.find({
			select: {id: true, accountId: true},
			where: {
				...(accountId && {accountId}),
				status: PENDING,
				retryAfter: Or(IsNull(), LessThanOrEqual(new Date())),
				account: {demoLastUsedAt: IsNull()},
			},
			order: {id: 'ASC'},
		});
		const byOwner = new Map<string, Merchant[]>();
		for (const merchant of pending) {
			const owned = byOwner.get(merchant.accountId) ?? [];
			owned.push(merchant);
			byOwner.set(merchant.accountId, owned);
		}
		for (const batch of [...byOwner.values()].flatMap((owned) => chunkArray(owned, BATCH_SIZE))) {
			const merchantIds = batch.map(({id}) => id);
			await this.queue.add(
				IDENTIFY_MERCHANTS_JOB,
				{merchantIds},
				{
					jobId: `identify-${createHash('sha256').update(merchantIds.join(',')).digest('hex').slice(0, 32)}`,
					removeOnComplete: true,
					removeOnFail: true,
				},
			);
		}
	}

	private dueSiteChecks() {
		return this.merchants
			.createQueryBuilder('merchant')
			.innerJoinAndSelect('merchant.logo', 'logo')
			.innerJoin('merchant.account', 'owner', `NOT (${isDemoSql('owner')})`)
			.where('merchant.status = :identified AND logo.status = :ready', {identified: IDENTIFIED, ready: READY})
			.andWhere('logo.siteTextVersion IS DISTINCT FROM merchant.checkedSiteTextVersion')
			.andWhere('(merchant.retryAfter IS NULL OR merchant.retryAfter <= :now)', {now: new Date()});
	}

	private async enqueueDueSiteChecks(logoId?: string): Promise<void> {
		const due = this.dueSiteChecks().select('DISTINCT merchant.accountId', 'accountId');
		if (logoId) due.andWhere('logo.id = :logoId', {logoId});
		for (const {accountId} of await due.getRawMany<{accountId: string}>())
			await addAccountJob(this.dataSource.manager, accountId, () =>
				this.queue.add(
					CHECK_MERCHANT_SITES_JOB,
					{accountId},
					{jobId: `sites-${accountId}`, removeOnComplete: true, removeOnFail: true},
				),
			);
	}

	private async askAboutSites(accountId: string, merchants: readonly Merchant[]): Promise<boolean> {
		if (await this.aiLimits.freePoolStopped(accountId)) return false;
		const evidence = await this.evidenceRows(merchants);
		const inputs: MerchantSiteCheckInput[] = [];
		for (const merchant of merchants) {
			const input = this.toIdentificationInput(merchant, evidence.get(merchant.key) ?? []);
			if (!input || input === WAITING) continue;
			const {siteNames: names, siteDescription: description, siteLanguage: language} = merchant.logo!;
			inputs.push({
				correlationId: merchant.id,
				name: input.name,
				brand: merchant.brand!,
				domain: merchant.domain!,
				place: input.location,
				site: {names, description, language},
			});
		}
		if (!inputs.length) return true;
		const byId = new Map(merchants.map((merchant) => [merchant.id, merchant]));
		let results;
		try {
			results = await this.provider.checkMerchantSites(inputs, accountId);
		} catch (error) {
			if (error instanceof BankTransactionCategorizationUnavailableError) return false;
			for (const {correlationId} of inputs) await this.recordFailedSiteCheck(byId.get(correlationId)!);
			return true;
		}
		for (const {correlationId, verdict} of results) await this.settleSiteCheck(byId.get(correlationId)!, verdict);
		return true;
	}

	private async settleSiteCheck(merchant: Merchant, verdict: MerchantSiteVerdict | null): Promise<void> {
		await this.merchants.update(
			{id: merchant.id, accountId: merchant.accountId},
			{
				...(verdict && {siteVerdict: verdict}),
				checkedSiteTextVersion: merchant.logo!.siteTextVersion,
				attempts: 0,
				retryAfter: null,
			},
		);
	}

	private async recordFailedSiteCheck(merchant: Merchant): Promise<void> {
		const attempts = merchant.attempts + 1;
		if (attempts >= MAX_ATTEMPTS) return this.settleSiteCheck(merchant, null);
		await this.merchants.update(
			{id: merchant.id, accountId: merchant.accountId},
			{attempts, retryAfter: new Date(Date.now() + RETRY_DELAYS_MS[attempts - 1])},
		);
	}

	private async openHomepage(origin: string, domain: string): Promise<OpenedPage> {
		const opened = await this.openPage(origin, domain);
		const next = opened.homepage?.scriptRedirect;
		if (opened.parked || !next) return opened;
		return {...opened, parked: (await this.openPage(next, domain)).parked};
	}

	private async openPage(url: string, domain: string): Promise<OpenedPage> {
		try {
			const page = await this.fetcher.fetch(url, {
				accept: 'text/html,application/xhtml+xml',
				maxBytes: HOMEPAGE_BYTES,
				truncate: true,
			});
			const homepage = parseHomepage(page.bytes.toString('utf8'), page.url);
			return {homepage, parked: homepage.parked || isDomainSaleAddress(page.url, domain)};
		} catch (error) {
			const reached = error instanceof MerchantSiteError ? error.url : undefined;
			return {homepage: null, parked: !!reached && isDomainSaleAddress(reached, domain)};
		}
	}

	private async fetchSiteIcon(homepage: Homepage | null, origin: string): Promise<SourcedIcon | null> {
		const manifest = homepage?.manifest
			? await this.fetcher
					.fetch(homepage.manifest.replace(/^http:/i, 'https:'), {
						accept: 'application/manifest+json,application/json',
						maxBytes: MANIFEST_BYTES,
					})
					.then(
						(response) =>
							parseManifestIcons(response.bytes.toString('utf8'), response.url, new URL(origin).hostname),
						() => [],
					)
			: [];
		let best: SourcedIcon | null = null;
		for (const url of iconCandidates(homepage, origin, manifest)) {
			best = largerIcon(best, await this.fetchIconFrom(url));
			if ((best?.size ?? 0) >= MERCHANT_LOGO_SIZE) break;
		}
		return best;
	}

	private async fetchIconFrom(url: string): Promise<SourcedIcon | null> {
		try {
			const response = await this.fetcher.fetch(toPublicHttpsUrl(url).href, {
				accept: 'image/*',
				maxBytes: ICON_BYTES,
			});
			if (isPlatformDefaultIcon(response.url)) return null;
			return {...(await encodeMerchantLogo(response.bytes)), source: response.url};
		} catch {
			return null;
		}
	}

	private async findColor(logoId: string, image: Buffer): Promise<string | null> {
		try {
			return await findLogoColor(image);
		} catch (error) {
			this.logger.warn(`Merchant logo ${logoId} has no readable colour: ${safeErrorName(error)}`);
			return null;
		}
	}

	private async enqueueSafely(jobName: string): Promise<void> {
		try {
			await this.queue.add(jobName, {}, {removeOnComplete: true, removeOnFail: true});
		} catch (error) {
			this.logger.warn(`Merchant logo job ${jobName} enqueue failed: ${safeErrorName(error)}`);
		}
	}

	private async enqueueLogo(logoId: string): Promise<void> {
		await this.queue.add(
			FETCH_MERCHANT_LOGO_JOB,
			{logoId},
			{jobId: `logo-${logoId}`, removeOnComplete: true, removeOnFail: true},
		);
	}

	private async identifiedCompany(
		{kind, brand, company}: MerchantIdentification,
		accountId: string,
	): Promise<string | null> {
		if (kind === 'PAYMENT_SERVICE') return brand;
		const sibling = await this.merchants
			.createQueryBuilder('merchant')
			.select('merchant.company', 'company')
			.where('merchant.accountId = :accountId', {accountId})
			.andWhere('merchant.status = :identified', {identified: IDENTIFIED})
			.andWhere('merchant.company IS NOT NULL')
			.andWhere('lower(btrim(merchant.brand)) = lower(btrim(:brand))', {brand})
			.orderBy('merchant.createdAt')
			.addOrderBy('merchant.id')
			.limit(1)
			.getRawOne<{company: string}>();
		return sibling?.company ?? company ?? brand;
	}

	private async findOrCreateLogo(domain: string): Promise<MerchantLogo> {
		await this.logos.createQueryBuilder().insert().values({domain}).orIgnore().execute();
		return this.logos.findOneByOrFail({domain});
	}

	private async recordFailedIdentification(merchantId: string): Promise<void> {
		const merchant = await this.merchants.findOneBy({id: merchantId, status: PENDING});
		if (!merchant) return;
		const attempts = merchant.attempts + 1;
		await this.merchants.update(
			{id: merchantId, status: PENDING},
			attempts >= MAX_ATTEMPTS
				? {status: NONE, attempts}
				: {attempts, retryAfter: new Date(Date.now() + RETRY_DELAYS_MS[attempts - 1])},
		);
	}

	private async evidenceRows(merchants: readonly Merchant[]): Promise<Map<string, BankTransaction[]>> {
		const byKey = new Map<string, BankTransaction[]>();
		if (!merchants.length) return byKey;
		const rows = await this.transactions
			.createQueryBuilder('transaction')
			.innerJoinAndSelect('transaction.bankAccount', 'bankAccount')
			.innerJoinAndSelect('bankAccount.bankConnection', 'connection')
			.where(ownedBankAccountSql(':accountId', 'transaction."bankAccountId"'), {
				accountId: merchants[0].accountId,
			})
			.andWhere('transaction."merchantKey" IN (:...keys)', {
				keys: merchants.flatMap(({key}) => getMerchantKeysForName(key)),
			})
			.andWhere(`NOT ${sqlInternalMovement('transaction')}`)
			.orderBy('transaction.bookingDate', 'DESC', 'NULLS LAST')
			.addOrderBy('transaction.createdAt', 'DESC')
			.getMany();
		for (const row of rows) {
			const key = getMerchantKeyName(row.merchantKey)!;
			const owned = byKey.get(key) ?? [];
			owned.push(row);
			byKey.set(key, owned);
		}
		return byKey;
	}

	private toIdentificationInput(
		merchant: Merchant,
		rows: readonly BankTransaction[],
	): MerchantIdentificationInput | typeof WAITING | null {
		if (rows.length > 0 && rows.every(({categoryWaitingUntil}) => categoryWaitingUntil !== null)) return WAITING;
		const candidates = rows.filter((row) => !isTransferDescriptionMerchantKey(row)).slice(0, 20);
		const [newest] = candidates;
		if (!newest) return null;
		const input = toBankTransactionCategorizationInput({
			...newest,
			aspspName: newest.bankAccount.bankConnection.aspspName,
		});
		const name = toMerchantIdentificationName(input);
		if (!name) return null;
		const searchSourceDomains = [
			...new Set(candidates.flatMap((row) => row.categorySearchTrace?.sourceDomains ?? [])),
		];
		return {
			correlationId: merchant.id,
			name,
			location: toCategorizationSearch(input)?.merchantLocation ?? null,
			transactionType: input.transactionType,
			direction: input.direction,
			searchSourceDomains,
		};
	}
}

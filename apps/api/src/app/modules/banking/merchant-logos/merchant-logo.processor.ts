import {Processor, WorkerHost} from '@nestjs/bullmq';
import {Job} from 'bullmq';

import {
	CHECK_MERCHANT_SITES_JOB,
	FETCH_MERCHANT_LOGO_JOB,
	FILL_MERCHANT_LOGO_COLORS_JOB,
	IDENTIFY_MERCHANTS_JOB,
	MERCHANT_LOGO_QUEUE,
	RECONCILE_MERCHANT_LOGOS_JOB,
} from './merchant-logo-queue.constants';
import {
	CheckMerchantSitesJobData,
	FetchMerchantLogoJobData,
	IdentifyMerchantsJobData,
	MerchantLogoJobData,
	MerchantLogoService,
} from './merchant-logo.service';

@Processor(MERCHANT_LOGO_QUEUE, {concurrency: 1})
export class MerchantLogoProcessor extends WorkerHost {
	constructor(private readonly merchantLogoService: MerchantLogoService) {
		super();
	}

	async process(job: Job<MerchantLogoJobData>): Promise<void> {
		switch (job.name) {
			case IDENTIFY_MERCHANTS_JOB:
				await this.merchantLogoService.identifyMerchants((job.data as IdentifyMerchantsJobData).merchantIds);
				return;
			case FETCH_MERCHANT_LOGO_JOB:
				await this.merchantLogoService.fetchLogo((job.data as FetchMerchantLogoJobData).logoId);
				return;
			case CHECK_MERCHANT_SITES_JOB:
				await this.merchantLogoService.checkSites((job.data as CheckMerchantSitesJobData).accountId);
				return;
			case FILL_MERCHANT_LOGO_COLORS_JOB:
				await this.merchantLogoService.fillColors();
				return;
			case RECONCILE_MERCHANT_LOGOS_JOB:
				await this.merchantLogoService.reconcile();
				return;
		}
	}
}

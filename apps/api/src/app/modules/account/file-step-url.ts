import {createWebUrl} from '@core/config/web-url';

export const fileStepUrl = (bankId: string, webBaseUrl: string) =>
	createWebUrl('/add-data', webBaseUrl, {step: 'file', bank: bankId});

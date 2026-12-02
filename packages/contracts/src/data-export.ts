import type {ReauthRequest} from './auth.js';

export const DATA_EXPORT_STATUSES = ['building', 'ready', 'failed'] as const;
export type DataExportStatus = (typeof DATA_EXPORT_STATUSES)[number];

/** How long a finished export can be downloaded before its file is deleted. */
export const DATA_EXPORT_VALID_HOURS = 24;

/** An "Export all data" file: a zip with the transactions CSV and a JSON of everything the account holds. */
export type DataExport = {
	id: string;
	status: DataExportStatus;
	createdAt: string;
	/** When the file is deleted; null until it is ready. */
	expiresAt: string | null;
};

/** `POST /data-exports`: the password, and the two-step code when it is on. */
export type DataExportCreateRequest = ReauthRequest & {
	password: string;
};

/** `GET /data-exports/latest`: the newest export still kept, or null. */
export type LatestDataExportResponse = {
	export: DataExport | null;
};

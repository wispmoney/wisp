import type {PasswordReauthRequest} from './auth.js';

export type DataExportStatus = 'building' | 'ready' | 'failed';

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

/** `POST /data-exports`: the password, and the two-factor code when it is on. */
export type DataExportCreateRequest = PasswordReauthRequest;

/** `GET /data-exports/latest`: the newest export still kept, or null. */
export type LatestDataExportResponse = {
	export: DataExport | null;
};

/** Why `GET /data-exports/:id/file` answered 404: the export isn't the owner's, isn't ready yet, or its file was deleted. */
export type DataExportErrorCode = 'data_export_not_found';

export const DATA_EXPORT_ERROR_MESSAGES: Record<DataExportErrorCode, string> = {
	data_export_not_found: 'This export is not available. Export your data again.',
};

/** `GET /support-banner`, open without a login: the operator's notice to every owner, or `null` when none is set. */
export type SupportBanner = {
	text: string | null;
};

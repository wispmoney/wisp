export type MailpitResponse = {
	messages: {
		Attachments: number;
		Bcc: MailpitEmailAddressResponse[];
		Cc: MailpitEmailAddressResponse[];
		/** Created time in ISO format: 1970-01-01T00:00:00.000Z */
		Created: string;
		From: MailpitEmailAddressResponse;
		/** Database ID */
		ID: string;
		MessageID: string;
		Read: boolean;
		ReplyTo: MailpitEmailAddressResponse[];
		/** Message size in bytes (total) */
		Size: number;
		/** Message snippet includes up to 250 characters */
		Snippet: string;
		Subject: string;
		Tags: string[];
		To: MailpitEmailAddressResponse[];
	}[];
	/** Total number of messages matching the current query */
	messages_count: number;
	/** Total number of unread messages matching current query */
	messages_unread: number;
	/** Pagination offset */
	start: number;
	tags: string[];
	/** Total number of messages in mailbox */
	total: number;
	/** Total number of unread messages in mailbox */
	unread: number;
};

type MailpitEmailAddressResponse = {
	Address: string;
	Name: string;
};

export type MailpitMessageSummaryResponse = {
	Attachments: MailpitAttachmentResponse[];
	Bcc: MailpitEmailAddressResponse[];
	Cc: MailpitEmailAddressResponse[];
	/** Message date if set, else date received. In ISO format: 1970-01-01T00:00:00.000Z */
	Date: string;
	From: MailpitEmailAddressResponse;
	HTML: string;
	/** Database ID */
	ID: string;
	Inline: MailpitEmailAddressResponse[];
	ListUnsubscribe: {
		Errors: string;
		Header: string;
		HeaderPost: string;
		/** Detected links, maximum one email and one HTTP(S) link  */
		Links: string[];
	};
	MessageID: string;
	ReplyTo: MailpitEmailAddressResponse[];
	ReturnPath: string;
	/** Message size in bytes */
	Size: number;
	Subject: string;
	Tags: string[];
	Text: string;
	To: MailpitEmailAddressResponse[];
};

type MailpitAttachmentResponse = {
	ContentID: string;
	ContentType: string;
	FileName: string;
	PartID: string;
	/** Size in bytes */
	Size: number;
};

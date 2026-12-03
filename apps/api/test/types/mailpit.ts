export type MailpitResponse = {
	messages: {
		Attachments: number;
		Bcc: MailpitEmailAddressResponse[];
		Cc: MailpitEmailAddressResponse[];
		/** Created time in ISO format: 1970-01-01T00:00:00.000Z */
		Created: string;
		From: MailpitEmailAddressResponse;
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
	messages_count: number;
	messages_unread: number;
	start: number;
	tags: string[];
	total: number;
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

/** One transaction of a {@link TestBankAccountInput}. The amount is signed: negative is money out. */
export type TestBankTransactionInput = {
	amount: string;
	/** `YYYY-MM-DD`. */
	bookingDate: string;
	/** A pending row; booked when left out. */
	pending?: boolean;
	description?: string;
	counterpartyName?: string;
	counterpartyIban?: string;
};

/** One account of a {@link TestBankDataRequest}, in euros. `name` is the account holder's name as the bank reports it. */
export type TestBankAccountInput = {
	name?: string;
	iban?: string;
	transactions?: TestBankTransactionInput[];
};

/**
 * `POST /test-data/bank-connections` body, a route the API registers only when it runs in test mode. It creates one
 * authorized bank connection holding these accounts and transactions for the signed-in caller, then refreshes the
 * labels a bank sync would (own transfers, currency exchanges, the reporting currency).
 */
export type TestBankDataRequest = {
	accounts: TestBankAccountInput[];
};

/** `POST /test-data/bank-connections` response: the created ids, in the request's order. */
export type TestBankDataResponse = {
	connectionId: string;
	bankAccounts: Array<{id: string; transactionIds: string[]}>;
};

/**
 * `GET /example-answers` gives the public site what the API answers the example account on `day`: the whole JSON of each
 * read by its path and query, and the merchant logos those answers name as `data:` addresses by their path. Until the
 * first ones are prepared it answers 503 without a body.
 */
export type ExampleAnswers = {
	day: string;
	reads: Record<string, unknown>;
	logos: Record<string, string>;
};

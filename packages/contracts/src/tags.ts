/** Longest tag name, in characters. */
export const TAG_NAME_MAX_LENGTH = 40;

/** One of the owner's tags, as a transaction carries it. */
export type Tag = {
	id: string;
	name: string;
};

/** One entry of `GET /tags`, which lists the owner's tags by name. */
export type TagWithCount = Tag & {
	/** How many of the owner's transactions carry it. */
	transactionCount: number;
};

/**
 * `POST /tags` and `PATCH /tags/:id` body; the response is the saved {@link Tag}. The name is trimmed, and a name another
 * of the owner's tags has in any letter case is refused (409).
 */
export type TagSaveRequest = {name: string};

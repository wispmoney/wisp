import {z} from 'zod';

import type {ComparedSpending, PeriodInterval, ReportScope} from './dashboard.js';
import {trimmedText} from './request-fields.js';

/** Longest tag name, in characters. */
export const TAG_NAME_MAX_LENGTH = 40;

/** The tag colours, in the order new tags take them. Keys, not colour values. */
export const TAG_COLORS = ['blue', 'orange', 'teal', 'pink', 'green', 'violet', 'amber', 'sky'] as const;
export type TagColor = (typeof TAG_COLORS)[number];

/**
 * The colour a new tag gets beside tags that have `colors`: the one fewest of them have, the earliest in
 * {@link TAG_COLORS} on a tie. So an owner's first eight tags take the eight in order, and a recoloured or deleted tag
 * frees its colour for the next.
 */
export function nextTagColor(colors: readonly TagColor[]): TagColor {
	const counts = new Map<TagColor, number>(TAG_COLORS.map((color) => [color, 0]));
	for (const color of colors) counts.set(color, (counts.get(color) ?? 0) + 1);
	return TAG_COLORS.reduce((best, color) => (counts.get(color)! < counts.get(best)! ? color : best));
}

/** One of the owner's tags, as a transaction carries it. */
export type Tag = {
	id: string;
	name: string;
	color: TagColor;
};

/** One entry of `GET /tags`, which lists the owner's tags by name. */
export type TagWithCount = Tag & {
	/** How many of the owner's transactions carry it. */
	transactionCount: number;
};

/**
 * `POST /tags` body; the response is the saved {@link Tag}. The name is trimmed, and a name another of the owner's tags
 * has in any letter case is refused (409). Without a colour, the tag gets {@link nextTagColor}'s.
 */
export type TagSaveRequest = {name: string; color?: TagColor};

/** `PATCH /tags/:id` body: a new name (checked as on create), a new colour, or both. The response is the saved {@link Tag}. */
export type TagUpdateRequest = {name?: string; color?: TagColor};

/**
 * `POST /tags/:id/merge` body. Every transaction with this tag gets `intoTagId` instead (once, when it had both) and this
 * tag is deleted. The response is the kept tag as `GET /tags` lists it.
 */
export type TagMergeRequest = {intoTagId: string};

/** A tag's spending in a period: the total of the list filtered to the tag, spending, and `start` to `through`. */
export type TagSpendingItem = Tag & {
	/** Nothing with this tag was spent before this period. */
	isNew: boolean;
} & ComparedSpending;

/**
 * The part of `ScopedTagSpending` without its scope: a period's spending by tag, against the same earlier periods as
 * `GET /bank-transactions/period-spending`. A transaction with two tags counts toward each, so the tags don't add up to
 * the period's total.
 */
export type TagSpending = {
	baseCurrency: string | null;
	interval: PeriodInterval;
	start: string;
	end: string;
	/** The last day counted (`ReportScope.through`); null when the period is unknown. */
	through: string | null;
	/** Spending with any tag, each transaction counted once however many tags it has. */
	tagged: string;
	/** Largest first. One that nets to zero is left out. */
	tags: TagSpendingItem[];
};

/** `GET /tags/spending` (`PeriodSpendingQuery`): the tagged spending of the accounts counted through the last counted day. */
export type ScopedTagSpending = Omit<TagSpending, 'tagged'> & {
	/** Null when the period is unknown. */
	tagged: string | null;
	/** Tags with spending in a period it is compared with and none in this one, in no order. */
	unspentTags: Array<Tag & ComparedSpending>;
	scope: ReportScope;
};

const tagName = () => trimmedText(1, TAG_NAME_MAX_LENGTH);
const tagColor = z.enum(TAG_COLORS);

export const tagSaveRequestSchema = z.object({
	name: tagName(),
	color: tagColor.optional(),
}) satisfies z.ZodType<TagSaveRequest>;

export const tagUpdateRequestSchema = z
	.object({name: tagName().optional(), color: tagColor.optional()})
	.superRefine(({name, color}, context) => {
		if (name !== undefined || color !== undefined) return;
		for (const {message} of tagName().safeParse(undefined).error?.issues ?? [])
			context.addIssue({code: 'custom', path: ['name'], message});
	}) satisfies z.ZodType<TagUpdateRequest>;

export const tagMergeRequestSchema = z.object({intoTagId: z.uuidv4()}) satisfies z.ZodType<TagMergeRequest>;

/** Why a tag request was refused: the tag isn't the owner's (`tag_not_found`, 404), or another tag has the name (`tag_name_taken`, 409). */
export type TagErrorCode = 'tag_not_found' | 'tag_name_taken';

export const TAG_ERROR_MESSAGES: Record<TagErrorCode, string> = {
	tag_not_found: "Wisp couldn't find this tag.",
	tag_name_taken: 'You already have a tag with this name.',
};

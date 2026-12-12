import {readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';

const PAGE = 'insights';
/** Rows drawn on a device that has not shown any yet. */
const FIRST = {categories: 8};

/** How many categories this device last showed. */
export const categoryRows = () => readRowCounts(PAGE, FIRST).categories;

export const rememberCategoryRows = (categories: number) => rememberRowCounts(PAGE, {categories});

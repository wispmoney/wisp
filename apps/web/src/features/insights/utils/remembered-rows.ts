import {readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';

const PAGE = 'insights';
/** Rows, and the money flow's height in px, drawn on a device that has not shown any yet. */
const FIRST = {categories: 8, moneyFlow: 320};

/** How many categories this device last showed. */
export const categoryRows = () => readRowCounts(PAGE, FIRST).categories;

export const rememberCategoryRows = (categories: number) => rememberRowCounts(PAGE, {categories});

/** How tall this device last drew the money flow, in px. */
export const moneyFlowHeight = () => readRowCounts(PAGE, FIRST).moneyFlow;

export const rememberMoneyFlowHeight = (moneyFlow: number) => rememberRowCounts(PAGE, {moneyFlow});

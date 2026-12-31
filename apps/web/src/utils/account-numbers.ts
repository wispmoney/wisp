import {maskAccountNumbers, maskIbans} from '@wisp/contracts';

import {areAmountsHidden} from './hidden-amounts';

export const realText = <Text extends string | null | undefined>(text: Text) => text;

export const withoutIbans = (text: string) => (areAmountsHidden() ? maskIbans(text) : text);

const FILE_ENDING_OR_DIGITS = /(\.[a-z]{2,4}\d{0,3})$|\p{Nd}+/giu;

export const shownFileName = (name: string) =>
  areAmountsHidden()
    ? name.replace(FILE_ENDING_OR_DIGITS, (_, ending?: string) => ending ?? '••')
    : name;

export const withoutAccountNumbers = (text: string) =>
  areAmountsHidden() ? maskAccountNumbers(text) : text;

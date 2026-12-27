import type {BankTransactionCategory, BankTransactionCategoryImpact} from '@wisp/contracts';
import {createContext, useContext} from 'react';

export type CategoryDraft = {
  category: BankTransactionCategory;
  impact: BankTransactionCategoryImpact;
};

// Safari: resets the scroll of a hidden element.
export type ReturnPlace = {control: HTMLElement; viewport: Element | null; top: number};

export function returnPlaceOf(control: HTMLElement): ReturnPlace {
  const viewport = control.closest('[data-radix-scroll-area-viewport]');
  return {control, viewport, top: viewport?.scrollTop ?? 0};
}

export const CategoryDraftContext = createContext<
  ((draft: CategoryDraft, from: ReturnPlace) => void) | null
>(null);

export function useStartCategoryDraft() {
  const start = useContext(CategoryDraftContext);
  if (!start) throw new Error('A category select needs the details panel around it.');
  return start;
}

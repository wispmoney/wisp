import type {BankTransactionCategory, BankTransactionCategoryImpact} from '@wisp/contracts';
import {createContext, useContext} from 'react';

export type CategoryDraft = {
  category: BankTransactionCategory;
  impact: BankTransactionCategoryImpact;
};

export const CategoryDraftContext = createContext<
  ((draft: CategoryDraft, from: HTMLElement | null) => void) | null
>(null);

export function useStartCategoryDraft() {
  const start = useContext(CategoryDraftContext);
  if (!start) throw new Error('A category select needs the details panel around it.');
  return start;
}

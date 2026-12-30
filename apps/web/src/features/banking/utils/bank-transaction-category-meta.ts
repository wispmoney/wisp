import {BANK_TRANSACTION_CATEGORIES, BankTransactionCategory} from '@wisp/contracts';
import {
  Apple,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  CarFront,
  Clapperboard,
  Gift,
  GraduationCap,
  Hammer,
  HandCoins,
  Handshake,
  HeartPulse,
  HousePlug,
  Percent,
  Plane,
  Scale,
  Scissors,
  ShieldCheck,
  ShoppingBag,
  Undo2,
  Utensils,
} from 'lucide-react';
import type {LucideIcon} from 'lucide-react';

import {MoneyBag} from '@/components/icons/money-bag';
import {QuestionMark} from '@/components/icons/question-mark';

import {
  BANK_TRANSACTION_CATEGORY_LABELS,
  BANK_TRANSACTION_UNCATEGORIZED_LABEL,
} from '../types/bank-transaction';

export type BankTransactionCategoryMeta = {
  label: string;
  icon: LucideIcon;
  color: string;
};

function createCategoryMeta(
  category: BankTransactionCategory,
  icon: LucideIcon,
  color: string,
): BankTransactionCategoryMeta {
  return {
    label: BANK_TRANSACTION_CATEGORY_LABELS[category],
    icon,
    color,
  };
}

export const BANK_TRANSACTION_CATEGORY_META: Record<
  BankTransactionCategory,
  BankTransactionCategoryMeta
> = {
  HOUSING_AND_UTILITIES: createCategoryMeta(
    'HOUSING_AND_UTILITIES',
    HousePlug,
    'var(--color-category-housing)',
  ),
  HOME_IMPROVEMENT: createCategoryMeta(
    'HOME_IMPROVEMENT',
    Hammer,
    'var(--color-category-home-improvement)',
  ),
  GROCERIES: createCategoryMeta('GROCERIES', Apple, 'var(--color-category-groceries)'),
  EATING_OUT: createCategoryMeta('EATING_OUT', Utensils, 'var(--color-category-eating-out)'),
  TRANSPORTATION: createCategoryMeta(
    'TRANSPORTATION',
    CarFront,
    'var(--color-category-transportation)',
  ),
  SHOPPING: createCategoryMeta('SHOPPING', ShoppingBag, 'var(--color-category-shopping)'),
  HEALTH: createCategoryMeta('HEALTH', HeartPulse, 'var(--color-category-health)'),
  PERSONAL_CARE: createCategoryMeta(
    'PERSONAL_CARE',
    Scissors,
    'var(--color-category-personal-care)',
  ),
  ENTERTAINMENT: createCategoryMeta(
    'ENTERTAINMENT',
    Clapperboard,
    'var(--color-category-entertainment)',
  ),
  TRAVEL: createCategoryMeta('TRAVEL', Plane, 'var(--color-category-travel)'),
  SERVICES: createCategoryMeta('SERVICES', Handshake, 'var(--color-category-services)'),
  EDUCATION: createCategoryMeta('EDUCATION', GraduationCap, 'var(--color-category-education)'),
  INSURANCE: createCategoryMeta('INSURANCE', ShieldCheck, 'var(--color-category-insurance)'),
  LOANS_AND_DEBT: createCategoryMeta(
    'LOANS_AND_DEBT',
    HandCoins,
    'var(--color-category-loans-and-debt)',
  ),
  FEES: createCategoryMeta('FEES', Percent, 'var(--color-category-fees)'),
  TAXES_AND_GOVERNMENT: createCategoryMeta(
    'TAXES_AND_GOVERNMENT',
    Scale,
    'var(--color-category-taxes-and-government)',
  ),
  GIFTS_AND_DONATIONS: createCategoryMeta(
    'GIFTS_AND_DONATIONS',
    Gift,
    'var(--color-category-gifts-and-donations)',
  ),
  CASH_WITHDRAWAL: createCategoryMeta(
    'CASH_WITHDRAWAL',
    Banknote,
    'var(--color-category-cash-withdrawal)',
  ),
  INCOME: createCategoryMeta('INCOME', MoneyBag, 'var(--color-category-income)'),
  REFUND: createCategoryMeta('REFUND', Undo2, 'var(--color-category-refund)'),
  TRANSFER_IN: createCategoryMeta(
    'TRANSFER_IN',
    ArrowDownLeft,
    'var(--color-category-transfer-in)',
  ),
  TRANSFER_OUT: createCategoryMeta(
    'TRANSFER_OUT',
    ArrowUpRight,
    'var(--color-category-transfer-out)',
  ),
  NEEDS_REVIEW: createCategoryMeta('NEEDS_REVIEW', QuestionMark, 'var(--color-muted-foreground)'),
};

export function categoryColour(key: string | null) {
  if (key === null || key === 'NEEDS_REVIEW') return undefined;
  const meta: {color: string} | undefined = BANK_TRANSACTION_CATEGORY_META[key as CategoryKey];
  return meta?.color as `var(--color-${string})` | undefined;
}

export function categoryMark(category: BankTransactionCategory | null) {
  const {icon} = BANK_TRANSACTION_CATEGORY_META[category ?? 'NEEDS_REVIEW'];
  return {icon, tone: categoryColour(category)};
}

type CategoryKey = keyof typeof BANK_TRANSACTION_CATEGORY_META;

export function categoryLabel(key: string) {
  return (
    BANK_TRANSACTION_CATEGORY_META[key as CategoryKey]?.label ??
    BANK_TRANSACTION_UNCATEGORIZED_LABEL
  );
}

export const PICKABLE_CATEGORIES = BANK_TRANSACTION_CATEGORIES.filter(
  (category) => category !== 'NEEDS_REVIEW',
);

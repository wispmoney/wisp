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
  colorClassName: string;
};

function createCategoryMeta(
  category: BankTransactionCategory,
  icon: LucideIcon,
  colorClassName: string,
  color: string,
): BankTransactionCategoryMeta {
  return {
    label: BANK_TRANSACTION_CATEGORY_LABELS[category],
    icon,
    color,
    colorClassName,
  };
}

export const BANK_TRANSACTION_CATEGORY_META: Record<
  BankTransactionCategory,
  BankTransactionCategoryMeta
> = {
  HOUSING_AND_UTILITIES: createCategoryMeta(
    'HOUSING_AND_UTILITIES',
    HousePlug,
    'border-category-housing/30 bg-category-housing/10 text-category-housing',
    'var(--color-category-housing)',
  ),
  HOME_IMPROVEMENT: createCategoryMeta(
    'HOME_IMPROVEMENT',
    Hammer,
    'border-category-home-improvement/30 bg-category-home-improvement/10 text-category-home-improvement',
    'var(--color-category-home-improvement)',
  ),
  GROCERIES: createCategoryMeta(
    'GROCERIES',
    Apple,
    'border-category-groceries/30 bg-category-groceries/10 text-category-groceries',
    'var(--color-category-groceries)',
  ),
  EATING_OUT: createCategoryMeta(
    'EATING_OUT',
    Utensils,
    'border-category-eating-out/30 bg-category-eating-out/10 text-category-eating-out',
    'var(--color-category-eating-out)',
  ),
  TRANSPORTATION: createCategoryMeta(
    'TRANSPORTATION',
    CarFront,
    'border-category-transportation/30 bg-category-transportation/10 text-category-transportation',
    'var(--color-category-transportation)',
  ),
  SHOPPING: createCategoryMeta(
    'SHOPPING',
    ShoppingBag,
    'border-category-shopping/30 bg-category-shopping/10 text-category-shopping',
    'var(--color-category-shopping)',
  ),
  HEALTH: createCategoryMeta(
    'HEALTH',
    HeartPulse,
    'border-category-health/30 bg-category-health/10 text-category-health',
    'var(--color-category-health)',
  ),
  PERSONAL_CARE: createCategoryMeta(
    'PERSONAL_CARE',
    Scissors,
    'border-category-personal-care/30 bg-category-personal-care/10 text-category-personal-care',
    'var(--color-category-personal-care)',
  ),
  ENTERTAINMENT: createCategoryMeta(
    'ENTERTAINMENT',
    Clapperboard,
    'border-category-entertainment/30 bg-category-entertainment/10 text-category-entertainment',
    'var(--color-category-entertainment)',
  ),
  TRAVEL: createCategoryMeta(
    'TRAVEL',
    Plane,
    'border-category-travel/30 bg-category-travel/10 text-category-travel',
    'var(--color-category-travel)',
  ),
  SERVICES: createCategoryMeta(
    'SERVICES',
    Handshake,
    'border-category-services/30 bg-category-services/10 text-category-services',
    'var(--color-category-services)',
  ),
  EDUCATION: createCategoryMeta(
    'EDUCATION',
    GraduationCap,
    'border-category-education/30 bg-category-education/10 text-category-education',
    'var(--color-category-education)',
  ),
  INSURANCE: createCategoryMeta(
    'INSURANCE',
    ShieldCheck,
    'border-category-insurance/30 bg-category-insurance/10 text-category-insurance',
    'var(--color-category-insurance)',
  ),
  LOANS_AND_DEBT: createCategoryMeta(
    'LOANS_AND_DEBT',
    HandCoins,
    'border-category-loans-and-debt/30 bg-category-loans-and-debt/10 text-category-loans-and-debt',
    'var(--color-category-loans-and-debt)',
  ),
  FEES: createCategoryMeta(
    'FEES',
    Percent,
    'border-category-fees/30 bg-category-fees/10 text-category-fees',
    'var(--color-category-fees)',
  ),
  TAXES_AND_GOVERNMENT: createCategoryMeta(
    'TAXES_AND_GOVERNMENT',
    Scale,
    'border-category-taxes-and-government/30 bg-category-taxes-and-government/10 text-category-taxes-and-government',
    'var(--color-category-taxes-and-government)',
  ),
  GIFTS_AND_DONATIONS: createCategoryMeta(
    'GIFTS_AND_DONATIONS',
    Gift,
    'border-category-gifts-and-donations/30 bg-category-gifts-and-donations/10 text-category-gifts-and-donations',
    'var(--color-category-gifts-and-donations)',
  ),
  CASH_WITHDRAWAL: createCategoryMeta(
    'CASH_WITHDRAWAL',
    Banknote,
    'border-category-cash-withdrawal/30 bg-category-cash-withdrawal/10 text-category-cash-withdrawal',
    'var(--color-category-cash-withdrawal)',
  ),
  INCOME: createCategoryMeta(
    'INCOME',
    MoneyBag,
    'border-category-income/30 bg-category-income/10 text-category-income',
    'var(--color-category-income)',
  ),
  REFUND: createCategoryMeta(
    'REFUND',
    Undo2,
    'border-category-refund/30 bg-category-refund/10 text-category-refund',
    'var(--color-category-refund)',
  ),
  TRANSFER_IN: createCategoryMeta(
    'TRANSFER_IN',
    ArrowDownLeft,
    'border-category-transfer-in/30 bg-category-transfer-in/10 text-category-transfer-in',
    'var(--color-category-transfer-in)',
  ),
  TRANSFER_OUT: createCategoryMeta(
    'TRANSFER_OUT',
    ArrowUpRight,
    'border-category-transfer-out/30 bg-category-transfer-out/10 text-category-transfer-out',
    'var(--color-category-transfer-out)',
  ),
  NEEDS_REVIEW: createCategoryMeta(
    'NEEDS_REVIEW',
    QuestionMark,
    'border-muted-foreground/30 bg-muted text-muted-foreground',
    'var(--color-muted-foreground)',
  ),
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

const CATEGORY_GROUP_OF: Partial<Record<BankTransactionCategory, string>> = {
  INCOME: 'Money in',
  REFUND: 'Money in',
  TRANSFER_IN: 'Transfers',
  TRANSFER_OUT: 'Transfers',
};

export const CATEGORY_GROUP_LABEL = 'text-body-small font-medium text-muted-foreground';

export function groupCategories(categories: readonly BankTransactionCategory[]) {
  const groups: {label: string | null; categories: BankTransactionCategory[]}[] = [];
  for (const category of categories) {
    const label = CATEGORY_GROUP_OF[category] ?? null;
    const group = groups.find((item) => item.label === label);
    if (group) group.categories.push(category);
    else groups.push({label, categories: [category]});
  }
  return groups;
}

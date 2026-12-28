import {
  CalendarDays,
  ChartNoAxesCombined,
  House,
  type LucideIcon,
  ReceiptText,
  Wallet,
} from 'lucide-react';

export type NavItem = {
  label: string;
  to: '/' | '/transactions' | '/trends' | '/upcoming' | '/accounts';
  icon: LucideIcon;
  wideOnly?: boolean;
};

export const NAV_ITEMS: NavItem[] = [
  {label: 'Home', to: '/', icon: House},
  {label: 'Transactions', to: '/transactions', icon: ReceiptText},
  {label: 'Trends', to: '/trends', icon: ChartNoAxesCombined},
  {label: 'Upcoming', to: '/upcoming', icon: CalendarDays},
  {label: 'Accounts', to: '/accounts', icon: Wallet, wideOnly: true},
];

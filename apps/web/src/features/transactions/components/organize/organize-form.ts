import {createContext, use} from 'react';

import type {Organizing} from '../../hooks/use-organize';

export type Left = {entry: string | undefined; top: number; row: string};

type OrganizeForm = {
  foot: HTMLElement | null;
  said: string | null;
  isLive: () => boolean;
  backToTargets: (said: string) => void;
  goTo: (to: Organizing) => void;
  toTags: (said?: string) => void;
  leaveBy: (row: HTMLElement) => void;
  returnedTo: () => Left | null;
};

export const OrganizeContext = createContext<OrganizeForm | null>(null);

export function useOrganizeForm() {
  const form = use(OrganizeContext);
  if (!form) throw new Error('useOrganizeForm must be used inside Organize');
  return form;
}

import {createContext, use} from 'react';

import type {Organizing} from '../../hooks/use-organize';

export type Left = {top: number; link: string};

type OrganizeForm = {
  foot: HTMLElement | null;
  said: string | null;
  isLive: () => boolean;
  backToTargets: (said: string) => void;
  goTo: (to: Organizing, by?: HTMLElement) => void;
  toTags: (said?: string) => void;
  leaveBy: (link: HTMLElement) => void;
  returnedTo: () => Left | undefined;
};

export const OrganizeContext = createContext<OrganizeForm | null>(null);

export function useOrganizeForm() {
  const form = use(OrganizeContext);
  if (!form) throw new Error('useOrganizeForm must be used inside Organize');
  return form;
}

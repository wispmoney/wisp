import {type RefObject, useEffect, useState} from 'react';

import {hasFont, startFont} from '@/utils/start-font';

import {lineFit} from './use-line-fit';
import {heightOf} from './use-measured';

const TITLE_FONT = 'Newsreader Variable';
const FONT = 'font-display';
const STAND_IN = 'font-display-late';

let drawn = {pathname: '', isThere: false};

function isThereForThisPage() {
  const {pathname} = window.location;
  if (drawn.pathname !== pathname) drawn = {pathname, isThere: hasFont(TITLE_FONT)};
  return drawn.isThere;
}

function lookOf(title: HTMLElement) {
  const line = title.closest('[data-title-line]') ?? title;
  const fitted = title.querySelector('[data-line-fit]');
  return `${heightOf(line)} ${fitted ? lineFit(fitted).scale : 1}`;
}

function keepsLookInFont(title: HTMLElement) {
  const before = lookOf(title);
  title.classList.replace(STAND_IN, FONT);
  const after = lookOf(title);
  title.classList.replace(FONT, STAND_IN);
  return after === before;
}

export function useTitleFont(title: RefObject<HTMLElement | null>) {
  const [isThere, setIsThere] = useState(isThereForThisPage);
  useEffect(() => {
    if (isThere) return;
    let isGone = false;
    void startFont(TITLE_FONT).then(() => {
      if (isGone || !title.current || !hasFont(TITLE_FONT)) return;
      if (keepsLookInFont(title.current)) setIsThere(true);
    });
    return () => {
      isGone = true;
    };
  }, [isThere, title]);
  return isThere ? FONT : STAND_IN;
}

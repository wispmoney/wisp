import {useCallback, useEffect, useRef} from 'react';

type Listed = {opened: string; order: string[]; fold?: string};

const listedIds = (rows: string) =>
  [...document.querySelectorAll<HTMLElement>(rows)].map((row) => row.dataset.testid!);

const buttonOf = (testId: string) =>
  document.querySelector<HTMLElement>(`main [data-testid="${CSS.escape(testId)}"] button`);

const foldOf = (row: HTMLElement | null) => row?.closest('[data-fold]')?.id;

const closedFold = (id: string) =>
  document.querySelector<HTMLElement>(
    `main [aria-controls="${CSS.escape(id)}"][aria-expanded=false]`,
  );

export function useListedRow(rows: string, opened: string | undefined) {
  const listed = useRef<Listed>({opened: '', order: []});

  const remember = useCallback(
    (row: string) => {
      listed.current = {opened: row, order: listedIds(rows), fold: foldOf(buttonOf(row))};
    },
    [rows],
  );

  useEffect(() => {
    const main = document.querySelector('main');
    if (!opened || !main) return;
    const rememberListed = () => {
      const order = listedIds(rows);
      if (order.includes(opened)) listed.current = {opened, order, fold: foldOf(buttonOf(opened))};
    };
    rememberListed();
    const observer = new MutationObserver(() => {
      const isRemembered =
        listed.current.opened === opened && listed.current.order.includes(opened);
      if (!isRemembered) rememberListed();
    });
    observer.observe(main, {childList: true, subtree: true});
    return () => observer.disconnect();
  }, [opened, rows]);

  const rowOrNearest = useCallback((row: string | undefined) => {
    const {opened, order, fold} = listed.current;
    const own = row ? buttonOf(row) : null;
    const isInItsPlace = row !== opened || foldOf(own) === fold;
    if (own && isInItsPlace) return own;
    const folded = fold && closedFold(fold);
    if (folded) return folded;
    const at = order.indexOf(opened);
    const nearest = [...order.slice(at + 1), ...order.slice(0, Math.max(at, 0)).reverse()];
    for (const testId of nearest) {
      const button = buttonOf(testId);
      if (button) return button;
    }
    return own ?? document.querySelector<HTMLElement>('main [data-details-fallback]');
  }, []);

  return {remember, rowOrNearest, buttonOf};
}

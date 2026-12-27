import type {Locator} from '@playwright/test';

export const signsOf = (rows: Locator) =>
  rows.evaluateAll((items) => {
    const NEAR = 1;
    const shown = (piece: Element, row: Element): 'whole' | 'cut' | 'gone' => {
      const {top, right, bottom, left, width} = piece.getBoundingClientRect();
      if (width === 0) return 'gone';
      let isCut = false;
      for (let box = piece.parentElement; box && box !== row; box = box.parentElement) {
        const {display, overflowX} = getComputedStyle(box);
        if (display === 'contents' || overflowX === 'visible') continue;
        const clip = box.getBoundingClientRect();
        if (top >= clip.bottom - NEAR || bottom <= clip.top + NEAR) return 'gone';
        isCut ||=
          left < clip.left - NEAR ||
          right > clip.right + NEAR ||
          top < clip.top - NEAR ||
          bottom > clip.bottom + NEAR;
      }
      return isCut ? 'cut' : 'whole';
    };
    const signs: string[] = [];
    const faults: string[] = [];
    for (const row of items) {
      const title = row.querySelector('[data-title-text]')?.textContent;
      let isShort = false;
      for (const sign of row.querySelectorAll<HTMLElement>('[data-sign]')) {
        if (sign.getClientRects().length === 0) continue;
        const kind = sign.dataset.sign!;
        const pieces = [
          ...sign.querySelectorAll('svg, [data-tag-label]'),
          ...[...sign.querySelectorAll('.tabular-nums')].filter((count) => count.textContent),
        ].map((piece) => [piece, shown(piece, row)] as const);
        const seen = pieces.filter(([, state]) => state !== 'gone');
        for (const [piece, state] of seen) {
          if (state === 'cut') faults.push(`${title}: ${kind} is cut (${piece.textContent})`);
          const name = piece.querySelector('bdi');
          if (name && name.clientWidth < name.scrollWidth && name.clientWidth < 24)
            faults.push(`${title}: ${kind} is unreadable`);
        }
        if (seen.length > 0) signs.push(kind);
        else isShort ||= kind === 'note' || kind === 'tags';
      }
      const account = row.querySelector('[data-row-account]');
      if (isShort && account && shown(account, row) !== 'gone')
        faults.push(`${title}: the account stays while a sign is gone`);
    }
    return {signs, faults};
  });

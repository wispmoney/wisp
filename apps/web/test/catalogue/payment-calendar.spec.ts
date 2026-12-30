import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {atLargeText, atUsualText} from '../utils/layout';
import {themeColour} from '../utils/panel-chart';

for (const theme of ['light', 'dark'] as const)
  for (const width of [320, 390, 1000, 1440])
    test(`in the ${theme} theme at ${width}px, every day has one size and holds round marks of one size, clear of its focus ring`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 900});
      await openCatalogue(page, {sections: ['payment-calendar'], theme});
      const calendar = page.locator('[data-sample="payment-calendar-logos"]');
      for (const at of [atUsualText, atLargeText])
        await at(page, async () => {
          const days = await calendar.locator('[data-day]').evaluateAll((all) =>
            all.map((day) => {
              const box = day.getBoundingClientRect();
              const ring = 2;
              const marks = day.querySelectorAll('[aria-hidden] > :nth-child(2) > *');
              return {
                name: (day as HTMLElement).dataset.day!,
                width: box.width,
                height: box.height,
                marks: [...marks].map((mark) => {
                  const {width, height, left, right, top, bottom} = mark.getBoundingClientRect();
                  const drawn = mark.firstElementChild?.getBoundingClientRect();
                  return {
                    width,
                    height,
                    drawnWidth: drawn?.width ?? width,
                    drawnHeight: drawn?.height ?? height,
                    isInside:
                      left >= box.left &&
                      right <= box.right &&
                      top >= box.top &&
                      bottom <= box.bottom - ring,
                    isCut: mark.scrollWidth > mark.clientWidth,
                  };
                }),
              };
            }),
          );
          const [first] = days;
          const marks = days.flatMap(({name, marks: own}) => own.map((mark) => ({name, ...mark})));
          expect(marks.length).toBeGreaterThan(10);
          const size = marks[0].width;
          const differs = (one: number, other: number) => Math.abs(one - other) > 0.2;
          expect(
            days.filter(
              (day) => differs(day.width, first.width) || differs(day.height, first.height),
            ),
          ).toEqual([]);
          expect(
            marks.filter(
              (mark) =>
                [mark.width, mark.height, mark.drawnWidth, mark.drawnHeight].some((side) =>
                  differs(side, size),
                ) ||
                !mark.isInside ||
                mark.isCut,
            ),
          ).toEqual([]);
        });
    });

for (const theme of ['light', 'dark'] as const)
  test(`in the ${theme} theme, today has an outline only where its word has no room, and keeps the size of every day`, async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 900});
    await openCatalogue(page, {sections: ['payment-calendar'], theme});
    const outlineIn = (sample: string) =>
      page
        .locator(`[data-sample="${sample}"] [data-day="2026-06-18"]`)
        .evaluate((day: HTMLElement) => {
          const {content, borderTopStyle, borderTopWidth, borderTopColor} = getComputedStyle(
            day,
            '::after',
          );
          const next = day.nextElementSibling!.getBoundingClientRect();
          const box = day.getBoundingClientRect();
          return {
            hasLine:
              content !== 'none' && borderTopStyle === 'solid' && parseFloat(borderTopWidth) >= 1,
            colour: content === 'none' ? null : borderTopColor,
            isLikeTheNext:
              Math.abs(box.width - next.width) < 0.2 && Math.abs(box.height - next.height) < 0.2,
          };
        });
    const neutral = await themeColour(page, 'ink-soft');
    const paper = await themeColour(page, 'on-action');
    const drawn = (colour: string) => ({colour, hasLine: true, isLikeTheNext: true});
    await expect.poll(() => outlineIn('payment-calendar-today-plain')).toEqual(drawn(neutral));
    expect(await outlineIn('payment-calendar-today-due')).toEqual(drawn(neutral));
    expect(await outlineIn('payment-calendar-today-chosen')).toEqual(drawn(paper));
    expect(await outlineIn('payment-calendar')).toMatchObject({hasLine: false});
    const ink = await themeColour(page, 'ink');
    const numberIn = (sample: string) =>
      page.locator(`[data-sample="${sample}"] [data-day="2026-06-18"] .text-day`);
    await expect(numberIn('payment-calendar-today-due')).toHaveCSS('color', ink);
    await expect(numberIn('payment-calendar-today-chosen')).toHaveCSS('color', paper);
  });

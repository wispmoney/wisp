import {Search} from 'lucide-react';
import type {ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

import {DEMO_ROW} from '@/components/core/demo-row';
import {IconButton} from '@/components/core/icon-button';
import {WordmarkPicture} from '@/components/core/wordmark';
import {cn} from '@/utils/cn';

import {NavItemContent} from '../nav-item';
import {NAV_ITEMS} from '../nav-items';
import {NAV, NAV_ITEM} from '../nav-look';
import {
  BAR,
  BAR_NAME,
  BAR_STATE,
  BAR_TOOLS,
  DEMO_PLACE,
  MAIN,
  SHELL,
  STATE_STRIP,
} from '../shell-look';
import {OPENING_PAGES, PAGES_OUTSIDE} from './opening-pages';
import {PhoneHeader, SettingsMark, ToDoMark} from './opening-parts';

const shell = (
  <div className={SHELL}>
    <div className={BAR}>
      <div className={BAR_NAME}>
        <WordmarkPicture />
      </div>
      <div data-part='nav' className={NAV}>
        <span className='dock-surface' />
        {NAV_ITEMS.map((item) => (
          <span key={item.to} className={cn(NAV_ITEM, item.wideOnly && 'max-wide:hidden')}>
            <NavItemContent icon={item.icon} label={item.label} badge={null} current={false} />
          </span>
        ))}
      </div>
      <div className={BAR_STATE} />
      <div className={BAR_TOOLS}>
        <IconButton label='Search' icon={<Search />} />
        <ToDoMark />
        <SettingsMark />
      </div>
    </div>
    <div className={MAIN}>
      <div data-demo-place='' className={DEMO_PLACE}>
        <div className={DEMO_ROW} />
      </div>
      <div className={STATE_STRIP} />
      <div data-page='' className='contents' />
      <div className='dock-fade z-15' />
    </div>
  </div>
);

const drawStill = (page: ReactNode) =>
  renderToStaticMarkup(page).replace(/motion-safe:animate-breathe/g, '');

export function openingMarkup() {
  const pages = Object.entries(OPENING_PAGES).map(([kind, {phoneHeader, content}]) => [
    kind,
    drawStill(
      <>
        {phoneHeader && <PhoneHeader>{phoneHeader}</PhoneHeader>}
        <div className='min-h-0 flex-1 overflow-hidden'>{content}</div>
      </>,
    ),
  ]);
  const outside = Object.entries(PAGES_OUTSIDE).map(([kind, page]) => [kind, drawStill(page)]);
  return {
    shell: drawStill(shell),
    pages: Object.fromEntries([...pages, ...outside]) as Record<string, string>,
  };
}

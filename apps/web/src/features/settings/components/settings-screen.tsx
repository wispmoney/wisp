import {useBlocker, useChildMatches, useLocation, useNavigate} from '@tanstack/react-router';
import {ArrowLeft} from 'lucide-react';
import {useEffect, useLayoutEffect, useRef} from 'react';

import {Button} from '@/components/core/button';
import {PageFrame} from '@/components/core/page-columns';
import {PageTitle} from '@/components/core/page-title';
import {ScrollArea} from '@/components/core/scroll-area';
import {SupportBanner} from '@/features/support/components/support-banner';
import {useEscape} from '@/hooks/use-escape';
import {useIsWide} from '@/hooks/use-is-wide';
import {cn} from '@/utils/cn';
import {pinsWhereItStarts} from '@/utils/pins-where-it-starts';
import {placeName} from '@/utils/place-name';

import {FIRST_SECTION, sectionAt} from '../sections';
import {BESIDE_SECTION, SECTION_COLUMN, SETTINGS_COLUMNS, UNDER_TITLE} from '../settings-look';
import {SIGNING_IN, useSettingsMoves} from '../utils/settings-address';
import {FormSheet} from './form-sheet';
import {SectionList} from './section-list';
import {SettingsSectionContent} from './settings-section-content';
import {OpenFormContext, useSettingsForms} from './use-settings-form';

const isOverSettings = (place: EventTarget) =>
  place instanceof Element && place.matches('[role="dialog"], [data-layer], [data-notices]');

export function SettingsScreen() {
  const wide = useIsWide();
  const section = useChildMatches({select: ([child]) => child && sectionAt(child.pathname)});
  const origin = useLocation({select: ({state}) => state.settings?.from?.href});
  const navigate = useNavigate();
  const {leave, showList} = useSettingsMoves();
  const forms = useSettingsForms(section?.key);
  const {held, isHeld} = forms;
  const title = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLElement>(null);

  useEffect(() => {
    if (wide && !section) void navigate({to: FIRST_SECTION, state: true, replace: true});
  }, [navigate, section, wide]);

  const before = useRef<typeof section | null>(null);
  useLayoutEffect(() => {
    const last = before.current;
    before.current = section;
    if (last === null) {
      if (origin) title.current?.focus({preventScroll: true});
      return;
    }
    if (wide || last === section) return;
    if (section || !last) title.current?.focus({preventScroll: true});
    else list.current?.querySelector<HTMLElement>(`a[href$='${last.to}']`)?.focus();
  }, [origin, section, wide]);

  const backToList = !wide && section !== undefined;
  const goBack = () => {
    if (isHeld()) return;
    if (backToList) showList();
    else leave();
  };
  useEscape((event) => {
    const isInSheet = document.querySelector('[data-layer]') !== null;
    if (isInSheet || event.composedPath().some(isOverSettings)) return;
    event.preventDefault();
    goBack();
  });
  useBlocker({
    shouldBlockFn: ({next}) => isHeld() && !SIGNING_IN.has(next.pathname),
    disabled: !held,
    enableBeforeUnload: false,
  });

  const back = (
    <Button
      variant='text'
      tone='ink'
      icon={<ArrowLeft aria-hidden />}
      locked={held}
      onClick={goBack}
    >
      {backToList ? 'Settings' : placeName(origin ?? '/')}
    </Button>
  );
  const content = section && <SettingsSectionContent section={section.key} />;

  return (
    <OpenFormContext value={forms.open}>
      <section aria-label='Settings' data-settings=''>
        <PageFrame className='mb-10' phoneRow={!wide && back}>
          {wide ? (
            <div>
              <div
                ref={pinsWhereItStarts}
                className='sticky top-(--pinned-start) flex w-fit short:static'
              >
                {back}
              </div>
              <div className={SETTINGS_COLUMNS}>
                <div
                  ref={pinsWhereItStarts}
                  className='sticky top-(--pinned-start) -ml-3 [--pinned-end:--spacing(10)] short:static'
                >
                  <ScrollArea
                    label='Settings'
                    isBesidePage
                    className='not-short:pinned-height'
                    viewportClassName={cn(BESIDE_SECTION, 'pl-3')}
                  >
                    <PageTitle ref={title} tabIndex={-1}>
                      Settings
                    </PageTitle>
                    <div className={UNDER_TITLE}>
                      <SectionList ref={list} current={section?.key} />
                    </div>
                  </ScrollArea>
                </div>
                <div className={SECTION_COLUMN}>
                  <div className='max-w-155 min-w-0'>
                    {section && (
                      <>
                        <PageTitle as='h2'>{section.label}</PageTitle>
                        <div className='mt-2'>
                          <SupportBanner className='mb-6' />
                          {content}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
              <PageTitle ref={title} tabIndex={-1}>
                {section?.label ?? 'Settings'}
              </PageTitle>
              <div className={UNDER_TITLE}>
                <SupportBanner className='mb-6' />
                {content ?? <SectionList ref={list} current={undefined} />}
              </div>
            </>
          )}
        </PageFrame>
        <FormSheet forms={forms} heading={title} />
      </section>
    </OpenFormContext>
  );
}

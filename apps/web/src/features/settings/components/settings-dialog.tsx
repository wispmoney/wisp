import {useBlocker} from '@tanstack/react-router';
import {ChevronLeft, X} from 'lucide-react';
import {Suspense, useEffect, useLayoutEffect, useMemo, useState} from 'react';

import {Button} from '@/components/ui/button';
import {Dialog, DialogContent, DialogTitle} from '@/components/ui/dialog';
import {ScrollArea} from '@/components/ui/scroll-area';
import {SupportBanner} from '@/features/support/components/support-banner';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';
import {useIsMobile} from '@/hooks/use-is-mobile';
import type {SettingsView} from '@/hooks/use-settings-view';
import {cn} from '@/utils/cn';

import {settingsSection} from '../sections';
import {
  SettingsSectionContent,
  opensWithPage,
  useCloseSettings,
  useShowSettings,
} from '../utils/settings-address';
import {PinnedSlotContext} from './pinned-slot-context';
import {SettingsSectionWithForms} from './settings-form';
import {SettingsSectionList, SettingsSectionNav} from './settings-nav';
import {useSettingsForms} from './use-settings-form';

const LIST_MIN_HEIGHT = 200;

function useListRoom(
  body: HTMLElement | null,
  head: HTMLElement | null,
  bottom: HTMLElement | null,
) {
  const [roomy, setRoomy] = useState(true);
  useLayoutEffect(() => {
    if (!body || !head || !bottom) return;
    const measure = () =>
      setRoomy(body.clientHeight - head.offsetHeight - bottom.offsetHeight >= LIST_MIN_HEIGHT);
    measure();
    const observer = new ResizeObserver(measure);
    for (const part of [body, head, bottom]) observer.observe(part);
    return () => observer.disconnect();
  }, [body, head, bottom]);
  return roomy;
}

export function SettingsDialog({view}: {view: SettingsView}) {
  const isMobile = useIsMobile();
  const [withPage] = useState(opensWithPage);
  const close = useCloseSettings();
  const show = useShowSettings();
  const [top, setTop] = useState<HTMLElement | null>(null);
  const [bottom, setBottom] = useState<HTMLElement | null>(null);
  const pinnedSlots = useMemo(() => ({top, bottom}), [top, bottom]);
  const [head, setHead] = useState<HTMLElement | null>(null);
  const [body, setBody] = useState<HTMLElement | null>(null);
  const roomy = useListRoom(body, head, bottom);
  // eslint-disable-next-line no-restricted-properties -- no event reaches here; a tapped link Safari didn't focus leaves the body, as Radix would
  const [opener] = useState(() => document.activeElement);

  const shownView = view === 'index' && !isMobile ? 'profile' : view;
  useEffect(() => {
    if (shownView !== view) show(shownView);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- show is a new function each render
  }, [shownView, view]);
  const section = shownView === 'index' ? undefined : settingsSection(shownView);

  useLayoutEffect(() => {
    body?.scrollTo(0, 0);
  }, [body, section]);

  const forms = useSettingsForms();
  const {form, closeForm, held, isHeld} = forms;
  const [formSection, setFormSection] = useState(section);
  if (formSection !== section) {
    setFormSection(section);
    if (form) closeForm(form);
  }

  const [escapeRef, escapeToTopmost] = useEscapeToTopmost(() => !isHeld() && close());
  useBlocker({
    shouldBlockFn: ({action}) =>
      isHeld() && (action === 'BACK' || action === 'FORWARD' || action === 'GO'),
    disabled: !held,
    enableBeforeUnload: false,
  });

  return (
    <Dialog open onOpenChange={(open) => !open && !isHeld() && close()}>
      <DialogContent
        ref={escapeRef}
        onEscapeKeyDown={escapeToTopmost}
        ownScroll
        fullScreenOnPhone
        closeButton={false}
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
        }}
        className={cn(
          withPage && 'data-[state=open]:animate-none',
          'grid h-176 max-w-4xl grid-cols-[--spacing(52)_minmax(0,1fr)] gap-0 overflow-hidden p-0 outline-none max-md:grid-cols-1',
        )}
        data-testid='settings-dialog'
      >
        {!isMobile && (
          <ScrollArea
            inert={held}
            className='min-h-0 border-r bg-muted dark:bg-muted/40'
            viewportProps={{
              className: '[&>div]:min-h-full [&>div]:flex! [&>div]:flex-col [&>div]:gap-4 p-3',
            }}
          >
            <DialogTitle asChild>
              <h1 className='px-2.5 pt-1 text-card-title'>Settings</h1>
            </DialogTitle>
            <SettingsSectionNav current={shownView} />
          </ScrollArea>
        )}
        <div className='relative flex min-h-0 min-w-0 flex-col'>
          <header className='scroll-lid-card flex h-14 shrink-0 items-center gap-1 pl-4 max-md:h-12 max-md:pl-1'>
            {section && (isMobile || form) && (
              <Button
                variant='ghost'
                size='corner'
                className='max-md:focus-visible:-outline-offset-2'
                aria-label={form ? `Back to ${section.label}` : 'Back to Settings'}
                disabled={held}
                onClick={() => (form ? closeForm(form) : show('index'))}
              >
                <ChevronLeft />
              </Button>
            )}
            {isMobile && !section ? (
              <DialogTitle asChild className='min-w-0 flex-1 truncate px-3 text-page-title'>
                <h1>Settings</h1>
              </DialogTitle>
            ) : (
              <>
                {isMobile && (
                  <DialogTitle asChild>
                    <h1 className='sr-only'>Settings</h1>
                  </DialogTitle>
                )}
                <h2
                  id={form ? 'settings-form-title' : undefined}
                  className={cn(
                    'min-w-0 flex-1 truncate text-section-title max-md:text-page-title',
                    !isMobile && !form && 'px-2',
                  )}
                >
                  {form ? form.title : section?.label}
                </h2>
              </>
            )}
            <div className='grid aspect-square h-full shrink-0 place-items-center'>
              <Button
                variant='ghost'
                size='corner'
                className='max-md:focus-visible:-outline-offset-2'
                aria-label='Close Settings'
                disabled={held}
                onClick={close}
              >
                <X />
              </Button>
            </div>
          </header>
          <ScrollArea
            className='under-lid min-h-0 flex-1'
            viewportProps={{
              ref: setBody,
              className: cn(
                'lid-room scroll-pt-(--under-lid) overscroll-contain',
                roomy
                  ? 'overflow-hidden! [&>div]:flex! [&>div]:h-full [&>div]:flex-col'
                  : '[&>div]:block!',
              ),
            }}
          >
            <div ref={setHead} className='scroll-lid-card shrink-0'>
              {section && <SupportBanner className='mx-6 mt-2 mb-4 w-auto max-md:mx-4' />}
              <div ref={setTop} hidden={!!form} className='px-6 not-empty:pt-2 max-md:px-4' />
            </div>
            <ScrollArea
              key={section?.key}
              className={cn('under-lid', roomy && 'min-h-0 flex-1')}
              viewportProps={{className: 'lid-room scroll-pt-(--under-lid) [&>div]:block!'}}
            >
              <div className='relative flex flex-col px-6 pt-2 pb-8 max-md:px-4 max-md:pb-[calc(--spacing(8)+env(safe-area-inset-bottom))]'>
                {section ? (
                  <SettingsSectionWithForms forms={forms}>
                    <PinnedSlotContext value={pinnedSlots}>
                      <Suspense>
                        <SettingsSectionContent section={section.key} />
                      </Suspense>
                    </PinnedSlotContext>
                  </SettingsSectionWithForms>
                ) : (
                  <div className='space-y-6'>
                    <SupportBanner />
                    <SettingsSectionList />
                  </div>
                )}
              </div>
            </ScrollArea>
            <div
              ref={setBottom}
              hidden={!!form}
              className='shrink-0 px-6 not-empty:border-t not-empty:pt-2 not-empty:pb-[calc(--spacing(2)+env(safe-area-inset-bottom))] max-md:px-4'
            />
          </ScrollArea>
        </div>
      </DialogContent>
    </Dialog>
  );
}

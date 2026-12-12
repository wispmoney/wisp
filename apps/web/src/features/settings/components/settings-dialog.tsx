import {useBlocker} from '@tanstack/react-router';
import {ChevronLeft, X} from 'lucide-react';
import {Suspense, useEffect, useRef, useState} from 'react';

import {Button} from '@/components/ui/button';
import {Dialog, DialogContent, DialogTitle} from '@/components/ui/dialog';
import {ScrollArea} from '@/components/ui/scroll-area';
import {SupportBanner} from '@/features/support/components/support-banner';
import {useEscapeToTopmost} from '@/hooks/use-escape-to-topmost';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {cn} from '@/utils/cn';
import {keepOpenForToasts} from '@/utils/keep-open-for-toasts';

import {type SettingSearchEntry, settingsSection} from '../sections';
import {
  SettingsSectionContent,
  type SettingsView,
  opensWithPage,
  useCloseSettings,
  useShowSettings,
} from '../utils/settings-address';
import {PinnedSlotContext} from './pinned-slot-context';
import {SettingsSectionWithForms} from './settings-form';
import {
  SettingSearchResults,
  SettingsSearchField,
  SettingsSectionList,
  SettingsSectionNav,
} from './settings-nav';
import {useSettingsForms} from './use-settings-form';

const HIGHLIGHT_MS = 1600;
/** How long a picked setting's row may take to appear, while its section loads what it shows. */
const FIND_ROW_MS = 5000;

/** Scrolls a picked setting's row into view and washes it for a moment, once its section has rendered it. */
function useHighlightSetting(container: React.RefObject<HTMLElement | null>) {
  const [picked, setPicked] = useState<SettingSearchEntry>();

  useEffect(() => {
    if (!picked || !container.current) return;
    let highlighted: HTMLElement | undefined;
    let unwash: number | undefined;
    const find = () => {
      const anchor = document.getElementById(picked.anchor);
      if (!anchor) return false;
      highlighted = (anchor.matches('h2') && anchor.closest('section')) || anchor;
      highlighted.scrollIntoView({block: 'center'});
      highlighted.classList.add('wash-selection');
      unwash = window.setTimeout(
        () => highlighted?.classList.remove('wash-selection'),
        HIGHLIGHT_MS,
      );
      return true;
    };
    const observer = new MutationObserver(() => find() && observer.disconnect());
    if (!find()) observer.observe(container.current, {childList: true, subtree: true});
    const giveUp = window.setTimeout(() => observer.disconnect(), FIND_ROW_MS);
    return () => {
      observer.disconnect();
      window.clearTimeout(giveUp);
      window.clearTimeout(unwash);
      highlighted?.classList.remove('wash-selection');
    };
  }, [picked, container]);

  // A fresh copy each pick, so picking the same setting again finds and washes it again.
  return (entry: SettingSearchEntry) => setPicked({...entry});
}

/** Settings over the page the owner is on, open at `view`. Its address is `/settings/<section>`. */
export function SettingsDialog({view}: {view: SettingsView}) {
  const isMobile = useIsMobile();
  const [withPage] = useState(opensWithPage);
  const close = useCloseSettings();
  const show = useShowSettings();
  const [query, setQuery] = useState('');
  const content = useRef<HTMLDivElement>(null);
  const [pinnedSlot, setPinnedSlot] = useState<HTMLElement | null>(null);
  const highlight = useHighlightSetting(content);
  // Any link to a Settings address opens it, so what had focus as it opened takes focus back when it closes.
  // eslint-disable-next-line no-restricted-properties -- no event reaches here; a tapped link Safari didn't focus leaves the body, as Radix would
  const [opener] = useState(() => document.activeElement);

  // Desktop has no list-only view: Settings opens on its first section.
  const shownView = view === 'index' && !isMobile ? 'profile' : view;
  useEffect(() => {
    if (shownView !== view) show(shownView);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- show is a new function each render
  }, [shownView, view]);
  const section = shownView === 'index' ? undefined : settingsSection(shownView);

  const forms = useSettingsForms();
  const {form, closeForm, held, isHeld} = forms;
  const [formSection, setFormSection] = useState(section);
  // A form belongs to its section: leaving the section drops it unsaved.
  if (formSection !== section) {
    setFormSection(section);
    if (form) closeForm(form);
  }

  const pick = (entry: SettingSearchEntry) => {
    setQuery('');
    if (form) closeForm(form);
    show(entry.section);
    highlight(entry);
  };

  const search = <SettingsSearchField value={query} onValueChange={setQuery} />;
  const [escapeRef, escapeToTopmost] = useEscapeToTopmost(() => !isHeld() && close());
  // Browser Back and Forward close Settings like Escape, so a held form blocks them too; the app's own
  // navigations, such as the redirect to login when the session expires, still go through.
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
        onInteractOutside={keepOpenForToasts}
        ownScroll
        fullScreenOnPhone
        closeButton={false}
        aria-describedby={undefined}
        // Focusing search on a phone would raise the keyboard over the section list.
        onOpenAutoFocus={(event) => {
          if (!isMobile) return;
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
        }}
        // Phones never click outside a full-screen Settings; desktop closes on it.
        className={cn(
          // Loaded as the page, Settings is there at once; it zooms in only over a page already shown.
          withPage && 'data-[state=open]:animate-none',
          'grid h-176 max-w-4xl grid-cols-[--spacing(52)_minmax(0,1fr)] gap-0 overflow-hidden p-0 max-md:grid-cols-1',
        )}
        data-testid='settings-dialog'
      >
        {!isMobile && (
          <ScrollArea
            inert={held}
            className='min-h-0 border-r bg-muted/40'
            viewportProps={{
              className: '[&>div]:min-h-full [&>div]:flex! [&>div]:flex-col [&>div]:gap-4 p-3',
            }}
          >
            <DialogTitle asChild>
              <h1 className='px-2.5 pt-1 text-card-title'>Settings</h1>
            </DialogTitle>
            {search}
            {query ? (
              <SettingSearchResults query={query} onPick={pick} className='-mt-2 px-0' />
            ) : (
              <SettingsSectionNav current={shownView} />
            )}
          </ScrollArea>
        )}
        <div ref={content} className='relative flex min-h-0 min-w-0 flex-col'>
          <header className='flex h-14 shrink-0 items-center gap-1 pl-4 max-md:h-12 max-md:pl-1'>
            {section && (isMobile || form) && (
              <Button
                variant='ghost'
                size='corner'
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
                {/* An open form's title takes the section's place; Back returns to the section. */}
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
            {/* A square as tall as the header, so × sits as far from the right edge as from the top. */}
            <div className='grid aspect-square h-full shrink-0 place-items-center'>
              <Button
                variant='ghost'
                size='corner'
                aria-label='Close Settings'
                disabled={held}
                onClick={close}
              >
                <X />
              </Button>
            </div>
          </header>
          <div ref={setPinnedSlot} className='shrink-0 px-6 not-empty:pt-2 max-md:px-4' />
          <ScrollArea className='min-h-0 flex-1' viewportProps={{className: '[&>div]:block!'}}>
            <div className='relative flex flex-col px-6 pt-2 pb-8 max-md:px-4 max-md:pb-[calc(--spacing(8)+env(safe-area-inset-bottom))]'>
              {section ? (
                <>
                  <SupportBanner className='mb-6' />
                  <SettingsSectionWithForms forms={forms}>
                    <PinnedSlotContext value={pinnedSlot}>
                      <Suspense>
                        <SettingsSectionContent section={section.key} />
                      </Suspense>
                    </PinnedSlotContext>
                  </SettingsSectionWithForms>
                </>
              ) : (
                <div className='space-y-6'>
                  <SupportBanner />
                  {search}
                  {query ? (
                    <SettingSearchResults query={query} onPick={pick} />
                  ) : (
                    <SettingsSectionList />
                  )}
                </div>
              )}
            </div>
          </ScrollArea>
        </div>
      </DialogContent>
    </Dialog>
  );
}

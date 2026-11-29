import {CSSProperties} from 'react';

import {ToggleGroup, ToggleGroupItem} from '@/components/ui/toggle-group';
import {useIsMobile} from '@/hooks/use-is-mobile';
import {useTheme} from '@/hooks/use-theme';
import {Theme} from '@/providers/theme.provider';
import {cn} from '@/utils/cn';

const OPTIONS: {value: Theme; label: string}[] = [
  {value: 'light', label: 'Light'},
  {value: 'dark', label: 'Dark'},
  {value: 'system', label: 'System'},
];

/** Each theme's own palette steps, the ones its page, cards, text, accent and selection use, whatever theme shows the picker. */
const PALETTES: Record<'light' | 'dark', CSSProperties> = {
  light: {
    '--preview-page': 'var(--grey-2)',
    '--preview-surface': 'var(--grey-1)',
    '--preview-border': 'var(--grey-5)',
    '--preview-text': 'var(--grey-12)',
    '--preview-muted': 'var(--grey-6)',
    '--preview-accent': 'var(--midnight-9)',
    '--preview-selection': 'var(--midnight-4)',
  } as CSSProperties,
  dark: {
    '--preview-page': 'var(--grey-dark-1)',
    '--preview-surface': 'var(--grey-dark-3)',
    '--preview-border': 'var(--grey-dark-5)',
    '--preview-text': 'var(--grey-dark-12)',
    '--preview-muted': 'var(--grey-dark-6)',
    '--preview-accent': 'var(--midnight-dark-9)',
    '--preview-selection': 'var(--midnight-dark-4)',
  } as CSSProperties,
};

/** Wisp on a computer, in miniature: the sidebar with its chosen page beside two summary cards and a list. */
function DesktopMiniature() {
  return (
    <span className='flex size-full gap-1.5 p-1.5'>
      <span className='flex w-1/5 flex-col gap-1 pt-0.5'>
        <span className='mb-1 size-1.5 rounded-xs bg-(--preview-accent)' />
        <span className='h-1.5 rounded-xs bg-(--preview-selection)' />
        <span className='h-1 w-3/4 rounded-full bg-(--preview-muted)' />
        <span className='h-1 w-2/3 rounded-full bg-(--preview-muted)' />
        <span className='h-1 w-3/4 rounded-full bg-(--preview-muted)' />
      </span>
      <span className='flex flex-1 flex-col gap-1'>
        <span className='grid grid-cols-2 gap-1'>
          <MiniCard />
          <MiniCard />
        </span>
        <span className='flex flex-1 flex-col gap-1 rounded-xs border border-(--preview-border) bg-(--preview-surface) p-1'>
          <span className='h-1 w-3/4 rounded-full bg-(--preview-muted)' />
          <span className='h-1 w-2/3 rounded-full bg-(--preview-muted)' />
          <span className='h-1 w-3/4 rounded-full bg-(--preview-muted)' />
        </span>
      </span>
    </span>
  );
}

function MiniCard() {
  return (
    <span className='flex flex-col gap-1 rounded-xs border border-(--preview-border) bg-(--preview-surface) p-1'>
      <span className='h-1 w-1/2 rounded-full bg-(--preview-muted)' />
      <span className='h-1.5 w-3/4 rounded-full bg-(--preview-text)' />
    </span>
  );
}

/** Wisp on a phone, in miniature: a card with an action, another card, and the tab bar. */
function PhoneMiniature() {
  return (
    <span className='flex size-full flex-col'>
      <span className='flex flex-1 flex-col gap-1.5 p-1.5'>
        <span className='flex flex-col gap-1 rounded-xs border border-(--preview-border) bg-(--preview-surface) p-1.5'>
          <span className='h-1 w-1/2 rounded-full bg-(--preview-muted)' />
          <span className='h-1.5 w-3/4 rounded-full bg-(--preview-text)' />
          <span className='mt-1 h-1.5 w-1/3 rounded-full bg-(--preview-accent)' />
        </span>
        <span className='flex flex-col gap-1 rounded-xs border border-(--preview-border) bg-(--preview-surface) p-1.5'>
          <span className='h-1 w-3/4 rounded-full bg-(--preview-muted)' />
          <span className='h-1 w-2/3 rounded-full bg-(--preview-muted)' />
        </span>
      </span>
      <span className='flex h-1/8 items-center justify-around border-t border-(--preview-border) bg-(--preview-surface)'>
        <span className='size-1.5 rounded-full bg-(--preview-accent)' />
        <span className='size-1.5 rounded-full bg-(--preview-muted)' />
        <span className='size-1.5 rounded-full bg-(--preview-muted)' />
        <span className='size-1.5 rounded-full bg-(--preview-muted)' />
      </span>
    </span>
  );
}

function Miniature({
  palette,
  phone,
  className,
}: {
  palette: 'light' | 'dark';
  phone: boolean;
  className?: string;
}) {
  return (
    <span
      style={PALETTES[palette]}
      className={cn('absolute inset-0 bg-(--preview-page)', className)}
    >
      {phone ? <PhoneMiniature /> : <DesktopMiniature />}
    </span>
  );
}

/** The theme in miniature, shaped like the screen it is chosen on: a page on a computer, a phone on a phone. */
function Preview({theme, phone}: {theme: Theme; phone: boolean}) {
  return (
    <span
      aria-hidden='true'
      className={cn(
        'relative block w-full overflow-hidden border',
        phone ? 'mx-auto aspect-[9/16] max-w-24 rounded-lg' : 'aspect-[16/10] rounded-md',
      )}
    >
      {theme === 'system' ? (
        <>
          {/* Half and half, split corner to corner, the device deciding which shows: dark underneath, light over the top
              left. A gradient mask with a one-pixel blend draws the split smoothly, where a clip path steps; aimed at
              the bottom right corner, its middle runs from the bottom left corner to the top right one. */}
          <Miniature palette='dark' phone={phone} />
          <Miniature
            palette='light'
            phone={phone}
            className='[mask-image:linear-gradient(to_bottom_right,black_calc(50%_-_0.5px),transparent_calc(50%_+_0.5px))]'
          />
        </>
      ) : (
        <Miniature palette={theme} phone={phone} />
      )}
    </span>
  );
}

/** The theme as preview tiles, the chosen one in the pick lists' selection tint. */
export function ThemeSwitcher() {
  const {theme, setTheme} = useTheme();
  const phone = useIsMobile();

  return (
    <ToggleGroup
      type='single'
      aria-labelledby='theme-heading'
      value={theme}
      // Radix clears the value when the active item is clicked again; keep a theme selected.
      onValueChange={(value) => value && setTheme(value as Theme)}
      className='grid grid-cols-3 items-stretch gap-2'
    >
      {OPTIONS.map(({value, label}) => (
        <ToggleGroupItem
          key={value}
          value={value}
          className='h-auto touch-manipulation flex-col gap-2 border bg-card p-1.5 pb-2 text-body-small font-medium hover:bg-accent hover:text-foreground active:bg-accent data-[state=on]:border-selection-hover data-[state=on]:bg-selection data-[state=on]:text-foreground data-[state=on]:hover:bg-selection-hover'
        >
          <Preview theme={value} phone={phone} />
          {label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

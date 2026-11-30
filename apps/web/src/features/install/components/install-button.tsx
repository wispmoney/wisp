import {Slot} from '@radix-ui/react-slot';
import {Share, SquarePlus} from 'lucide-react';
import {
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useRef,
  useState,
} from 'react';

import {Button, type ButtonProps} from '@/components/ui/button';
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog';
import {iosVersion, promptInstall} from '@/utils/installed-app';

import type {InstallWay} from '../use-install';

/**
 * Installs Wisp the way this device allows: Chrome's own install dialog, or on iPhone and iPad the Share › Add to
 * Home Screen steps. Renders nothing where neither applies. `trigger` replaces the button with the caller's own
 * control, such as a Settings row.
 */
export function InstallButton({
  way,
  children,
  trigger,
  ...props
}: {way: InstallWay; children?: ReactNode; trigger?: ReactElement} & Omit<ButtonProps, 'onClick'>) {
  const [steps, setSteps] = useState(false);
  const openerRef = useRef<HTMLElement | null>(null);
  if (way !== 'steps' && way !== 'prompt') return null;
  const install = (event: MouseEvent<HTMLElement>) => {
    if (way === 'prompt') return void promptInstall();
    openerRef.current = event.currentTarget;
    setSteps(true);
  };
  return (
    <>
      {trigger ? (
        <Slot onClick={install}>{trigger}</Slot>
      ) : (
        <Button {...props} onClick={install}>
          {children}
        </Button>
      )}
      {way === 'steps' && (
        <HomeScreenSteps open={steps} onOpenChange={setSteps} openerRef={openerRef} />
      )}
    </>
  );
}

const BROWSER_CONTROL =
  'inline-flex items-center gap-1 rounded-md border px-1.5 font-medium [&_svg]:size-3.5';

/** The browser's steps to add Wisp to the Home Screen, which no page can do for the owner. */
function HomeScreenSteps({
  open,
  onOpenChange,
  openerRef,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  openerRef: RefObject<HTMLElement | null>;
}) {
  const steps: ReactNode[] = [
    <>
      Tap{' '}
      <span className={BROWSER_CONTROL}>
        <Share aria-hidden='true' />
        Share
      </span>{' '}
      in the browser&apos;s toolbar
    </>,
    <>
      Scroll and tap{' '}
      <span className={BROWSER_CONTROL}>
        <SquarePlus aria-hidden='true' />
        Add to Home Screen
      </span>
    </>,
    <>
      Tap <span className='font-medium'>Add</span>. It then opens from its own icon.
    </>,
  ];
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent
        dismiss='close'
        onCloseAutoFocus={(event) => {
          if (!openerRef.current?.isConnected) return;
          event.preventDefault();
          openerRef.current.focus();
        }}
      >
        <ResponsiveDialogHeader className='text-start'>
          <ResponsiveDialogTitle>Add Wisp to your Home Screen</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            It opens from its own icon, without the browser&apos;s address bar.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody className='grid gap-3 pb-4 md:pb-0'>
          <ol className='grid gap-3'>
            {steps.map((step, index) => (
              <li key={index} className='flex items-center gap-3 text-body'>
                <span
                  aria-hidden='true'
                  className='grid size-6 shrink-0 place-items-center rounded-full bg-muted text-label font-semibold'
                >
                  {index + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          {/* Before iOS 16.4 only Safari adds to the Home Screen; later, every browser's Share menu does. */}
          {(iosVersion() ?? Infinity) < 1604 && (
            <p className='text-body-small text-muted-foreground'>
              On this iOS version, only Safari can do this. Using another browser? Open this page in
              Safari.
            </p>
          )}
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

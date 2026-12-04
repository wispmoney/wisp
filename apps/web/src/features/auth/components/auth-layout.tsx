import {Link} from '@tanstack/react-router';
import {motion, useReducedMotion} from 'framer-motion';
import {useEffect, useState} from 'react';

import {LogoLink} from '@/components/shared/layout/logo-link';
import {OFFICIAL_ADDRESSES_ID} from '@/features/support/constants';

import {cardVariants} from '../constants/animations';

type AuthLayoutProps = {
  title: string;
  children: React.ReactNode;
  disabledLogoLink?: boolean;
  officialLink?: boolean;
};

// Chrome counts the heading or card text as the page's largest paint only once it is painted visibly, so fading them in
// on page load delays that paint until the fade's end, after the page's other requests.
let authPageShown = false;

/** Whether an auth heading or card fades in as it mounts: never on the tab's first auth page or under reduced motion. */
function useEntrance() {
  const [afterFirstPage] = useState(() => authPageShown);
  const reduceMotion = useReducedMotion();
  return afterFirstPage && !reduceMotion;
}

export function AuthLayout({
  title,
  children,
  disabledLogoLink = false,
  officialLink = false,
}: AuthLayoutProps) {
  const cardEnters = useEntrance();

  return (
    <div
      data-testid='auth-page'
      className='auth-page relative flex min-h-dvh w-full flex-col items-center justify-center overflow-x-hidden bg-background px-4 py-3 sm:px-6 sm:py-8'
    >
      <div className='relative z-10 flex w-full max-w-104 flex-col items-center'>
        <div className='auth-header mb-3 flex flex-col items-center gap-2 text-center sm:mb-6 sm:gap-4'>
          <LogoLink
            className='flex size-12 items-center justify-center text-foreground'
            disabled={disabledLogoLink}
          />
          <AuthTitle key={title} title={title} />
        </div>
        <motion.section
          variants={cardVariants}
          initial={cardEnters ? 'hidden' : false}
          animate='visible'
          layout
          aria-labelledby='auth-title'
          data-testid='auth-content'
          transition={{layout: {duration: 0.3, type: 'spring', bounce: 0.2}}}
          className='auth-card w-full rounded-lg border bg-card p-4 text-card-foreground'
        >
          {children}
        </motion.section>
        {officialLink && (
          <footer className='mt-4 text-center text-body-small'>
            <Link
              to='/help'
              hash={OFFICIAL_ADDRESSES_ID}
              className='inline-flex min-h-11 items-center px-2 text-muted-foreground underline decoration-muted underline-offset-4 hover:text-foreground hover:decoration-foreground'
            >
              Official addresses
            </Link>
          </footer>
        )}
      </div>
    </div>
  );
}

function AuthTitle({title}: {title: string}) {
  const fadeIn = useEntrance();
  useEffect(() => {
    authPageShown = true;
  }, []);

  return (
    <motion.h1
      id='auth-title'
      initial={fadeIn ? {opacity: 0, y: 5} : false}
      animate={{opacity: 1, y: 0}}
      exit={{opacity: 0, y: -5}}
      transition={{duration: 0.3, ease: 'easeOut'}}
      className='text-page-title'
    >
      {title}
    </motion.h1>
  );
}

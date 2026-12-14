type AppBodyLayoutProps = {
  children: React.ReactNode;
};

/**
 * Pages don't adjust it, so titles and content start in the same place. A page part that runs to the card's edges
 * takes `-mx-(--page-inset)` and pads its content by `--page-inset`.
 */
export function AppBodyLayout({children}: AppBodyLayoutProps) {
  return (
    <div className='mx-auto my-6 max-w-7xl px-(--page-inset) [--page-inset:--spacing(4)] has-data-framed-title:mt-0 md:[--page-inset:--spacing(6)]'>
      {children}
    </div>
  );
}

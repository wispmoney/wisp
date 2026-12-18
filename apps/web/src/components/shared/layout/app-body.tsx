type AppBodyLayoutProps = {
  children: React.ReactNode;
};

export function AppBodyLayout({children}: AppBodyLayoutProps) {
  return (
    <div className='mx-auto my-6 max-w-7xl px-(--page-inset) [--page-inset:--spacing(4)] has-data-framed-title:mt-0 md:[--page-inset:--spacing(6)]'>
      {children}
    </div>
  );
}

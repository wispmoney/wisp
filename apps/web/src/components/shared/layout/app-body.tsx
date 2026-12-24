type AppBodyLayoutProps = {
  children: React.ReactNode;
};

export function AppBodyLayout({children}: AppBodyLayoutProps) {
  return (
    <div className='mx-auto mt-3 mb-6 max-w-7xl px-(--page-inset) [--page-inset:--spacing(4)] has-data-framed-title:mt-0 wide:mt-6 md:[--page-inset:--spacing(6)]'>
      {children}
    </div>
  );
}

type AppBodyLayoutProps = {
  children: React.ReactNode;
};

export function AppBodyLayout({children}: AppBodyLayoutProps) {
  return (
    <div
      data-old-column=''
      className='mx-auto mt-3 mb-6 max-w-7xl px-(--page-inset) [--page-inset:--spacing(4)] has-data-framed-title:mt-0 wide:mt-page-top wide:mb-page-top md:[--page-inset:--spacing(6)]'
    >
      {children}
    </div>
  );
}

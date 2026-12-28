export function SentenceBone({children}: {children: string}) {
  return (
    <span
      aria-hidden='true'
      className='animate-pulse text-transparent line-through decoration-muted decoration-10 select-none motion-reduce:animate-none'
    >
      {children}
    </span>
  );
}

export function LoadingLabel({children = 'Loading'}: {children?: string}) {
  return <span className='sr-only'>{children}</span>;
}

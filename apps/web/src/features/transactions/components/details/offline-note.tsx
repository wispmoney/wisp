export function OfflineNote({children}: {children: string}) {
  return (
    <p role='status' className='text-detail text-ink-quiet'>
      {children}
    </p>
  );
}

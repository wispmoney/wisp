export function RowBones({count}: {count: number}) {
  return (
    <div aria-hidden className='motion-safe:animate-breathe'>
      {Array.from({length: count}, (_, index) => (
        <div key={index} data-bone-row className='flex min-h-row items-center'>
          <span className='row-bones w-full' />
        </div>
      ))}
    </div>
  );
}

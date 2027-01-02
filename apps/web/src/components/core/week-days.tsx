const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function WeekDays() {
  return (
    <div
      aria-hidden
      data-stands
      className='grid grid-cols-7 gap-day-gap py-1.5 text-center text-tick text-ink-quiet wide:pb-3'
    >
      {WEEK.map((name, index) => (
        <span key={name} data-day-room={index === 0 || undefined} className='truncate'>
          {name}
        </span>
      ))}
    </div>
  );
}

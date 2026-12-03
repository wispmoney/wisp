import {cn} from '@/utils/cn';

/** One titled part of Help, the privacy notice or Terms. */
export function PageSection({
  title,
  children,
  className,
  id,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section className={cn('space-y-3', className)}>
      <h2 id={id ?? sectionId(title)} className='scroll-mt-6 text-section-title text-pretty'>
        {title}
      </h2>
      <div className='space-y-3 text-body leading-relaxed [&_li]:ml-5 [&_ul]:list-disc [&_ul]:space-y-2'>
        {children}
      </div>
    </section>
  );
}

/** A section's anchor, from its title: "Who is responsible" is #who-is-responsible. */
function sectionId(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

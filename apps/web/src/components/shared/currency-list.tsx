import type {ReportingCurrency} from '@wisp/contracts';
import {Check} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';

import {SearchInput} from '@/components/shared/search-input';
import {CHOICE_LIST, CHOICE_ROW} from '@/components/ui/choice-list';
import {ScrollArea} from '@/components/ui/scroll-area';
import {cn} from '@/utils/cn';
import {currencyName, matchesCurrency} from '@/utils/currency-names';

const ROW = cn(CHOICE_ROW, 'grid grid-cols-[1rem_auto_minmax(0,1fr)] items-center gap-3');

type CurrencyListProps = {
  settings: Pick<ReportingCurrency, 'options' | 'connectedCurrencies'>;
  value: string | null;
  onSelect: (currency: string) => void;
  disabled?: boolean;
  saving?: string | null;
  searchClassName?: string;
};

export function CurrencyList({
  settings,
  value,
  onSelect,
  disabled,
  saving,
  searchClassName,
}: CurrencyListProps) {
  const [query, setQuery] = useState('');
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({block: 'center'});
  }, []);
  const own = settings.options.filter((code) => settings.connectedCurrencies.includes(code));
  const other = settings.options.filter((code) => !own.includes(code));
  const groups = [
    {label: 'Your accounts', codes: own.filter((code) => matchesCurrency(code, query))},
    {
      label: own.length > 0 ? 'Other currencies' : 'All currencies',
      codes: other.filter((code) => matchesCurrency(code, query)),
    },
  ].filter((group) => group.codes.length > 0);

  const choices =
    groups.length === 0 ? (
      <p className='px-4 py-8 text-center text-body-small text-balance text-muted-foreground'>
        No currency called &quot;{query}&quot;
      </p>
    ) : (
      <div className='grid gap-3'>
        {groups.map((group) => (
          <section key={group.label} aria-label={group.label}>
            <h3 className='px-2 pb-1 text-body-small font-medium text-muted-foreground'>
              {group.label}
            </h3>
            <ul className={CHOICE_LIST} aria-label={group.label}>
              {group.codes.map((code) => {
                const isCurrent = code === value;
                const name = currencyName(code);
                return (
                  <li key={code}>
                    <button
                      type='button'
                      className={ROW}
                      aria-current={isCurrent || undefined}
                      aria-label={name === code ? code : `${code} ${name}`}
                      disabled={disabled}
                      onClick={() => onSelect(code)}
                    >
                      <span aria-hidden='true'>{isCurrent && <Check className='size-4' />}</span>
                      <span>{code}</span>
                      <span className='min-w-0 truncate text-right text-body-small text-muted-foreground'>
                        {saving === code ? 'Saving…' : name !== code && name}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    );

  return (
    <div className='flex min-h-0 flex-1 flex-col short:flex-none'>
      <SearchInput
        variant='panel'
        value={query}
        onValueChange={setQuery}
        placeholder='Search by code or name'
        aria-label='Search currencies'
        autoComplete='off'
        enterKeyHint='search'
        wrapperClassName={cn('mb-2', searchClassName)}
        data-testid='currency-search'
      />
      <ScrollArea key={query} type='auto' className='-mx-2 min-h-0 flex-1 short:flex-none'>
        <div ref={list} className='pr-5 pl-2'>
          {choices}
        </div>
      </ScrollArea>
    </div>
  );
}

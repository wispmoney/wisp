import {TAG_COLORS} from '@wisp/contracts';
import {ShoppingBasket} from 'lucide-react';
import type {ReactNode} from 'react';

import {Mark} from '@/components/core/mark';
import {PropertyGroup, PropertyRow} from '@/components/core/property-row';
import {Row, RowLink} from '@/components/core/row';
import {NoteSign, RowSigns, SignedTitle} from '@/features/banking/components/row-signs';
import {TagLabel} from '@/features/banking/components/tag-label';
import {type Signed, hasSigns} from '@/features/banking/utils/spoken-signs';
import {inTurn} from '@/utils/in-turn';

import {Chapter, LONG_NAME, Specimen, Specimens} from './parts';

const BASKET = <Mark icon={<ShoppingBasket />} />;
const CELLS: [ReactNode, ReactNode] = [<span key='category'>Groceries</span>, null];
const NAMES = ['Holiday', 'Work', 'Shared', 'Home', 'Gifts', 'Car', 'Garden', 'School', 'Hobby'];
const NINE = NAMES.map((name, index) => ({
  id: name,
  name,
  color: inTurn(TAG_COLORS, index),
}));
const PLAIN: Signed = {note: null, tags: [], recurring: false, transactionStatus: 'BOOK'};
const EVERYTHING: Signed = {
  note: 'Split with the neighbours',
  tags: NINE,
  recurring: true,
  transactionStatus: 'PDNG',
};
const ROWS: [sample: string, name: string, signs: Signed][] = [
  ['signs-none', 'Example Shop', PLAIN],
  ['signs-pending', 'Example Shop', {...PLAIN, transactionStatus: 'PDNG'}],
  ['signs-recurring', 'Example Gym', {...PLAIN, recurring: true}],
  ['signs-note', 'Example Shop', {...PLAIN, note: 'Birthday present'}],
  ['signs-tag', 'Example Shop', {...PLAIN, tags: NINE.slice(0, 1)}],
];

const nothing = () => undefined;

const rowOf = (name: string, signs: Signed) => ({
  leading: BASKET,
  title: <SignedTitle name={name} transaction={signs} />,
  signs: hasSigns(signs) && <RowSigns transaction={signs} tagsAs='label' />,
  detail: (
    <RowSigns transaction={signs} tagsAs='count'>
      <span className='min-w-0 truncate'>Groceries</span>
    </RowSigns>
  ),
  cells: CELLS,
  value: '−€11.71',
});

export function SignParts() {
  return (
    <Chapter id='signs' title='Tags, notes and signs'>
      <Specimens>
        {(['row', 'details', 'choice'] as const).map((size) => (
          <Specimen key={size} state={`Tag: ${size}`}>
            <div className='flex flex-wrap items-start gap-2'>
              <span data-sample={`tag-${size}`} className='flex'>
                <TagLabel tag={{name: 'Holiday', color: 'blue'}} size={size} />
              </span>
              {TAG_COLORS.map((color) => (
                <TagLabel key={color} tag={{name: color, color}} size={size} />
              ))}
            </div>
          </Specimen>
        ))}
        <Specimen state='Tag with a long name'>
          <div data-sample='tag-long' className='flex w-40'>
            <TagLabel tag={{name: LONG_NAME, color: 'violet'}} />
          </div>
        </Specimen>
        <div className='min-w-0 wide:col-span-2'>
          <Specimen state='Rows: no sign, one of each, all of them'>
            {ROWS.map(([sample, name, signs]) => (
              <div key={sample} className='@container/rows'>
                <Row data-sample={sample} onClick={nothing} {...rowOf(name, signs)} />
              </div>
            ))}
            <div className='@container/rows'>
              <Row
                data-sample='signs-all'
                onClick={nothing}
                {...rowOf('Example Shop', EVERYTHING)}
                signs={<RowSigns transaction={EVERYTHING} tagsAs='label' />}
              />
            </div>
            <div className='@container/rows'>
              <RowLink
                data-sample='signs-all-long'
                look='list'
                to='/'
                {...rowOf(LONG_NAME, EVERYTHING)}
                signs={<RowSigns transaction={EVERYTHING} tagsAs='label' />}
              />
            </div>
          </Specimen>
        </div>
        <Specimen state='Tags and a note in the details'>
          <PropertyGroup>
            <PropertyRow
              data-sample='property-tags'
              label='Tags'
              look='labels'
              value={NINE.map((tag) => (
                <TagLabel key={tag.id} tag={tag} />
              ))}
              onClick={nothing}
            />
            <PropertyRow
              data-sample='property-note'
              label='Note'
              look='note'
              mark={<NoteSign />}
              value={`${LONG_NAME}. `.repeat(8)}
              onClick={nothing}
            />
          </PropertyGroup>
        </Specimen>
      </Specimens>
    </Chapter>
  );
}

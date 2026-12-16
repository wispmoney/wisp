import {type ReactNode, useState} from 'react';

import {wholeCents} from '@/features/dashboard/utils/format';
import {cn} from '@/utils/cn';

import type {MoneyFlow, MoneyFlowNode} from '../utils/money-flow';
import {nodeColor, opens} from '../utils/money-flow-nodes';
import {NEUTRAL_SLICE_COLOR, shareLabel} from '../utils/spending-slices';
import {type FlowLinks, NodeLink} from './money-flow-node';

export const FLOW_COLUMNS =
  'grid grid-cols-[minmax(0,10rem)_minmax(4rem,1fr)_0.5rem_minmax(4rem,1fr)_minmax(0,13rem)]';

// Sixteenths of a rem, so the diagram grows with the text beside it.
/** Room per node, so its two-line label fits; the diagram is never shorter than {@link MIN_HEIGHT}. */
const NODE_ROOM = 44;
const MIN_HEIGHT = 240;
const GAP = 8;
const LABEL = 36;
const rem = (units: number) => `${units / 16}rem`;

type Placed = MoneyFlowNode & {
  y: number;
  h: number;
  /** Where its band meets the middle bar. */
  join: number;
  labelY: number;
};

/**
 * Each node gets at least a label's height, with its bar and label centred in it, so a label always sits beside its own
 * bar. A side of small nodes can so run taller than the middle bar.
 */
function place(nodes: MoneyFlowNode[], scale: number): Placed[] {
  let top = 0;
  let join = 0;
  return nodes.map((node) => {
    const h = Math.max(2, node.cents * scale);
    const room = Math.max(h, LABEL);
    const placed = {
      ...node,
      y: top + (room - h) / 2,
      h,
      join,
      labelY: top + (room - LABEL) / 2,
    };
    top += room + GAP;
    join += node.cents * scale;
    return placed;
  });
}

const bottomOf = (nodes: Placed[]) =>
  Math.max(0, ...nodes.map(({y, h, labelY}) => Math.max(y + h, labelY + LABEL)));

/** A band between a node and the middle bar, drawn on a 100-wide box stretched to its column. */
function band(fromTop: number, fromBottom: number, toTop: number, toBottom: number) {
  return `M0,${fromTop} C50,${fromTop} 50,${toTop} 100,${toTop} L100,${toBottom} C50,${toBottom} 50,${fromBottom} 0,${fromBottom} Z`;
}

/** Labels are text beside each side, so long names truncate instead of shrinking. */
export function MoneyFlowDiagram({
  flow,
  currency,
  links,
}: {
  flow: MoneyFlow;
  currency: string | null;
  links: FlowLinks;
}) {
  const [active, setActive] = useState<string | null>(null);
  const count = Math.max(flow.sources.length, flow.targets.length);
  const scale = (Math.max(MIN_HEIGHT, count * NODE_ROOM) - GAP * (count - 1)) / flow.total;
  const left = place(flow.sources, scale);
  const right = place(flow.targets, scale);
  const middle = flow.total * scale;
  const height = Math.max(middle, bottomOf(left), bottomOf(right));
  const column = {currency, links, height, onActive: setActive};

  return (
    <div className={FLOW_COLUMNS} onPointerLeave={() => setActive(null)}>
      <p className='col-span-full pb-5 text-body-small text-muted-foreground'>
        <Total>{wholeCents(flow.income, currency)}</Total> came in,{' '}
        <Total>{wholeCents(flow.spending, currency)}</Total> went out
      </p>
      <NodeColumn nodes={left} side='left' {...column} />
      <Bands
        height={height}
        active={active}
        onActive={setActive}
        bands={left.map((node) => ({
          node,
          d: band(node.y, node.y + node.h, node.join, node.join + node.cents * scale),
        }))}
      />
      <div aria-hidden='true'>
        <div
          className='rounded-xs'
          style={{height: rem(middle), background: NEUTRAL_SLICE_COLOR}}
        />
      </div>
      <Bands
        height={height}
        active={active}
        onActive={setActive}
        bands={right.map((node) => ({
          node,
          d: band(node.join, node.join + node.cents * scale, node.y, node.y + node.h),
        }))}
      />
      <NodeColumn nodes={right} side='right' {...column} />
    </div>
  );
}

export function SideTotal({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <p className={cn('min-w-0 pb-3 text-body-small text-muted-foreground', className)}>
      {label} <Total>{children}</Total>
    </p>
  );
}

function Total({children}: {children: ReactNode}) {
  return <span className='numeric font-medium whitespace-nowrap text-foreground'>{children}</span>;
}

type Follow = {active: string | null; onActive: (key: string | null) => void};

function bandOpacity(active: string | null, key: string) {
  if (active === null) return 0.2;
  return active === key ? 0.45 : 0.06;
}

function Bands({
  bands,
  height,
  active,
  onActive,
}: {bands: {node: Placed; d: string}[]; height: number} & Follow) {
  return (
    <svg
      aria-hidden='true'
      viewBox={`0 0 100 ${height}`}
      preserveAspectRatio='none'
      className='w-full'
      style={{height: rem(height)}}
    >
      {bands.map(({node, d}) => (
        <path
          key={node.key}
          data-testid='money-flow-band'
          data-node={node.key}
          d={d}
          fill={nodeColor(node)}
          fillOpacity={bandOpacity(active, node.key)}
          className='transition-[fill-opacity] duration-150 motion-reduce:transition-none'
          onPointerEnter={() => onActive(node.key)}
        />
      ))}
    </svg>
  );
}

function NodeColumn({
  nodes,
  side,
  currency,
  links,
  height,
  onActive,
}: {
  nodes: Placed[];
  side: 'left' | 'right';
  currency: string | null;
  links: FlowLinks;
  height: number;
} & Pick<Follow, 'onActive'>) {
  const left = side === 'left';
  return (
    <ul
      aria-label={left ? 'Came in' : 'Went out'}
      className='relative min-w-0'
      style={{height: rem(height)}}
    >
      {nodes.map((node) => (
        <li key={node.key} data-testid={left ? 'money-flow-source' : 'money-flow-target'}>
          <span
            aria-hidden='true'
            className={cn('absolute w-2 rounded-xs', left ? 'right-0' : 'left-0')}
            style={{top: rem(node.y), height: rem(node.h), background: nodeColor(node)}}
          />
          <NodeLink
            node={node}
            links={links}
            className={cn(
              // On touch the target takes half the gap on either side, up to the next one.
              'group absolute flex w-full flex-col rounded-sm pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-1',
              left ? 'right-0 items-end pr-4 text-right' : 'left-0 pl-4',
              opens(node) && 'focus-visible:outline-2 focus-visible:outline-ring',
            )}
            style={{top: rem(node.labelY), height: rem(LABEL)}}
            onPointerEnter={() => onActive(node.key)}
            onFocus={() => onActive(node.key)}
            onBlur={() => onActive(null)}
          >
            <span
              className={cn(
                'max-w-full truncate text-body-small',
                opens(node) && 'group-hover:underline',
              )}
            >
              {node.label}
            </span>
            <span className='max-w-full truncate numeric text-caption leading-4 text-muted-foreground'>
              {wholeCents(node.cents, currency)}
              {!left && ` · ${shareLabel(node.share)}`}
            </span>
          </NodeLink>
        </li>
      ))}
    </ul>
  );
}

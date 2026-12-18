import {type ReactNode, useState} from 'react';

import {wholeCents} from '@/features/dashboard/utils/format';
import {cn} from '@/utils/cn';

import type {MoneyFlow, MoneyFlowNode} from '../utils/money-flow';
import {nodeColor, opens} from '../utils/money-flow-nodes';
import {NEUTRAL_SLICE_COLOR, shareLabel} from '../utils/spending-slices';
import {type FlowLinks, NodeLink} from './money-flow-node';

export const FLOW_COLUMNS =
  'grid grid-cols-[minmax(0,10rem)_minmax(4rem,1fr)_0.5rem_minmax(4rem,1fr)_minmax(0,13rem)]';

const NODE_ROOM_SIXTEENTHS = 44;
const MIN_HEIGHT_SIXTEENTHS = 240;
const GAP_SIXTEENTHS = 8;
const LABEL_SIXTEENTHS = 36;
const sixteenthsToRem = (sixteenths: number) => `${sixteenths / 16}rem`;

type Placed = MoneyFlowNode & {
  y: number;
  h: number;
  join: number;
  labelY: number;
};

function place(nodes: MoneyFlowNode[], scale: number): Placed[] {
  let top = 0;
  let join = 0;
  return nodes.map((node) => {
    const h = Math.max(2, node.cents * scale);
    const room = Math.max(h, LABEL_SIXTEENTHS);
    const placed = {
      ...node,
      y: top + (room - h) / 2,
      h,
      join,
      labelY: top + (room - LABEL_SIXTEENTHS) / 2,
    };
    top += room + GAP_SIXTEENTHS;
    join += node.cents * scale;
    return placed;
  });
}

const bottomOf = (nodes: Placed[]) =>
  Math.max(0, ...nodes.map(({y, h, labelY}) => Math.max(y + h, labelY + LABEL_SIXTEENTHS)));

function band(fromTop: number, fromBottom: number, toTop: number, toBottom: number) {
  return `M0,${fromTop} C50,${fromTop} 50,${toTop} 100,${toTop} L100,${toBottom} C50,${toBottom} 50,${fromBottom} 0,${fromBottom} Z`;
}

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
  const scale =
    (Math.max(MIN_HEIGHT_SIXTEENTHS, count * NODE_ROOM_SIXTEENTHS) - GAP_SIXTEENTHS * (count - 1)) /
    flow.total;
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
          style={{height: sixteenthsToRem(middle), background: NEUTRAL_SLICE_COLOR}}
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
      style={{height: sixteenthsToRem(height)}}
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
      style={{height: sixteenthsToRem(height)}}
    >
      {nodes.map((node) => (
        <li key={node.key} data-testid={left ? 'money-flow-source' : 'money-flow-target'}>
          <span
            aria-hidden='true'
            className={cn('absolute w-2 rounded-xs', left ? 'right-0' : 'left-0')}
            style={{
              top: sixteenthsToRem(node.y),
              height: sixteenthsToRem(node.h),
              background: nodeColor(node),
            }}
          />
          <NodeLink
            node={node}
            links={links}
            className={cn(
              'group absolute flex w-full flex-col rounded-sm pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-1',
              left ? 'right-0 items-end pr-4 text-right' : 'left-0 pl-4',
              opens(node) && 'focus-visible:outline-2 focus-visible:outline-ring',
            )}
            style={{top: sixteenthsToRem(node.labelY), height: sixteenthsToRem(LABEL_SIXTEENTHS)}}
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

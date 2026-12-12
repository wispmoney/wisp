import {wholeCents} from '@/features/dashboard/utils/format';
import {cn} from '@/utils/cn';

import type {MoneyFlow, MoneyFlowNode} from '../utils/money-flow';
import {nodeColor, opens} from '../utils/money-flow-nodes';
import {shareLabel} from '../utils/spending-slices';
import {SideTotal} from './money-flow-diagram';
import {type FlowLinks, NodeLink} from './money-flow-node';

/** The money flow where the diagram does not fit: both its sides as rows, the second under a bar of its shares. */
export function MoneyFlowLists({
  flow,
  currency,
  links,
}: {
  flow: MoneyFlow;
  currency: string | null;
  links: FlowLinks;
}) {
  const rows = {currency, links};
  return (
    <div className='grid grid-cols-1 gap-5'>
      <div>
        <SideTotal label='Came in' className='pb-1'>
          {wholeCents(flow.income, currency)}
        </SideTotal>
        <NodeRows nodes={flow.sources} label='Came in' testId='money-flow-source' {...rows} />
      </div>
      <div>
        <SideTotal label='Went out' className='pb-2'>
          {wholeCents(flow.spending, currency)}
        </SideTotal>
        <div aria-hidden='true' className='mb-1 flex h-4 overflow-hidden rounded-sm bg-muted'>
          {flow.targets.map((node) => (
            <span
              key={node.key}
              className='h-full border-r border-card last:border-r-0'
              style={{width: `${node.share * 100}%`, background: nodeColor(node)}}
            />
          ))}
        </div>
        <NodeRows
          nodes={flow.targets}
          label='Went out'
          testId='money-flow-target'
          shares
          {...rows}
        />
      </div>
    </div>
  );
}

function NodeRows({
  nodes,
  label,
  testId,
  shares = false,
  currency,
  links,
}: {
  nodes: MoneyFlowNode[];
  label: string;
  testId: string;
  /** Each row's part of the whole beside its amount. */
  shares?: boolean;
  currency: string | null;
  links: FlowLinks;
}) {
  return (
    <ul aria-label={label} className='grid grid-cols-1'>
      {nodes.map((node) => (
        <li key={node.key} data-testid={testId}>
          <NodeLink
            node={node}
            links={links}
            className={cn(
              'grid min-h-11 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 text-body-small',
              opens(node) &&
                '-mx-2 rounded-md px-2 hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
            )}
          >
            <span
              aria-hidden='true'
              className='size-2.5 rounded-xs'
              style={{background: nodeColor(node)}}
            />
            <span className='wrap-break-word'>{node.label}</span>
            <span className='numeric whitespace-nowrap text-muted-foreground'>
              {wholeCents(node.cents, currency)}
              {shares && ` · ${shareLabel(node.share)}`}
            </span>
          </NodeLink>
        </li>
      ))}
    </ul>
  );
}

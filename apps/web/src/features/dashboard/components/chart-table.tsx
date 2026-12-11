import type {ReactNode} from 'react';

/**
 * A chart's exact values for a screen reader: one row per bar, its first cell naming the bar. A div clips it, since a
 * table won't shrink. A cell may hold the bar's action, and the chart shows that action's focus.
 */
export function ChartTable({
  caption,
  columns,
  rows,
}: {
  caption: string;
  columns: string[];
  rows: {key: string; cells: ReactNode[]}[];
}) {
  return (
    <div className='sr-only'>
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope='col'>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({key, cells: [head, ...rest]}) => (
            <tr key={key}>
              <th scope='row'>{head}</th>
              {rest.map((cell, index) => (
                <td key={index}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

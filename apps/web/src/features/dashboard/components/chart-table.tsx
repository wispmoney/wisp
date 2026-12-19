import type {ReactNode} from 'react';

// https://www.w3.org/TR/CSS22/tables.html#auto-table-layout: a table is never narrower than its content.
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

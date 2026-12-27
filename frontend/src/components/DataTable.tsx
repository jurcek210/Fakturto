import type { ReactNode } from "react";

export type Column<T> = {
  label: string;
  className?: string;
  render: (item: T) => ReactNode;
};

type Props<T> = {
  items: T[];
  columns: Column<T>[];
  rowKey: (item: T) => string;
  className?: string;
};

export default function DataTable<T>({
  items,
  columns,
  rowKey,
  className,
}: Props<T>) {
  return (
    <table role="table" className={className}>
      <thead role="rowgroup">
        <tr role="row">
          {columns.map(({ label, className }) => (
            <th
              key={label}
              scope="col"
              role="columnheader"
              className={className}
            >
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {items.map((item) => (
          <tr key={rowKey(item)} role="row">
            {columns.map(({ label, className, render }) => (
              <td
                key={label}
                role="cell"
                data-label={label}
                className={className}
              >
                {render(item)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

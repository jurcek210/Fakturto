import { formatAmount, formatDate, type InvoiceListItem } from "../invoices";
import DataTable, { type Column } from "./DataTable";

type Props = {
  items: InvoiceListItem[];
  companyLabel?: string;
  actions: Column<InvoiceListItem>[];
};

export default function InvoiceTable({ items, companyLabel, actions }: Props) {
  const columns: Column<InvoiceListItem>[] = [
    { label: "Naloženo", render: (i) => formatDate(i.createdAt) },
  ];
  if (companyLabel) {
    columns.push({ label: companyLabel, render: (i) => i.client.name });
  }
  columns.push(
    { label: "Izdajatelj", render: (i) => i.issuerName ?? "–" },
    {
      label: "Znesek",
      className: "amount",
      render: (i) => formatAmount(i.amount, i.currency),
    },
    { label: "Rok plačila", render: (i) => formatDate(i.dueDate) },
    ...actions,
  );
  return <DataTable items={items} rowKey={(i) => i.id} columns={columns} />;
}

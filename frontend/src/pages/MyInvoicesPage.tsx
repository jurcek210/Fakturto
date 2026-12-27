import InvoiceTable from "../components/InvoiceTable";
import { useList } from "../useList";
import ListState from "../components/ListState";
import Pagination from "../components/Pagination";
import { useState } from "react";
import { Link } from "react-router";
import { clientStatusLabel, type InvoiceListItem } from "../invoices";

// Filter tabs → statuses sent to the API
const FILTERS = [
  { label: "Vsi", status: "" },
  { label: "V obdelavi", status: "UPLOADED,PROCESSING,IN_REVIEW" },
  { label: "Vrnjeni", status: "RETURNED" },
  { label: "Plačani", status: "PAID,ARCHIVED" },
];

export default function MyInvoicesPage() {
  const [filter, setFilter] = useState(FILTERS[0]);
  const [page, setPage] = useState(1);

  const params = new URLSearchParams({
    page: String(page),
    status: filter.status,
  });
  const result = useList<InvoiceListItem>(`/api/invoices?${params}`);
  const data = result?.data;

  const showCompany = new Set(data?.items.map((i) => i.client.id)).size > 1;

  return (
    <>
      <div className="page-heading">
        <h1>Moji računi</h1>
        <Link to="/upload" className="button primary">
          + Naloži račun
        </Link>
      </div>

      <div className="tabs" role="group" aria-label="Status računa">
        {FILTERS.map((f) => (
          <button
            key={f.label}
            onClick={() => {
              setFilter(f);
              setPage(1);
            }}
            aria-pressed={f === filter}
          >
            {f.label}
          </button>
        ))}
      </div>

      {data && (
        <p role="status" className="list-count">
          Število računov: {data.items.length}
        </p>
      )}
      <ListState result={result} empty="Ni računov." />
      {!!data?.items.length && (
        <InvoiceTable
          items={data.items}
          companyLabel={showCompany ? "Podjetje" : undefined}
          actions={[
            {
              label: "Status",
              className: "status",
              render: (i) => (
                <span className={`badge ${i.status}`}>
                  {clientStatusLabel(i)}
                </span>
              ),
            },
            {
              label: "Izvirnik",
              render: (i) => (
                <Link to={`/invoices/${i.id}/document`}>Ogled in tisk</Link>
              ),
            },
          ]}
        />
      )}

      {data && (
        <Pagination page={page} totalPages={data.totalPages} onPage={setPage} />
      )}
    </>
  );
}

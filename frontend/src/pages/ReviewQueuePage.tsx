import InvoiceTable from "../components/InvoiceTable";
import { useList } from "../useList";
import ListState from "../components/ListState";
import Pagination from "../components/Pagination";
import { useState } from "react";
import { Link, useLocation } from "react-router";
import { type InvoiceListItem } from "../invoices";

// Accountant: invoices waiting for review
export default function ReviewQueuePage() {
  const location = useLocation();
  const message = (location.state as { message?: string } | null)?.message;
  const [page, setPage] = useState(1);

  const result = useList<InvoiceListItem>(
    `/api/invoices?status=IN_REVIEW&page=${page}`,
  );
  const data = result?.data;

  return (
    <>
      <h1>V pregledu {data && <span className="count">{data.total}</span>}</h1>
      {message && (
        <p role="status" className="success">
          {message}
        </p>
      )}
      <ListState result={result} empty="Ni računov za pregled." />

      {!!data?.items.length && (
        <InvoiceTable
          items={data.items}
          companyLabel="Stranka"
          actions={[
            {
              label: "Dejanja",
              render: (i) => <Link to={`/review/${i.id}`}>Preglej</Link>,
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

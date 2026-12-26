import { useEffect, useState } from "react";
import { Link } from "react-router";
import { apiFetch } from "../auth";
import {
  clientStatusLabel,
  formatAmount,
  formatDate,
  type InvoiceListItem,
  type Page,
} from "../invoices";

// Filter tabs → statuses sent to the API
const FILTERS = [
  { label: "Vsi", status: "" },
  { label: "V obdelavi", status: "UPLOADED,PROCESSING,IN_REVIEW" },
  { label: "Vrnjeni", status: "RETURNED" },
  { label: "Plačani", status: "PAID,ARCHIVED" },
];

function InvoiceListEmptyState({
  total,
  page,
  filterStatus,
  onFirstPage,
  onClearFilter,
}: {
  total: number;
  page: number;
  filterStatus: string;
  onFirstPage: () => void;
  onClearFilter: () => void;
}) {
  return (
    <div className="invoice-list-empty">
      {total > 0 ? (
        <>
          <p>Na tej strani ni računov.</p>
          {page > 1 ? (
            <button onClick={onFirstPage}>Na prvo stran</button>
          ) : (
            <span>Osvežite stran.</span>
          )}
        </>
      ) : filterStatus ? (
        <>
          <p>Ni računov z izbranim statusom.</p>
          <button onClick={onClearFilter}>Prikaži vse račune</button>
        </>
      ) : (
        <>
          <p>Ni računov.</p>
          <span>
            Naložite prvi račun za spremljanje njegove obdelave in plačila.
          </span>
        </>
      )}
    </div>
  );
}

export default function MyInvoicesPage() {
  const [filter, setFilter] = useState(FILTERS[0]);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<InvoiceListItem> | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({
      page: String(page),
      status: filter.status,
    });
    apiFetch(`/api/invoices?${params}`)
      .then((res) => {
        if (!res.ok) throw new Error("Nalaganje računov ni uspelo.");
        return res.json();
      })
      .then((result) => {
        if (active) setData(result);
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
    };
  }, [filter, page]);

  function selectFilter(nextFilter: (typeof FILTERS)[number]) {
    if (nextFilter === filter && page === 1) return;
    setData(null);
    setLoadError(false);
    setFilter(nextFilter);
    setPage(1);
  }

  function changePage(nextPage: number) {
    setLoadError(false);
    setPage(nextPage);
  }

  const showCompany = new Set(data?.items.map((i) => i.client.id)).size > 1;
  const loading = !data || data.page !== page;

  return (
    <>
      <div className="invoice-list-heading">
        <h1>Moji računi</h1>
        <Link to="/upload" className="button">
          + Naloži račun
        </Link>
      </div>

      <div
        className="invoice-list-filters"
        role="group"
        aria-label="Filtriraj račune"
      >
        {FILTERS.map((f) => (
          <button
            key={f.label}
            aria-pressed={f === filter}
            onClick={() => selectFilter(f)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {loadError ? (
        <p role="alert">Računov ni bilo mogoče naložiti. Osvežite stran.</p>
      ) : loading ? (
        <p role="status">Nalaganje računov …</p>
      ) : data?.items.length === 0 ? (
        <InvoiceListEmptyState
          total={data.total}
          page={page}
          filterStatus={filter.status}
          onFirstPage={() => changePage(1)}
          onClearFilter={() => selectFilter(FILTERS[0])}
        />
      ) : null}
      {!loadError && !!data?.items.length && (
        <div
          className="invoice-list-scroll"
          role="region"
          aria-label="Seznam računov"
          aria-busy={loading}
          tabIndex={0}
        >
          <table className="invoice-list-table">
            <thead>
              <tr>
                <th scope="col">Naloženo</th>
                {showCompany && <th scope="col">Podjetje</th>}
                <th scope="col">Izdajatelj</th>
                <th scope="col" className="invoice-amount">
                  Znesek
                </th>
                <th scope="col">Rok plačila</th>
                <th scope="col">Status</th>
                <th scope="col">Izvirnik</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((i) => (
                <tr key={i.id}>
                  <td className="invoice-date">{formatDate(i.createdAt)}</td>
                  {showCompany && <td>{i.client.name}</td>}
                  <td>{i.issuerName ?? "–"}</td>
                  <td className="invoice-amount">
                    {formatAmount(i.amount, i.currency)}
                  </td>
                  <td className="invoice-date">{formatDate(i.dueDate)}</td>
                  <td>
                    <span className="invoice-status" data-status={i.status}>
                      {clientStatusLabel(i)}
                    </span>
                    {i.status === "RETURNED" && i.statusReason && (
                      <div className="invoice-status-reason">
                        {i.statusReason}
                      </div>
                    )}
                  </td>
                  <td>
                    <Link to={`/invoices/${i.id}/document`}>Ogled in tisk</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && data.totalPages > 1 && (
        <div className="invoice-list-pagination">
          <button disabled={page <= 1} onClick={() => changePage(page - 1)}>
            ← Nazaj
          </button>
          <span>
            Stran {data.page} / {data.totalPages}
          </span>
          <button
            disabled={page >= data.totalPages}
            onClick={() => changePage(page + 1)}
          >
            Naprej →
          </button>
        </div>
      )}
    </>
  );
}

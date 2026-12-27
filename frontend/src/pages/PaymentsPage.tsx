import DataTable from "../components/DataTable";
import { useList } from "../useList";
import ListState from "../components/ListState";
import Pagination from "../components/Pagination";
import { useState } from "react";
import { Link } from "react-router";
import MarkPaidDialog from "../components/MarkPaidDialog";
import { formatAmount, formatDate, type InvoiceListItem } from "../invoices";

// Today in Slovenia as "YYYY-MM-DD"
const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Ljubljana" }).format(
    new Date(),
  );

// Number of days the due date is in the past (0 or less = not overdue)
function daysOverdue(dueDate: string | null) {
  if (!dueDate) return 0;
  const ms = Date.parse(today()) - Date.parse(dueDate.slice(0, 10));
  return Math.round(ms / 86_400_000);
}

// Values for online banking: IBAN without spaces, amount as "1240,00"
const ibanForBank = (iban: string) => iban.replace(/\s+/g, "");
const amountForBank = (amount: string) => {
  const [whole, fraction = ""] = amount.split(".");
  return `${whole},${fraction.padEnd(2, "0")}`;
};

// Clipboard API; if the browser blocks it, the older "copy" command as a fallback
async function copyToClipboard(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = value;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

type ClientOption = { id: string; name: string };

// Accountant: invoices ready for payment, with one-click copying into online banking
export default function PaymentsPage() {
  const [clientId, setClientId] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [toast, setToast] = useState<string | null>(null);
  const [paying, setPaying] = useState<InvoiceListItem | null>(null);
  const [reload, setReload] = useState(0);

  const companies = useList<ClientOption>("/api/clients?pageSize=500");
  const clients = companies?.data?.items ?? [];

  const params = new URLSearchParams({
    status: "READY_FOR_PAYMENT",
    sort: "dueDate",
    page: String(page),
    search,
    ...(clientId ? { clientId } : {}),
  });
  const result = useList<InvoiceListItem>(`/api/invoices?${params}`, reload);
  const data = result?.data;

  function showToast(message: string) {
    setToast(message);
    setTimeout(() => setToast(null), 2000);
  }

  async function copy(value: string, what: string) {
    const ok = await copyToClipboard(value);
    showToast(ok ? `${what} kopiran` : "Kopiranje ni uspelo");
  }

  const copyButton = (value: string | null, what: string) =>
    value && (
      <button
        aria-label={`Kopiraj ${what.toLowerCase()}`}
        title={`Kopiraj ${what.toLowerCase()}`}
        onClick={() => copy(value, what)}
        className="copy"
      >
        <span aria-hidden="true" />
      </button>
    );

  return (
    <>
      <h1>Za plačilo {data && <span className="count">{data.total}</span>}</h1>

      <div className="filters">
        <select
          aria-label="Stranka"
          value={clientId}
          onChange={(e) => {
            setClientId(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Vse stranke</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <input
          type="search"
          aria-label="Išči po izdajatelju ali sklicu"
          placeholder="Išči po izdajatelju ali sklicu"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </div>

      {companies?.failed && (
        <p role="alert">Seznama strank ni bilo mogoče naložiti.</p>
      )}
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}

      {paying && (
        <MarkPaidDialog
          invoice={paying}
          onCancel={() => setPaying(null)}
          onDone={() => {
            setPaying(null);
            setReload(reload + 1);
            showToast("Račun označen kot plačan");
          }}
        />
      )}

      <ListState result={result} empty="Ni računov za plačilo." />
      {!!data?.items.length && (
        <DataTable
          items={data.items}
          rowKey={(i) => i.id}
          className="payments-table"
          columns={[
            {
              label: "Rok plačila",
              render: (i) => {
                const overdue = daysOverdue(i.dueDate);
                return (
                  <div className={overdue > 0 ? "overdue" : undefined}>
                    {formatDate(i.dueDate)}
                    {overdue > 0 && (
                      <div>
                        <small>Zapadel pred {overdue} dnevi</small>
                      </div>
                    )}
                  </div>
                );
              },
            },
            { label: "Stranka", render: (i) => i.client.name },
            { label: "Izdajatelj", render: (i) => i.issuerName ?? "–" },
            {
              label: "Znesek",
              className: "amount",
              render: (i) => (
                <>
                  {formatAmount(i.amount, i.currency)}
                  {copyButton(i.amount && amountForBank(i.amount), "Znesek")}
                </>
              ),
            },
            {
              label: "IBAN",
              className: "iban",
              render: (i) => (
                <>
                  {i.issuerIban ?? "–"}
                  {copyButton(
                    i.issuerIban && ibanForBank(i.issuerIban),
                    "IBAN",
                  )}
                </>
              ),
            },
            {
              label: "Sklic",
              render: (i) => (
                <>
                  {i.paymentReference ?? "–"}
                  {copyButton(i.paymentReference, "Sklic")}
                </>
              ),
            },
            {
              label: "Dejanja",
              render: (i) => (
                <div className="row-actions">
                  <Link to={`/invoices/${i.id}/document`}>
                    Ogled in tisk izvirnika
                  </Link>
                  <button className="primary" onClick={() => setPaying(i)}>
                    Označi kot plačano
                  </button>
                </div>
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

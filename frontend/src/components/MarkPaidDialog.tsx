import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiFetch } from "../auth";
import {
  FILE_ERROR,
  formatAmount,
  isAllowedFile,
  type InvoiceListItem,
} from "../invoices";

// Today in Slovenia as "YYYY-MM-DD" – default and latest allowed payment date
const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Ljubljana" }).format(
    new Date(),
  );

type Props = {
  invoice: InvoiceListItem;
  onDone: () => void;
  onCancel: () => void;
};

export default function MarkPaidDialog({ invoice, onDone, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  const [paidOn, setPaidOn] = useState(today());
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!paidOn) return setError("Obvezen podatek");
    if (paidOn > today())
      return setError("Datum plačila ne sme biti v prihodnosti");
    if (file && !isAllowedFile(file)) return setError(FILE_ERROR);

    const form = new FormData();
    form.append("paidOn", paidOn);
    if (file) form.append("file", file);
    setBusy(true);
    const res = await apiFetch(`/api/invoices/${invoice.id}/mark-paid`, {
      method: "POST",
      body: form,
    }).catch(() => null);
    if (!res) {
      setBusy(false);
      return setError("Plačila ni bilo mogoče shraniti. Poskusite znova.");
    }
    if (res.ok) return onDone();

    const body = await res.json().catch(() => ({}));
    setBusy(false);
    setError(
      body.details?.paidOn?.[0] ?? body.error ?? `Napaka (HTTP ${res.status})`,
    );
  }

  return (
    <dialog
      ref={dialog}
      onCancel={(event) => {
        if (busy) event.preventDefault();
        else onCancel();
      }}
      aria-labelledby="payment-title"
    >
      <form onSubmit={handleSubmit}>
        <h2 id="payment-title">Označi kot plačano</h2>
        <dl>
          <dt>Stranka</dt>
          <dd>{invoice.client.name}</dd>
          <dt>Izdajatelj</dt>
          <dd>{invoice.issuerName}</dd>
          <dt>Znesek</dt>
          <dd>{formatAmount(invoice.amount, invoice.currency)}</dd>
          <dt>IBAN</dt>
          <dd>{invoice.issuerIban}</dd>
          <dt>Sklic</dt>
          <dd>{invoice.paymentReference ?? "–"}</dd>
        </dl>

        <label>
          Datum plačila *
          <input
            type="date"
            value={paidOn}
            max={today()}
            onChange={(e) => setPaidOn(e.target.value)}
            required
          />
        </label>
        <label>
          Potrdilo banke (neobvezno)
          <input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>

        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button type="submit" disabled={busy}>
            {busy ? "Shranjevanje …" : "Potrdi plačilo"}
          </button>
          <button type="button" onClick={onCancel} disabled={busy}>
            Prekliči
          </button>
        </div>
      </form>
    </dialog>
  );
}

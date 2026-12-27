import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { apiFetch } from "../auth";
import DocumentViewer from "../components/DocumentViewer";

type InvoiceOriginals = {
  id: string;
  invoiceNumber: string | null;
  documents: {
    id: string;
    kind: "ORIGINAL" | "PAYMENT_CONFIRMATION";
    mimeType: string;
    originalFilename: string;
  }[];
};

export default function InvoiceDocumentPage() {
  const { id } = useParams();
  if (!id) return <p role="alert">Račun ne obstaja.</p>;
  return <InvoiceOriginalPreview key={id} id={id} />;
}

function InvoiceOriginalPreview({ id }: { id: string }) {
  const [invoice, setInvoice] = useState<InvoiceOriginals | null>(null);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    apiFetch(`/api/invoices/${encodeURIComponent(id)}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          if (!controller.signal.aborted) {
            setError(
              response.status === 404 || response.status === 403
                ? "Račun ne obstaja ali do njega nimate dostopa."
                : "Računa ni bilo mogoče naložiti.",
            );
          }
          return;
        }
        const result: InvoiceOriginals = await response.json();
        if (!controller.signal.aborted) setInvoice(result);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError("Računa ni bilo mogoče naložiti.");
      });
    return () => controller.abort();
  }, [id]);

  if (error) return <p role="alert">{error}</p>;
  if (!invoice)
    return (
      <p role="status" className="loading">
        Nalaganje računa …
      </p>
    );

  const originals = invoice.documents.filter(({ kind }) => kind === "ORIGINAL");
  const original =
    originals.find(({ id }) => id === selected) ?? originals.at(-1);

  return (
    <>
      <div className="invoice-print-controls">
        <h1>
          Izvirnik računa
          {invoice.invoiceNumber ? ` – ${invoice.invoiceNumber}` : ""}
        </h1>
        {original && originals.length > 1 && (
          <p>
            <label htmlFor="invoice-original">Izvirnik </label>
            <select
              id="invoice-original"
              value={original.id}
              onChange={(event) => setSelected(event.target.value)}
            >
              {originals.map(({ id, originalFilename }) => (
                <option key={id} value={id}>
                  {originalFilename}
                </option>
              ))}
            </select>
          </p>
        )}
      </div>
      {original ? (
        <DocumentViewer invoiceId={invoice.id} document={original} printable />
      ) : (
        <p className="empty">Račun nima izvirnika.</p>
      )}
    </>
  );
}

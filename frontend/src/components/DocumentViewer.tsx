import { useEffect, useState } from "react";
import { apiFetch } from "../auth";

type Props = {
  invoiceId: string;
  document: { id: string; mimeType: string; originalFilename: string };
  printable?: boolean;
};

export default function DocumentViewer(props: Props) {
  return (
    <DocumentPreview
      key={`${props.invoiceId}/${props.document.id}`}
      {...props}
    />
  );
}

function DocumentPreview({ invoiceId, document, printable = false }: Props) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [imageReady, setImageReady] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | null = null;
    const invoicePath = encodeURIComponent(invoiceId);
    const documentPath = encodeURIComponent(document.id);
    apiFetch(`/api/invoices/${invoicePath}/documents/${documentPath}/file`, {
      signal: controller.signal,
    })
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.blob();
      })
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [invoiceId, document.id]);

  if (error) return <p role="alert">Datoteke ni mogoče naložiti.</p>;
  if (!url)
    return (
      <p className="loading" role="status">
        Nalaganje datoteke …
      </p>
    );

  // The browser's PDF viewer has its own zoom
  if (document.mimeType === "application/pdf") {
    return (
      <>
        {printable && (
          <p className="actions">
            <a
              className="button"
              href={url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Odpri za tiskanje
            </a>
            <a
              className="button"
              href={url}
              download={document.originalFilename}
            >
              Shrani PDF
            </a>
            <span>
              Za tiskanje uporabite ikono tiskalnika v pregledovalniku PDF.
            </span>
          </p>
        )}
        <iframe
          src={url}
          title={document.originalFilename}
          className="pdf-preview"
        />
      </>
    );
  }

  return (
    <div
      className={printable && imageReady ? "invoice-print-image" : undefined}
    >
      <div className="invoice-print-controls">
        <button
          aria-label="Pomanjšaj"
          onClick={() => setZoom(Math.max(0.5, zoom - 0.25))}
        >
          −
        </button>
        <span>{Math.round(zoom * 100)} %</span>
        <button
          aria-label="Povečaj"
          onClick={() => setZoom(Math.min(4, zoom + 0.25))}
        >
          +
        </button>
        {printable && (
          <button
            className="primary"
            disabled={!imageReady}
            onClick={() => window.print()}
          >
            Natisni
          </button>
        )}
      </div>
      <div className="invoice-image-preview">
        <img
          src={url}
          alt={document.originalFilename}
          style={{ width: `${zoom * 100}%` }}
          onLoad={async (event) => {
            if (!printable) return;
            try {
              await event.currentTarget.decode();
              setImageReady(true);
            } catch {
              setError(true);
            }
          }}
          onError={() => setError(true)}
        />
      </div>
    </div>
  );
}

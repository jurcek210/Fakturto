import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiFetch } from "../auth";
import FormField from "../components/FormField";
import type { Page } from "../invoices";

type Company = { id: string; name: string };
type DateErrors = { from?: string; to?: string };
type Notice = { message: string; error?: boolean };

const maxZipBytes = 108 * 1024 * 1024;
const emptyPeriod = "V izbranem obdobju ni računov.";
const invalidZip = "Prenos ni bil dokončan. Arhiv ni bil shranjen.";

function isCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-"))
    return false;
  const date = new Date(value);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

async function archiveError(response: Response) {
  const body: { code?: string } | null = await response
    .json()
    .catch(() => null);
  switch (response.status) {
    case 400:
      return "Preverite začetni in končni datum.";
    case 401:
      return "Prijava je potekla. Prijavite se znova.";
    case 403:
      return "Izvoz arhiva je na voljo računovodji.";
    case 404:
      return "Stranka ni na voljo za izvoz. Osvežite seznam strank.";
    case 422:
      return "Izvoz presega dovoljeno velikost ali število zapisov. Izberite krajše obdobje.";
    case 429:
      return "Izvoz že poteka. Poskusite znova, ko se konča.";
    case 500:
      return body?.code === "ARCHIVE_ORIGINAL_UNAVAILABLE"
        ? "Izvoz ni mogoč, ker izvirnik računa manjka, ni berljiv ali ni veljaven."
        : "Arhiva ni bilo mogoče pripraviti. Poskusite znova.";
    case 503:
      return body?.code === "ARCHIVE_TIMEOUT"
        ? "Čas za pripravo izvoza je potekel. Poskusite s krajšim obdobjem."
        : "Izvoz trenutno ni na voljo. Poskusite znova pozneje.";
    default:
      return "Arhiva ni bilo mogoče prenesti. Poskusite znova.";
  }
}

async function readArchive(response: Response) {
  const mime = response.headers
    .get("Content-Type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
  const encoding = response.headers
    .get("Content-Encoding")
    ?.trim()
    .toLowerCase();
  const header = response.headers.get("Content-Length");
  const size = header && /^\d+$/.test(header) ? Number(header) : NaN;
  if (
    mime !== "application/zip" ||
    (encoding && encoding !== "identity") ||
    !Number.isSafeInteger(size) ||
    size < 22 ||
    size > maxZipBytes
  ) {
    await response.body?.cancel();
    throw new Error(invalidZip);
  }
  const blob = await response.blob();
  if (blob.size !== size) throw new Error(invalidZip);
  return blob;
}

function saveArchive(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    // Give the browser time to start the download before releasing the URL.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function validateDates(from: string, to: string) {
  const errors: DateErrors = {};
  if (!isCalendarDate(from)) errors.from = "Vnesite veljaven začetni datum.";
  if (!isCalendarDate(to)) errors.to = "Vnesite veljaven končni datum.";
  if (!errors.from && !errors.to && to < from) {
    errors.to = "Končni datum mora biti enak začetnemu datumu ali poznejši.";
  }
  return errors;
}

function CompanyPageControls({
  companies,
  companyError,
  page,
  busy,
  loadCompanies,
}: {
  companies: Page<Company> | null;
  companyError: boolean;
  page: number;
  busy: boolean;
  loadCompanies: (page: number) => void;
}) {
  return companyError ? (
    <div>
      <span role="alert">
        Seznama strank ni bilo mogoče naložiti.{" "}
      </span>
      <button type="button" onClick={() => loadCompanies(page)}>
        Poskusi znova
      </button>
    </div>
  ) : !companies ? (
    <span role="status">Nalaganje strank …</span>
  ) : companies.totalPages === 0 ? (
    <span>Ni dodeljenih aktivnih strank.</span>
  ) : companies.totalPages > 1 ? (
    <div className="actions">
      <button
        type="button"
        disabled={busy || page === 1}
        onClick={() => loadCompanies(page - 1)}
      >
        Prejšnja
      </button>
      <span>
        Stran {page} / {companies.totalPages}
      </span>
      <button
        type="button"
        disabled={busy || page >= companies.totalPages}
        onClick={() => loadCompanies(page + 1)}
      >
        Naslednja
      </button>
    </div>
  ) : null;
}

export default function InvoiceArchivePage() {
  const [page, setPage] = useState(1);
  const [companies, setCompanies] = useState<Page<Company> | null>(null);
  const [companyError, setCompanyError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [company, setCompany] = useState<Company | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [companyRequired, setCompanyRequired] = useState(false);
  const [dateErrors, setDateErrors] = useState<DateErrors>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      page: String(page),
      includeInactive: "false",
    });
    apiFetch(`/api/clients?${params}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const result: Page<Company> = await response.json();
        if (!controller.signal.aborted) setCompanies(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCompanyError(true);
      });
    return () => controller.abort();
  }, [page, retry]);

  useEffect(
    () => () => {
      const active = request.current;
      request.current = null;
      active?.abort();
    },
    [],
  );

  function loadCompanies(nextPage: number) {
    setCompanies(null);
    setCompanyError(false);
    if (nextPage === page) setRetry((attempt) => attempt + 1);
    else setPage(nextPage);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (request.current) return;
    setNotice(null);
    const errors = validateDates(from, to);
    setDateErrors(errors);
    setCompanyRequired(!company);
    if (!company || errors.from || errors.to) return;

    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const params = new URLSearchParams({ from, to });
      const response = await apiFetch(
        `/api/clients/${encodeURIComponent(company.id)}/invoice-archive?${params}`,
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      if (response.status === 204) {
        setNotice({ message: emptyPeriod });
      } else if (response.status !== 200) {
        const message = await archiveError(response);
        if (!controller.signal.aborted) setNotice({ message, error: true });
      } else {
        const blob = await readArchive(response);
        controller.signal.throwIfAborted();
        saveArchive(blob, `racuni_${from}_${to}.zip`);
        setNotice({ message: "Arhiv je pripravljen. Prenos se je začel." });
      }
    } catch {
      if (!controller.signal.aborted)
        setNotice({ message: invalidZip, error: true });
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  function cancel() {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setNotice({ message: "Izvoz je preklican." });
  }

  const options = companies?.items ?? [];

  return (
    <>
      <h1>Izvoz arhiva</h1>
      <div className="archive-grid">
        <form className="panel" onSubmit={submit} noValidate>
          <p>Izberite stranko in obdobje po datumu izdaje računov.</p>
          <div className="field">
            <label htmlFor="archive-company">Stranka</label>
            <select
              id="archive-company"
              value={company?.id ?? ""}
              disabled={busy || !companies}
              aria-invalid={companyRequired || undefined}
              aria-describedby={
                companyRequired ? "archive-company-error" : undefined
              }
              onChange={(event) => {
                setCompany(
                  options.find(({ id }) => id === event.target.value) ?? null,
                );
                setCompanyRequired(false);
              }}
            >
              <option value="">Izberite stranko</option>
              {companyOptions(options, company).map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            {companyRequired && (
              <span id="archive-company-error" className="error">
                Izberite stranko.
              </span>
            )}
            <CompanyPageControls
              companies={companies}
              companyError={companyError}
              page={page}
              busy={busy}
              loadCompanies={loadCompanies}
            />
          </div>
          <FormField
            id="archive-from"
            label="Začetni datum"
            type="date"
            required
            value={from}
            error={dateErrors.from}
            disabled={busy}
            onChange={(event) => setFrom(event.target.value)}
          />
          <FormField
            id="archive-to"
            label="Končni datum"
            type="date"
            required
            value={to}
            error={dateErrors.to}
            disabled={busy}
            onChange={(event) => setTo(event.target.value)}
          />
          <div className="actions">
            <button
              type="submit"
              disabled={busy || !companies || companies.totalPages === 0}
            >
              Prenesi ZIP
            </button>
            {busy && (
              <button type="button" onClick={cancel}>
                Prekliči
              </button>
            )}
          </div>
          {busy && <p role="status">Priprava in prenos arhiva …</p>}
          {notice && (
            <p role={notice.error ? "alert" : "status"}>{notice.message}</p>
          )}
        </form>
        <aside className="panel">
          <p>
            En izvoz lahko vsebuje do 1000 računov in 4000 izvirnikov s skupno
            velikostjo do 100 MiB. Omejitev CSV-ja je 4 MiB, omejitev ZIP-a pa
            108 MiB.
          </p>
          <details>
            <summary>Uvoz podatkov v Excel 365</summary>
            <p>
              Razširite ZIP in v Excelu prek Podatki → Iz besedila/CSV odprite
              datoteko <code>racuni.csv</code>. Izberite UTF-8 in podpičje. V
              Power Queryju izklopite samodejno zaznavanje vrst ali odstranite
              korak samodejne pretvorbe. Pred nalaganjem nastavite stolpce
              »številka računa«, »IBAN« in »sklic« na Besedilo, da ohranite
              vodilne ničle.
            </p>
            <p>
              Nekatere vrednosti imajo začetni tabulator kot zaščito pred
              formulami. Pri ponovnem shranjevanju CSV-ja lahko Excel to zaščito
              spremeni.
            </p>
          </details>
        </aside>
      </div>
    </>
  );
}

function companyOptions(options: Company[], selected: Company | null) {
  if (!selected || options.some(({ id }) => id === selected.id)) return options;
  return [selected, ...options];
}

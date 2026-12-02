import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiFetch } from "../auth";
import FormField from "../components/FormField";
import { invitationIdentity, validateInvitationIdentity } from "../validation";
import type { Client } from "./ClientsPage";

type Company = Pick<Client, "id" | "name" | "taxNumber">;
type PendingInvitation = {
  userId: string;
  fullName: string;
  email: string;
  expiresAt: string;
};
type Page<T> = { items: T[]; page: number; totalPages: number };
type PageResult<T> = { url: string; data?: Page<T>; failed?: boolean };

const invitationsPath = "/api/users/invitations";
const emptyForm = { firstName: "", lastName: "", email: "" };
const dateFormat = new Intl.DateTimeFormat("sl-SI", {
  dateStyle: "medium",
  timeStyle: "short",
});

function usePagedList<T>(url: string, reload = 0) {
  const [result, setResult] = useState<PageResult<T>>();
  useEffect(() => {
    const controller = new AbortController();
    apiFetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data: Page<T> = await response.json();
        if (!controller.signal.aborted) setResult({ url, data });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ url, failed: true });
      });
    return () => controller.abort();
  }, [url, reload]);
  return result?.url === url ? result : undefined;
}

function Pagination({
  page,
  totalPages,
  onPage,
}: {
  page: number;
  totalPages: number;
  onPage: (page: number) => void;
}) {
  if (totalPages <= 1 && page <= 1) return null;
  return (
    <div
      style={{ display: "flex", gap: 8, marginTop: 12, alignItems: "center" }}
    >
      <button
        type="button"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        ← Nazaj
      </button>
      <span>
        Stran {page} / {Math.max(page, totalPages)}
      </span>
      <button
        type="button"
        disabled={page >= totalPages}
        onClick={() => onPage(page + 1)}
      >
        Naprej →
      </button>
    </div>
  );
}

export default function UserInvitationsPage() {
  const [form, setForm] = useState(emptyForm);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [search, setSearch] = useState("");
  const [companyPage, setCompanyPage] = useState(1);
  const [invitationPage, setInvitationPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [errors, setErrors] = useState<
    Partial<Record<keyof typeof emptyForm | "clientIds", string>>
  >({});
  const [issueError, setIssueError] = useState("");
  const [reissueError, setReissueError] = useState("");
  const [busy, setBusy] = useState(false);
  const [registrationLink, setRegistrationLink] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const linkInput = useRef<HTMLInputElement>(null);

  const companyParams = new URLSearchParams({
    search,
    page: String(companyPage),
    includeInactive: "false",
  });
  const companyResult = usePagedList<Company>(`/api/clients?${companyParams}`);
  const invitations = usePagedList<PendingInvitation>(
    `${invitationsPath}?page=${invitationPage}`,
    reload,
  );

  function toggleCompany(company: Company) {
    setCompanies((current) =>
      current.some(({ id }) => id === company.id)
        ? current.filter(({ id }) => id !== company.id)
        : [...current, company],
    );
  }

  async function submitInvitation(userId?: string) {
    if (busy) return;
    const setMessage = userId ? setReissueError : setIssueError;
    setMessage("");
    if (!userId) {
      const validation: typeof errors = validateInvitationIdentity(form);
      if (companies.length === 0)
        validation.clientIds = "Izberite vsaj eno aktivno podjetje";
      if (companies.length > 500)
        validation.clientIds = "Izberete lahko največ 500 podjetij";
      setErrors(validation);
      if (Object.keys(validation).length) {
        setMessage("Preverite označena polja.");
        return;
      }
    }

    setBusy(true);
    setRegistrationLink("");
    setCopyStatus("");
    try {
      const response = userId
        ? await apiFetch(`/api/users/${userId}/invitations/reissue`, {
            method: "POST",
          })
        : await apiFetch(invitationsPath, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...invitationIdentity(form),
              clientIds: companies.map(({ id }) => id),
            }),
          });
      const body = await response.json();
      if (!response.ok) {
        if (userId && (response.status === 404 || response.status === 409)) {
          setReload((current) => current + 1);
        }
        if (!userId && response.status === 409) {
          setErrors({ email: "Uporabnik s tem e-poštnim naslovom že obstaja" });
          setMessage("Preverite označeno polje.");
        } else if (!userId && response.status === 400 && body.details) {
          setErrors({
            ...(body.details.fullName && {
              firstName: "Preverite ime in priimek",
            }),
            ...(body.details.email && {
              email: "Vnesite veljaven e-poštni naslov",
            }),
            ...(body.details.clientIds && {
              clientIds: "Preverite izbrana aktivna podjetja",
            }),
          });
          setMessage("Preverite označena polja.");
        } else {
          setMessage(
            response.status < 500 && typeof body.error === "string"
              ? body.error
              : "Povabila ni bilo mogoče izdati. Poskusite znova.",
          );
        }
        return;
      }
      if (!/^\/register#token=[A-Za-z0-9_-]{43}$/.test(body.registrationPath)) {
        throw new Error();
      }
      setRegistrationLink(
        new URL(body.registrationPath, window.location.origin).href,
      );
      if (!userId) {
        setForm(emptyForm);
        setCompanies([]);
        setInvitationPage(1);
      }
      setReload((current) => current + 1);
    } catch {
      setMessage("Povabila ni bilo mogoče izdati. Poskusite znova.");
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(registrationLink);
      setCopyStatus("Povezava je kopirana.");
    } catch {
      linkInput.current?.focus();
      linkInput.current?.select();
      setCopyStatus("Povezava je označena. Kopirajte jo ročno.");
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void submitInvitation();
  }

  return (
    <>
      <h1>Povabila</h1>
      <form
        onSubmit={handleSubmit}
        noValidate
        style={{ maxWidth: 460, marginBottom: 16 }}
      >
        <fieldset disabled={busy} style={{ display: "grid", gap: 8 }}>
          <legend>Novo povabilo</legend>
          <FormField
            id="invite-first-name"
            label="Ime"
            autoComplete="given-name"
            required
            value={form.firstName}
            error={errors.firstName}
            onChange={(event) =>
              setForm({ ...form, firstName: event.target.value })
            }
          />
          <FormField
            id="invite-last-name"
            label="Priimek"
            autoComplete="family-name"
            required
            value={form.lastName}
            error={errors.lastName}
            onChange={(event) =>
              setForm({ ...form, lastName: event.target.value })
            }
          />
          <FormField
            id="invite-email"
            label="E-pošta"
            type="email"
            autoComplete="email"
            required
            value={form.email}
            error={errors.email}
            onChange={(event) =>
              setForm({ ...form, email: event.target.value })
            }
          />
          <fieldset
            aria-describedby={
              errors.clientIds ? "invite-companies-error" : undefined
            }
          >
            <legend>Aktivna podjetja</legend>
            <FormField
              id="invite-company-search"
              label="Išči po nazivu ali davčni številki"
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setCompanyPage(1);
              }}
            />
            {!companyResult && <p role="status">Nalaganje podjetij …</p>}
            {companyResult?.failed && (
              <p role="alert">Podjetij ni bilo mogoče naložiti.</p>
            )}
            {companyResult?.data?.items.length === 0 && <p>Ni zadetkov.</p>}
            {companyResult?.data?.items.map((company) => (
              <label key={company.id} style={{ display: "block" }}>
                <input
                  type="checkbox"
                  checked={companies.some(({ id }) => id === company.id)}
                  onChange={() => toggleCompany(company)}
                />{" "}
                {company.name} ({company.taxNumber})
              </label>
            ))}
            <Pagination
              page={companyPage}
              totalPages={companyResult?.data?.totalPages ?? 0}
              onPage={setCompanyPage}
            />
            {companies.length > 0 && (
              <ul aria-label="Izbrana podjetja">
                {companies.map((company) => (
                  <li key={company.id}>
                    {company.name} ({company.taxNumber}){" "}
                    <button
                      type="button"
                      onClick={() => toggleCompany(company)}
                      aria-label={`Odstrani ${company.name} (${company.taxNumber})`}
                    >
                      Odstrani
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {errors.clientIds && (
              <p id="invite-companies-error" style={{ color: "crimson" }}>
                {errors.clientIds}
              </p>
            )}
          </fieldset>
          {issueError && (
            <p role="alert" style={{ color: "crimson" }}>
              {issueError}
            </p>
          )}
          <button type="submit">Izdaj povabilo</button>
        </fieldset>
      </form>
      {registrationLink && (
        <section
          aria-label="Registracijska povezava"
          style={{ marginBottom: 16 }}
        >
          <label htmlFor="registration-link">
            Registracijska povezava za ročno posredovanje
          </label>
          <div
            style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 4 }}
          >
            <input
              id="registration-link"
              ref={linkInput}
              value={registrationLink}
              readOnly
              onFocus={(event) => event.target.select()}
              style={{ width: "min(100%, 40rem)" }}
            />
            <button type="button" onClick={() => void copyLink()}>
              Kopiraj povezavo
            </button>
          </div>
          {copyStatus && <p role="status">{copyStatus}</p>}
        </section>
      )}
      <h2>Čakajoča povabila</h2>
      {reissueError && (
        <p role="alert" style={{ color: "crimson" }}>
          {reissueError}
        </p>
      )}
      {!invitations && <p role="status">Nalaganje povabil …</p>}
      {invitations?.failed && (
        <p role="alert">Povabil ni bilo mogoče naložiti.</p>
      )}
      {invitations?.data?.items.length === 0 && (
        <p>Na tej strani ni čakajočih povabil.</p>
      )}
      {invitations?.data && invitations.data.items.length > 0 && (
        <table
          border={1}
          cellPadding={6}
          style={{ borderCollapse: "collapse", width: "100%" }}
        >
          <thead>
            <tr>
              <th>Ime in priimek</th>
              <th>E-pošta</th>
              <th>Iztek</th>
              <th>Dejanje</th>
            </tr>
          </thead>
          <tbody>
            {invitations.data.items.map((item) => (
              <tr key={item.userId}>
                <td>{item.fullName}</td>
                <td>{item.email}</td>
                <td>
                  <time dateTime={item.expiresAt}>
                    {dateFormat.format(new Date(item.expiresAt))}
                  </time>
                </td>
                <td>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Ponovno izdaj povabilo za ${item.email}`}
                    onClick={() => void submitInvitation(item.userId)}
                  >
                    Ponovno izdaj
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pagination
        page={invitationPage}
        totalPages={invitations?.data?.totalPages ?? 0}
        onPage={setInvitationPage}
      />
    </>
  );
}

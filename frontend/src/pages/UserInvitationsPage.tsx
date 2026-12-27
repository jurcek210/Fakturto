import ListState from "../components/ListState";
import DataTable from "../components/DataTable";
import Pagination from "../components/Pagination";
import { useRef, useState, type FormEvent } from "react";
import { useList } from "../useList";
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

const invitationsPath = "/api/users/invitations";
const emptyForm = { firstName: "", lastName: "", email: "" };
const dateFormat = new Intl.DateTimeFormat("sl-SI", {
  dateStyle: "medium",
  timeStyle: "short",
});

function CompanyPicker({
  companies,
  toggleCompany,
  error,
}: {
  companies: Company[];
  toggleCompany: (company: Company) => void;
  error?: string;
}) {
  const [search, setSearch] = useState("");
  const [companyPage, setCompanyPage] = useState(1);
  const companyParams = new URLSearchParams({
    search,
    page: String(companyPage),
    includeInactive: "false",
  });
  const companyResult = useList<Company>(`/api/clients?${companyParams}`);

  return (
    <fieldset
      aria-describedby={error ? "invite-companies-error" : undefined}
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
      <ListState
        result={companyResult}
        loading="Nalaganje podjetij …"
        error="Podjetij ni bilo mogoče naložiti."
        empty="Ni zadetkov."
      />
      {companyResult?.data?.items.map((company) => (
        <label key={company.id} className="check">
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
      {error && (
        <p id="invite-companies-error" className="error">
          {error}
        </p>
      )}
    </fieldset>
  );
}

function PendingInvitations({
  items,
  busy,
  onReissue,
}: {
  items: PendingInvitation[];
  busy: boolean;
  onReissue: (userId: string) => void;
}) {
  if (!items.length) return null;
  return (
    <DataTable
      items={items}
      rowKey={(item) => item.userId}
      columns={[
        { label: "Ime in priimek", render: (item) => item.fullName },
        { label: "E-pošta", render: (item) => item.email },
        {
          label: "Iztek",
          render: (item) => (
            <time dateTime={item.expiresAt}>
              {dateFormat.format(new Date(item.expiresAt))}
            </time>
          ),
        },
        {
          label: "Dejanje",
          render: (item) => (
            <button
              type="button"
              disabled={busy}
              aria-label={`Ponovno izdaj povabilo za ${item.email}`}
              onClick={() => onReissue(item.userId)}
            >
              Ponovno izdaj
            </button>
          ),
        },
      ]}
    />
  );
}

export default function UserInvitationsPage() {
  const [form, setForm] = useState(emptyForm);
  const [companies, setCompanies] = useState<Company[]>([]);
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

  const invitations = useList<PendingInvitation>(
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

  function validateForm() {
    const validation: typeof errors = validateInvitationIdentity(form);
    if (companies.length === 0)
      validation.clientIds = "Izberite vsaj eno aktivno podjetje";
    if (companies.length > 500)
      validation.clientIds = "Izberete lahko največ 500 podjetij";
    setErrors(validation);
    if (!Object.keys(validation).length) return true;
    setIssueError("Preverite označena polja.");
    return false;
  }

  function handleInvitationError(
    status: number,
    body: {
      error?: unknown;
      details?: { fullName?: unknown; email?: unknown; clientIds?: unknown };
    },
    userId?: string,
  ) {
    const setMessage = userId ? setReissueError : setIssueError;
    if (userId && (status === 404 || status === 409)) {
      setReload((current) => current + 1);
    }
    if (!userId && status === 409) {
      setErrors({ email: "Uporabnik s tem e-poštnim naslovom že obstaja" });
      setMessage("Preverite označeno polje.");
    } else if (!userId && status === 400 && body.details) {
      setErrors({
        ...(Boolean(body.details.fullName) && {
          firstName: "Preverite ime in priimek",
        }),
        ...(Boolean(body.details.email) && {
          email: "Vnesite veljaven e-poštni naslov",
        }),
        ...(Boolean(body.details.clientIds) && {
          clientIds: "Preverite izbrana aktivna podjetja",
        }),
      });
      setMessage("Preverite označena polja.");
    } else {
      setMessage(
        status < 500 && typeof body.error === "string"
          ? body.error
          : "Povabila ni bilo mogoče izdati. Poskusite znova.",
      );
    }
  }

  async function submitInvitation(userId?: string) {
    if (busy) return;
    const setMessage = userId ? setReissueError : setIssueError;
    setMessage("");
    if (!userId && !validateForm()) return;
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
        handleInvitationError(response.status, body, userId);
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
        className="panel invitation-form"
      >
        <fieldset disabled={busy} className="field">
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
          <CompanyPicker
            companies={companies}
            toggleCompany={toggleCompany}
            error={errors.clientIds}
          />
          {issueError && (
            <p role="alert" className="error">
              {issueError}
            </p>
          )}
          <button type="submit">Izdaj povabilo</button>
        </fieldset>
      </form>
      {registrationLink && (
        <section aria-label="Registracijska povezava" className="panel">
          <label htmlFor="registration-link">
            Registracijska povezava za ročno posredovanje
          </label>
          <div className="actions">
            <input
              id="registration-link"
              ref={linkInput}
              value={registrationLink}
              readOnly
              onFocus={(event) => event.target.select()}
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
        <p role="alert" className="error">
          {reissueError}
        </p>
      )}
      <ListState
        result={invitations}
        loading="Nalaganje povabil …"
        error="Povabil ni bilo mogoče naložiti."
        empty="Na tej strani ni čakajočih povabil."
      />
      <PendingInvitations
        items={invitations?.data?.items ?? []}
        busy={busy}
        onReissue={(userId) => void submitInvitation(userId)}
      />
      <Pagination
        page={invitationPage}
        totalPages={invitations?.data?.totalPages ?? 0}
        onPage={setInvitationPage}
      />
    </>
  );
}

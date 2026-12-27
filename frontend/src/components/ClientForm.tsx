import { useState, type FormEvent } from "react";
import { apiFetch } from "../auth";
import type { Client } from "../pages/ClientsPage";

type Props = {
  client?: Client; // if set → edit mode, otherwise → new client
  onSaved: () => void;
  onCancel: () => void;
};

export default function ClientForm({ client, onSaved, onCancel }: Props) {
  const [form, setForm] = useState({
    name: client?.name ?? "",
    taxNumber: client?.taxNumber ?? "",
    registrationNumber: client?.registrationNumber ?? "",
    address: client?.address ?? "",
    iban: client?.iban ?? "",
    paymentMode: client?.paymentMode ?? "ACCOUNTANT_PAYS",
  });
  const [error, setError] = useState<string | null>(null);

  const set =
    (field: keyof typeof form) => (e: { target: { value: string } }) =>
      setForm({ ...form, [field]: e.target.value });

  async function handleSubmit(e: FormEvent) {
    e.preventDefault(); // stop the browser from reloading the page
    setError(null);

    const res = await apiFetch(
      client ? `/api/clients/${client.id}` : "/api/clients",
      {
        method: client ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          registrationNumber: form.registrationNumber || null,
        }),
      },
    ).catch(() => null);

    if (!res)
      return setError("Stranke ni bilo mogoče shraniti. Poskusite znova.");
    if (res.ok) return onSaved();

    // Show the error the backend sent (400 validation, 409 duplicate)
    const body = await res
      .json()
      .catch(() => ({ error: "Stranke ni bilo mogoče shraniti." }));
    const details = body.details
      ? Object.entries(body.details)
          .map(([field, msgs]) => `${field}: ${(msgs as string[]).join(", ")}`)
          .join("; ")
      : "";
    setError(`${body.error}${details ? ` – ${details}` : ""}`);
  }

  return (
    <form onSubmit={handleSubmit} className="panel client-form">
      <h2>{client ? "Uredi stranko" : "Nova stranka"}</h2>
      <label>
        Naziv
        <input
          placeholder="Naziv"
          value={form.name}
          onChange={set("name")}
          required
        />
      </label>
      <label>
        Davčna številka (8 števk)
        <input
          placeholder="Davčna številka (8 števk)"
          value={form.taxNumber}
          onChange={set("taxNumber")}
          required
        />
      </label>
      <label>
        Matična številka (neobvezno)
        <input
          placeholder="Matična številka (neobvezno)"
          value={form.registrationNumber}
          onChange={set("registrationNumber")}
        />
      </label>
      <label>
        Naslov
        <input
          placeholder="Naslov"
          value={form.address}
          onChange={set("address")}
          required
        />
      </label>
      <label>
        IBAN (SI56 …)
        <input
          placeholder="IBAN (SI56 …)"
          value={form.iban}
          onChange={set("iban")}
          required
        />
      </label>
      <label>
        Način plačila
        <select value={form.paymentMode} onChange={set("paymentMode")}>
          <option value="ACCOUNTANT_PAYS">Plača računovodja</option>
          <option value="CLIENT_PAYS">Plača stranka</option>
        </select>
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button type="submit">Shrani</button>
        <button type="button" onClick={onCancel}>
          Prekliči
        </button>
      </div>
    </form>
  );
}

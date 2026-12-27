import { useState, type ChangeEvent } from "react";
import { useNavigate } from "react-router";
import { useList } from "../useList";
import { apiFetch } from "../auth";
import { FILE_ERROR, isAllowedFile } from "../invoices";

type ClientOption = { id: string; name: string };

export default function UploadPage() {
  const navigate = useNavigate();
  const companies = useList<ClientOption>("/api/clients?pageSize=100");
  const clients = companies?.data?.items ?? [];
  const [selected, setClientId] = useState("");
  const clientId = clients.length === 1 ? clients[0].id : selected;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow choosing the same file again
    if (!file) return;
    setError(null);

    if (!clientId) return setError("Najprej izberite podjetje");
    if (!isAllowedFile(file)) return setError(FILE_ERROR);

    const form = new FormData();
    form.append("clientId", clientId);
    form.append("file", file);
    setBusy(true);
    const res = await apiFetch("/api/invoices", {
      method: "POST",
      body: form,
    }).catch(() => null);
    setBusy(false);

    if (!res) return setError("Nalaganje ni uspelo. Poskusite znova.");
    if (res.ok) return navigate("/invoices");
    const body = await res.json().catch(() => ({}));
    setError(body.error ?? `Nalaganje ni uspelo (HTTP ${res.status})`);
  }

  return (
    <div className="panel upload-panel">
      <h1>Naloži račun</h1>
      {!companies && (
        <p role="status" className="loading">
          Nalaganje podjetij …
        </p>
      )}
      {companies?.failed && (
        <p role="alert">Seznama podjetij ni bilo mogoče naložiti.</p>
      )}
      {companies?.data && !clients.length && (
        <p className="empty">Ni razpoložljivih podjetij.</p>
      )}

      {clients.length > 1 && (
        <select
          aria-label="Podjetje"
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
        >
          <option value="">– Izberite podjetje –</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      )}
      {clients.length === 1 && <p>Podjetje: {clients[0].name}</p>}

      {!!clients.length && (
        <>
          <p>PDF, JPG ali PNG do 10 MB</p>
          <div className="upload-actions">
            <label className="button">
              Fotografiraj račun
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFile}
                disabled={busy}
                className="file-picker"
              />
            </label>
            <label className="button primary">
              Izberi PDF ali sliko
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                onChange={handleFile}
                disabled={busy}
                className="file-picker"
              />
            </label>
          </div>
        </>
      )}
      {busy && (
        <p role="status" className="loading">
          Nalaganje …
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

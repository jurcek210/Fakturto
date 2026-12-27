import DataTable from "../components/DataTable";
import { useList } from "../useList";
import ListState from "../components/ListState";
import Pagination from "../components/Pagination";
import { useState } from "react";
import { apiFetch } from "../auth";
import ClientForm from "../components/ClientForm";

export type Client = {
  id: string;
  name: string;
  taxNumber: string;
  registrationNumber: string | null;
  address: string;
  iban: string;
  paymentMode: "ACCOUNTANT_PAYS" | "CLIENT_PAYS";
  isActive: boolean;
};

export default function ClientsPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<Client | "new" | null>(null);
  const [reload, setReload] = useState(0);

  const params = new URLSearchParams({
    page: String(page),
    pageSize: "20",
    search,
    includeInactive: String(showInactive),
  });
  const result = useList<Client>(`/api/clients?${params}`, reload);
  const data = result?.data;

  // Soft delete: the backend sets is_active = false, the row stays in the database
  async function handleDeactivate(c: Client) {
    if (!confirm(`Ali res želite deaktivirati stranko "${c.name}"?`)) return;
    const res = await apiFetch(`/api/clients/${c.id}`, {
      method: "DELETE",
    }).catch(() => null);
    if (!res) return alert("Deaktivacija ni uspela. Poskusite znova.");
    if (!res.ok) return alert(`Deaktivacija ni uspela (HTTP ${res.status})`);
    setReload(reload + 1);
  }

  return (
    <>
      <div className="page-heading">
        <h1>Stranke {data && <span className="count">{data.total}</span>}</h1>

        {!editing && (
          <button className="primary" onClick={() => setEditing("new")}>
            + Nova stranka
          </button>
        )}
      </div>
      {editing && (
        <ClientForm
          key={editing === "new" ? "new" : editing.id}
          client={editing === "new" ? undefined : editing}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setReload(reload + 1);
          }}
        />
      )}

      <div className="filters">
        <input
          type="search"
          aria-label="Išči po nazivu ali davčni številki"
          placeholder="Išči po nazivu ali davčni številki"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <label className="check">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => {
              setShowInactive(e.target.checked);
              setPage(1);
            }}
          />{" "}
          Pokaži neaktivne
        </label>
      </div>

      <ListState result={result} empty="Ni strank." />
      {!!data?.items.length && (
        <DataTable
          items={data.items}
          rowKey={(c) => c.id}
          columns={[
            { label: "Naziv", render: (c) => c.name },
            { label: "Davčna št.", render: (c) => c.taxNumber },
            { label: "Naslov", render: (c) => c.address },
            { label: "IBAN", className: "iban", render: (c) => c.iban },
            {
              label: "Status",
              render: (c) => (
                <span className={c.isActive ? "badge active" : "badge"}>
                  {c.isActive ? "Aktivna" : "Neaktivna"}
                </span>
              ),
            },
            {
              label: "Akcije",
              render: (c) => (
                <div className="row-actions">
                  <button onClick={() => setEditing(c)}>Uredi</button>
                  {c.isActive && (
                    <button
                      className="danger"
                      onClick={() => handleDeactivate(c)}
                    >
                      Deaktiviraj
                    </button>
                  )}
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

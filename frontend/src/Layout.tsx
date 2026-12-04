import { NavLink, Outlet, useNavigate } from "react-router";
import { useAuth } from "./auth";

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <>
      <header
        style={{
          display: "flex",
          gap: 16,
          padding: 16,
          borderBottom: "1px solid #ccc",
          alignItems: "center",
        }}
      >
        <strong>Fakturko</strong>
        {user?.firmRole === null && (
          <NavLink to="/invoices">Moji računi</NavLink>
        )}
        {user?.firmRole && <NavLink to="/review">V pregledu</NavLink>}
        {user?.firmRole && <NavLink to="/payments">Za plačilo</NavLink>}
        {user?.firmRole === "ACCOUNTANT" && (
          <NavLink to="/invoice-archive">Izvoz arhiva</NavLink>
        )}
        <NavLink to="/upload">Naloži račun</NavLink>
        {user?.firmRole === "ADMIN" && <NavLink to="/clients">Stranke</NavLink>}
        {user?.firmRole === "ADMIN" && (
          <NavLink to="/users/invitations">Povabila</NavLink>
        )}
        <span style={{ marginLeft: "auto" }}>{user?.fullName}</span>
        <button onClick={handleLogout}>Odjava</button>
      </header>
      <main className="app-main">
        <Outlet />
      </main>
    </>
  );
}

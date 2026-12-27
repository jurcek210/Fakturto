import { useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useAuth } from "./auth";

function Navigation() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const role = user?.firmRole;

  async function handleLogout() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <header
      className="sidebar"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          toggle.current?.focus();
        }
      }}
    >
      <div className="brand">Fakturko</div>
      <button
        ref={toggle}
        className="menu-toggle"
        aria-expanded={open}
        aria-controls="navigation"
        onClick={() => setOpen(!open)}
      >
        {open ? "Zapri" : "Meni"}
      </button>
      <div id="navigation" className={open ? "expanded" : undefined}>
        <nav aria-label="Glavna navigacija" onClick={() => setOpen(false)}>
          {role === null && (
            <NavLink to="/invoices" className="documents">
              Moji računi
            </NavLink>
          )}
          {role && (
            <NavLink to="/review" className="documents">
              V pregledu
            </NavLink>
          )}
          {role && (
            <NavLink to="/payments" className="wallet">
              Za plačilo
            </NavLink>
          )}
          {role === "ACCOUNTANT" && (
            <NavLink to="/invoice-archive" className="archive">
              Izvoz arhiva
            </NavLink>
          )}
          <NavLink to="/upload" className="upload">
            Naloži račun
          </NavLink>
          {role === "ADMIN" && (
            <NavLink to="/clients" className="companies">
              Stranke
            </NavLink>
          )}
          {role === "ADMIN" && (
            <NavLink to="/users/invitations" className="mail">
              Povabila
            </NavLink>
          )}
        </nav>
        <div className="profile">
          <span className="avatar" aria-hidden="true">
            {user?.fullName.trim().slice(0, 1)}
          </span>
          <div>
            <strong>{user?.fullName}</strong>
            <small>
              {role === "ADMIN"
                ? "Administrator"
                : role === "ACCOUNTANT"
                  ? "Računovodja"
                  : "Stranka"}
            </small>
          </div>
          <button onClick={handleLogout}>Odjava</button>
        </div>
      </div>
    </header>
  );
}

export default function Layout() {
  const location = useLocation();
  return (
    <>
      <Navigation key={location.pathname} />
      <main className="app-main">
        <Outlet />
      </main>
    </>
  );
}

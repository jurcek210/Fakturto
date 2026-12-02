import { useLayoutEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import FormField from "../components/FormField";
import {
  invitationIdentity,
  validateRegistration,
  type RegistrationForm,
} from "../validation";

const emptyForm: RegistrationForm = {
  firstName: "",
  lastName: "",
  email: "",
  password: "",
  passwordConfirmation: "",
};
const invalidInvitation =
  "Povabilo ni veljavno. Obrnite se na administratorja.";
const temporaryError =
  "Registracija trenutno ni na voljo. Poskusite znova pozneje.";

const fields = [
  { name: "firstName", label: "Ime", autoComplete: "given-name" },
  { name: "lastName", label: "Priimek", autoComplete: "family-name" },
  { name: "email", label: "E-pošta", autoComplete: "email", type: "email" },
  {
    name: "password",
    label: "Geslo",
    autoComplete: "new-password",
    type: "password",
  },
  {
    name: "passwordConfirmation",
    label: "Ponovitev gesla",
    autoComplete: "new-password",
    type: "password",
  },
] as const;

export default function RegisterPage() {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const [token] = useState(
    () => new URLSearchParams(hash.slice(1)).get("token") ?? "",
  );
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState<ReturnType<typeof validateRegistration>>(
    {},
  );
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const validToken = /^[A-Za-z0-9_-]{43}$/.test(token) && token.length === 43;

  useLayoutEffect(() => {
    if (hash) void navigate({ pathname, search, hash: "" }, { replace: true });
  }, [hash, pathname, search, navigate]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy || !validToken) return;
    const validation = validateRegistration(form);
    setErrors(validation);
    setMessage("");
    if (Object.keys(validation).length) {
      setMessage("Preverite označena polja.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...invitationIdentity(form),
          token,
          password: form.password,
          passwordConfirmation: form.passwordConfirmation,
        }),
      });
      if (response.status === 204) {
        void navigate("/login", { replace: true });
        return;
      }
      if (response.status === 400) {
        const body = await response.json();
        if (body.details) {
          const details = body.details;
          setErrors({
            ...(details.fullName && { firstName: "Preverite ime in priimek" }),
            ...(details.email && { email: "Vnesite veljaven e-poštni naslov" }),
            ...(details.password && {
              password: "Geslo mora imeti od 10 do 128 znakov",
            }),
            ...(details.passwordConfirmation && {
              passwordConfirmation: "Gesli se ne ujemata",
            }),
          });
          setMessage(
            details.token ? invalidInvitation : "Preverite označena polja.",
          );
        } else {
          setMessage(invalidInvitation);
        }
      } else if (response.status === 429) {
        setMessage("Preveč zahtev. Poskusite znova čez nekaj časa.");
      } else if (response.status === 413) {
        setMessage("Zahteva je prevelika. Skrajšajte vnesene podatke.");
      } else {
        setMessage(temporaryError);
      }
    } catch {
      setMessage(temporaryError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 360, margin: "64px auto", padding: "0 16px" }}>
      <h1>Aktivacija računa</h1>
      {validToken ? (
        <form
          onSubmit={handleSubmit}
          noValidate
          style={{ display: "grid", gap: 8 }}
        >
          {fields.map(({ name, ...field }) => (
            <FormField
              key={name}
              id={name}
              {...field}
              required
              value={form[name]}
              error={errors[name]}
              onChange={(event) =>
                setForm({ ...form, [name]: event.target.value })
              }
            />
          ))}
          {message && (
            <p role="alert" style={{ color: "crimson", margin: 0 }}>
              {message}
            </p>
          )}
          <button type="submit" disabled={busy}>
            {busy ? "Aktiviranje …" : "Aktiviraj račun"}
          </button>
        </form>
      ) : (
        <p role="alert">{invalidInvitation}</p>
      )}
      <p>
        <Link to="/login">Na prijavo</Link>
      </p>
    </main>
  );
}

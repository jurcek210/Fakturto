// The same rules as the backend (backend/src/invoiceData.ts), so errors show before sending

export const REQUIRED = "Obvezen podatek";

export type InvitationIdentity = {
  firstName: string;
  lastName: string;
  email: string;
};
export type RegistrationForm = InvitationIdentity & {
  password: string;
  passwordConfirmation: string;
};

// Match the address format accepted by the invitation API's z.email().
const invitationEmailPattern =
  /^(?:[a-z0-9_'+-]+\.)*[a-z0-9_'+-]*[a-z0-9_+-]@(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/;

export function invitationIdentity(form: InvitationIdentity) {
  return {
    fullName: [form.firstName.trim(), form.lastName.trim()]
      .filter(Boolean)
      .join(" "),
    email: form.email.trim().toLowerCase(),
  };
}

export function validateInvitationIdentity(form: InvitationIdentity) {
  const errors: Partial<Record<keyof InvitationIdentity, string>> = {};
  const { fullName, email } = invitationIdentity(form);
  if (!form.firstName.trim()) errors.firstName = REQUIRED;
  if (!form.lastName.trim()) errors.lastName = REQUIRED;
  if (fullName.length > 200)
    errors.lastName = "Ime in priimek imata lahko skupaj največ 200 znakov";
  if (!email) errors.email = REQUIRED;
  else if (email.length > 254 || !invitationEmailPattern.test(email)) {
    errors.email = "Vnesite veljaven e-poštni naslov";
  }
  return errors;
}

export function validateRegistration(form: RegistrationForm) {
  const errors: Partial<Record<keyof RegistrationForm, string>> =
    validateInvitationIdentity(form);
  if (!form.password) errors.password = REQUIRED;
  else if (form.password.length < 10 || form.password.length > 128) {
    errors.password = "Geslo mora imeti od 10 do 128 znakov";
  }
  if (!form.passwordConfirmation) errors.passwordConfirmation = REQUIRED;
  else if (form.passwordConfirmation !== form.password) {
    errors.passwordConfirmation = "Gesli se ne ujemata";
  }
  return errors;
}

// IBAN check digits (ISO 13616): first 4 characters to the end, letters → numbers, mod 97 must be 1
export function isValidIban(value: string) {
  const iban = value.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) =>
    String(c.charCodeAt(0) - 55),
  );
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1;
}

// "1.240,50" / "1240.5" → "1240.50", or null if it is not a valid amount
export function normalizeAmount(value: string): string | null {
  let s = value.trim().replace(/\s/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(s)) return null;
  const [whole, fraction = ""] = s.split(".");
  return `${whole}.${fraction.padEnd(2, "0")}`;
}

export type InvoiceForm = {
  issuerName: string;
  issuerTaxNumber: string;
  issuerIban: string;
  recipientName: string;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  amount: string;
  paymentReference: string;
  paymentPurpose: string;
};

export function validateInvoiceForm(f: InvoiceForm) {
  const errors: Partial<Record<keyof InvoiceForm, string>> = {};
  if (!f.issuerName.trim()) errors.issuerName = REQUIRED;
  if (!f.issuerIban.trim()) errors.issuerIban = REQUIRED;
  else if (!isValidIban(f.issuerIban)) errors.issuerIban = "Neveljaven IBAN";
  if (!f.dueDate) errors.dueDate = REQUIRED;
  if (!f.amount.trim()) errors.amount = REQUIRED;
  else {
    const amount = normalizeAmount(f.amount);
    if (amount === null) errors.amount = "Neveljaven znesek";
    else if (!/[1-9]/.test(amount))
      errors.amount = "Znesek mora biti večji od 0";
  }
  return errors;
}

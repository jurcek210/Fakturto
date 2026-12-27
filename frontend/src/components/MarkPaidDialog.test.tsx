// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { apiFetch } from "../auth";
import MarkPaidDialog from "./MarkPaidDialog";

vi.mock("../auth", () => ({ apiFetch: vi.fn() }));

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});

it("keeps the dialog open while saving and allows cancellation after an error", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = vi.fn();
  let respond!: (response: Response) => void;
  vi.mocked(apiFetch).mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      respond = resolve;
    }),
  );
  const onCancel = vi.fn();
  render(
    <MarkPaidDialog
      invoice={{
        id: "invoice",
        status: "READY_FOR_PAYMENT",
        client: { id: "client", name: "Stranka" },
        issuerName: null,
        issuerIban: null,
        invoiceNumber: null,
        issueDate: null,
        dueDate: null,
        amount: "10",
        currency: "EUR",
        paymentReference: null,
        paymentPurpose: null,
        statusReason: null,
        paidOn: null,
        createdAt: "2026-01-01",
      }}
      onDone={vi.fn()}
      onCancel={onCancel}
    />,
  );

  const dialog = screen.getByRole("dialog");
  const cancel = screen.getByRole("button", { name: "Prekliči" });
  fireEvent.click(screen.getByRole("button", { name: "Potrdi plačilo" }));
  expect(cancel).toHaveProperty("disabled", true);
  expect(fireEvent(dialog, new Event("cancel", { cancelable: true }))).toBe(false);
  expect(onCancel).not.toHaveBeenCalled();

  respond(Response.json({ error: "Napaka" }, { status: 400 }));
  expect((await screen.findByRole("alert")).textContent).toBe("Napaka");
  expect(cancel).toHaveProperty("disabled", false);
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(onCancel).toHaveBeenCalledOnce();
});

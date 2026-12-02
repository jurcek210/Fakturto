import type { ComponentPropsWithoutRef } from "react";

type Props = ComponentPropsWithoutRef<"input"> & {
  id: string;
  label: string;
  error?: string;
};

export default function FormField({ id, label, error, ...input }: Props) {
  return (
    <div style={{ display: "grid", gap: 4 }}>
      <label htmlFor={id}>{label}</label>
      <input
        {...input}
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error && (
        <span id={`${id}-error`} style={{ color: "crimson" }}>
          {error}
        </span>
      )}
    </div>
  );
}

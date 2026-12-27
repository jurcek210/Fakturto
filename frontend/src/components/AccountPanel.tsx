import type { ReactNode } from "react";

export default function AccountPanel({ children }: { children: ReactNode }) {
  return (
    <main className="account">
      <div className="panel">
        <div className="brand">Fakturko</div>
        {children}
      </div>
    </main>
  );
}

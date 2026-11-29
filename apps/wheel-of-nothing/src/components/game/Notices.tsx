import type { ReactNode } from "react";
import type { ConnectionStatus } from "../../client/connection.ts";
import type { Toast } from "../../client/useRoom.ts";
import { Logo } from "../Logo.tsx";

export function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** True while the connection is down but still retrying. */
export function isReconnecting(status: ConnectionStatus): boolean {
  return status === "reconnecting" || status === "connecting";
}

/** Full-screen message: connecting, game ended, replaced, and so on. */
export function StatusScreen({
  title,
  children,
  className = "",
}: {
  title: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <main className={`status-screen ${className}`}>
      <Logo size="sm" as="div" />
      <div className="status-card pop-card">
        <h1>{title}</h1>
        {children}
      </div>
    </main>
  );
}

import type { ReactNode } from "react";
import { X } from "lucide-react";

export function Sheet({
  label,
  header,
  onClose,
  children,
}: {
  label: string;
  header: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <section
      role="dialog"
      aria-label={label}
      className="sheet-in absolute inset-x-0 bottom-0 z-[1100] mx-auto flex max-h-[64dvh] w-full max-w-xl flex-col rounded-t-3xl border border-b-0 border-border bg-card text-card-foreground shadow-sheet"
    >
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 px-4 pt-4 pb-3">
        <div className="min-w-0">{header}</div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Zavřít"
          className="grid size-11 shrink-0 place-items-center rounded-full bg-muted text-foreground"
        >
          <X className="size-5" aria-hidden />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {children}
      </div>
    </section>
  );
}

export function LineBadge({ line, mode }: { line: string; mode: string }) {
  return (
    <span className="line-badge" data-mode={mode}>
      {line}
    </span>
  );
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-3 border-t border-border py-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

export function Notice({ tone, children }: { tone: "error" | "info"; children: ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "note"}
      className={
        tone === "error"
          ? "my-2 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive"
          : "my-2 rounded-xl bg-muted px-3 py-2 text-sm text-muted-foreground"
      }
    >
      {children}
    </p>
  );
}

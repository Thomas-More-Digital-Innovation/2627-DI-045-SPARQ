import { useEffect, useRef, type ReactNode } from "react";

import { useT } from "../i18n";
import { iconButton } from "./ui";

/** A modal panel: a sheet from the bottom on phones, a dialog in the middle on larger screens.
 * Focus stays inside (typing goes to its first field), Escape or a click outside closes it. */
export function Sheet({ title, onClose, children, wide = false }: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const t = useT().talk;
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector("input")?.focus();
  }, []);

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current.close()}
      aria-label={title}
      className={`m-0 mt-auto max-h-[85dvh] w-full max-w-none rounded-t-2xl border border-line bg-white p-0 text-left shadow-xl backdrop:bg-ink/30 backdrop:backdrop-blur-sm sm:m-auto sm:max-h-[75vh] sm:rounded-2xl ${wide ? "sm:max-w-2xl" : "sm:max-w-lg"}`}
    >
      <div className="flex max-h-[inherit] flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 pt-4 pb-3">
          <h2 className="font-semibold">{title}</h2>
          <button className={`${iconButton} text-muted hover:text-ink`} onClick={() => dialog.current?.close()} aria-label={t.close}>
            <svg viewBox="0 0 24 24" aria-hidden className="size-5 fill-none stroke-current stroke-2">
              <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col pb-[max(1rem,env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </dialog>
  );
}

/** A small heading above a group in a list, with how many there are. */
export function GroupTitle({ title, count }: { title: string; count?: number }) {
  return (
    <h3 className="px-2 pb-1 text-xs font-medium tracking-wide text-muted uppercase">
      {title}
      {count !== undefined && ` · ${count}`}
    </h3>
  );
}

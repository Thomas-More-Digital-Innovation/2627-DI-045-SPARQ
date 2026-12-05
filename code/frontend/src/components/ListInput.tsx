import { useState, type KeyboardEvent } from "react";

import { useT } from "../i18n";
import { input } from "./ui";

interface Props {
  name: string; // the form field: a JSON array (with what is still being typed)
  initial: string[];
  placeholder?: string;
  firstIsDefault?: boolean; // mark the first as the default, and let others become it
}

/** A list of short values as chips: type and press Enter (pasting several lines adds them all). */
export function ListInput({ name, initial, placeholder, firstIsDefault }: Props) {
  const t = useT().list;
  const [items, setItems] = useState(initial);
  const [draft, setDraft] = useState("");

  function add(text: string) {
    const values = text.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
    setItems([...new Set([...items, ...values])]);
    setDraft("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault(); // not: submit the form
      add(draft);
    } else if (e.key === "Backspace" && !draft && items.length) {
      setItems(items.slice(0, -1));
    }
  }

  const value = draft.trim() ? [...new Set([...items, draft.trim()])] : items;
  return (
    <div className="flex flex-col gap-2">
      <input type="hidden" name={name} value={JSON.stringify(value)} />
      {items.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {items.map((item, i) => (
            <li key={item} className="flex items-center gap-1 rounded-full bg-field py-1 pr-1 pl-3 text-sm">
              <span className="max-w-64 truncate" title={item}>{item}</span>
              {firstIsDefault && i === 0 && (
                <span className="rounded-full bg-teal-soft px-2 py-0.5 text-xs">{t.default}</span>
              )}
              {firstIsDefault && i > 0 && (
                <button type="button" className="rounded-full px-2 py-0.5 text-xs text-muted hover:bg-white hover:text-ink"
                  onClick={() => setItems([item, ...items.filter((x) => x !== item)])}>
                  {t.makeDefault}
                </button>
              )}
              <button type="button" aria-label={t.remove.replace("{item}", item)}
                className="flex size-6 items-center justify-center rounded-full text-muted hover:bg-white hover:text-flame"
                onClick={() => setItems(items.filter((x) => x !== item))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <input className={input} value={draft} placeholder={placeholder} maxLength={200}
          onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown}
          onPaste={(e) => {
            const text = e.clipboardData.getData("text");
            if (/[\n,]/.test(text)) {
              e.preventDefault();
              add(text);
            }
          }} />
        <button type="button" disabled={!draft.trim()} onClick={() => add(draft)}
          className="shrink-0 rounded-full px-4 text-sm font-medium ring-1 ring-line transition hover:bg-field disabled:opacity-40">
          {t.add}
        </button>
      </div>
    </div>
  );
}

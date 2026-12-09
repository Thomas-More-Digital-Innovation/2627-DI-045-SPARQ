import { useState, type SubmitEvent } from "react";

import { Field } from "../components/Field";
import { card, input, primaryButton } from "../components/ui";
import { useT } from "../i18n";
import { ApiError, changePassword } from "../lib/api";

/** Settings → your own password: the current one, then the new one twice. */
export function Password() {
  const t = useT().password;
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);

  async function save(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    const next = String(form.get("new_password"));
    if (next !== String(form.get("repeat"))) return setError(t.mismatch);
    setStatus("saving");
    setError(null);
    try {
      await changePassword(String(form.get("current_password")), next);
      formEl.reset(); // passwords don't stay on screen
      setStatus("saved");
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      setError({ 403: t.wrongCurrent, 422: t.tooShort, 429: t.tooMany }[status] ?? t.failed);
      setStatus("idle");
    }
  }

  return (
    <section className="mt-12 max-w-lg">
      <h2 className="text-xl font-semibold">{t.title}</h2>
      <p className="mt-1 mb-4 text-muted">{t.intro}</p>
      <form onSubmit={save} onChange={() => setStatus("idle")} className={`${card} flex flex-col gap-4 p-6`}>
        <Field label={t.current}>
          <input className={input} name="current_password" type="password" autoComplete="current-password"
            maxLength={1024} required />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.new} hint={t.newHint}>
            <input className={input} name="new_password" type="password" autoComplete="new-password"
              minLength={12} maxLength={1024} required />
          </Field>
          <Field label={t.repeat}>
            <input className={input} name="repeat" type="password" autoComplete="new-password"
              minLength={12} maxLength={1024} required />
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <button className={primaryButton} disabled={status === "saving"}>
            {status === "saving" ? t.saving : t.save}
          </button>
          <span role="status" className="text-sm text-teal">{status === "saved" && `✓ ${t.saved}`}</span>
        </div>
        {error && <p role="alert" className="text-sm text-flame">{error}</p>}
      </form>
    </section>
  );
}

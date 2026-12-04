import { useState, type FormEvent } from "react";
import { Link } from "react-router";

import { ghostButton, input, primaryButton } from "../components/ui";
import { LANGUAGES, useT, type Language } from "../i18n";
import { updateMe } from "../lib/api";
import { useAuth } from "../stores/auth";

type Status = "idle" | "saving" | "saved" | "failed";

export function Settings() {
  const t = useT().settings;
  const user = useAuth((s) => s.user)!; // the Layout route only renders with a user
  const [status, setStatus] = useState<Status>("idle");

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setStatus("saving");
    try {
      await updateMe({
        first_name: String(form.get("first_name")),
        last_name: String(form.get("last_name")),
        language: form.get("language") as Language,
      });
      setStatus("saved");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <section className="mx-auto w-full max-w-lg px-5 pt-12 pb-20">
      <h1 className="text-3xl font-semibold tracking-tight">{t.title}</h1>
      <p className="mt-2 mb-10 text-muted">{t.subtitle}</p>

      <form
        onSubmit={save}
        onChange={() => setStatus("idle")}
        className="flex flex-col gap-6 rounded-[2rem] bg-white p-6 shadow-[0_20px_60px_-20px_rgb(29_27_34/0.15)]"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.firstName}>
            <input className={input} name="first_name" defaultValue={user.first_name}
              autoComplete="given-name" maxLength={100} required />
          </Field>
          <Field label={t.lastName}>
            <input className={input} name="last_name" defaultValue={user.last_name}
              autoComplete="family-name" maxLength={100} required />
          </Field>
        </div>

        <Field label={t.email}>
          <input className={`${input} text-muted`} value={user.email} readOnly disabled />
        </Field>

        <fieldset>
          <legend className="mb-2 px-1 text-sm font-medium">{t.language}</legend>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(LANGUAGES) as Language[]).map((code) => (
              <label
                key={code}
                lang={code}
                className="cursor-pointer rounded-2xl bg-field px-4 py-3.5 transition has-checked:bg-lavender-soft has-checked:ring-2 has-checked:ring-lavender has-focus-visible:ring-2 has-focus-visible:ring-lavender"
              >
                <input type="radio" name="language" value={code} defaultChecked={code === user.language}
                  className="sr-only" />
                {LANGUAGES[code]}
              </label>
            ))}
          </div>
          <p className="mt-2 px-1 text-sm text-muted">{t.languageHint}</p>
        </fieldset>

        <div className="flex items-center gap-4">
          <button className={primaryButton} disabled={status === "saving"}>
            {status === "saving" ? t.saving : t.save}
          </button>
          <span role="status" className={`text-sm ${status === "failed" ? "text-flame" : "text-teal"}`}>
            {status === "saved" && `✓ ${t.saved}`}
            {status === "failed" && t.failed}
          </span>
        </div>
      </form>

      <Link to="/" className={`${ghostButton} mt-6 -ml-4`}>
        ← {t.back}
      </Link>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-2">
      <span className="px-1 text-sm font-medium">{label}</span>
      {children}
    </label>
  );
}

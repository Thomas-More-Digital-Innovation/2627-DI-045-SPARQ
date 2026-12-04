import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";

import logo from "../assets/logo-dark.png";
import { SparqMark } from "../components/SparqMark";
import { LanguageSelect } from "../components/LanguageSelect";
import { input, primaryButton } from "../components/ui";
import { useLanguage, useT } from "../i18n";
import { login } from "../lib/api";

export function Login() {
  const t = useT();
  const { language, setLanguage } = useLanguage();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await login(String(form.get("email")), String(form.get("password")));
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : t.login.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-5 py-16">
      {/* Soft washes of the brand colours, far in the corners. */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 -left-40 size-[32rem] rounded-full bg-ember-soft blur-3xl" />
        <div className="absolute -right-40 -bottom-40 size-[32rem] rounded-full bg-lavender-soft blur-3xl" />
        <div className="absolute -bottom-52 left-1/4 size-[26rem] rounded-full bg-teal-soft blur-3xl" />
      </div>

      <div className="absolute top-4 right-5">
        <LanguageSelect value={language} onChange={setLanguage} aria-label={t.header.language} />
      </div>

      <div className="relative w-full max-w-sm">
        <SparqMark className="mx-auto mb-8 w-16" />
        <h1 className="text-center text-3xl font-semibold tracking-tight">{t.login.title}</h1>
        <p className="mt-3 mb-10 text-center text-muted">{t.login.subtitle}</p>

        <form
          onSubmit={submit}
          className="flex flex-col gap-3 rounded-[2rem] bg-white p-6 shadow-[0_20px_60px_-20px_rgb(29_27_34/0.15)]"
        >
          <input className={input} name="email" type="email" placeholder={t.login.email}
            aria-label={t.login.email} autoComplete="email" required />
          <input className={input} name="password" type="password" placeholder={t.login.password}
            aria-label={t.login.password} autoComplete="current-password" required />
          {error && (
            <p role="alert" className="px-1 text-sm text-flame">
              {error}
            </p>
          )}
          <button className={`${primaryButton} mt-2`} disabled={busy}>
            {busy ? t.login.busy : t.login.submit}
          </button>
        </form>

        <img src={logo} alt="Sparq" className="mx-auto mt-10 h-5 opacity-60 mix-blend-multiply" />
      </div>
    </main>
  );
}

import { LANGUAGES, useLanguage, useT, type Language } from "../i18n";

/** EN / NL toggle for the login page. Logged in, the language is a setting (Settings page). */
export function LanguageSwitch() {
  const t = useT();
  const { language, setLanguage } = useLanguage();

  return (
    <div role="group" aria-label={t.header.language} className="flex rounded-full bg-field p-0.5 text-xs font-medium">
      {(Object.keys(LANGUAGES) as Language[]).map((code) => (
        <button
          key={code}
          lang={code}
          title={LANGUAGES[code]}
          aria-pressed={code === language}
          onClick={() => setLanguage(code)}
          className="rounded-full px-2.5 py-1 uppercase text-muted transition aria-pressed:bg-white aria-pressed:text-ink aria-pressed:shadow-sm"
        >
          {code}
        </button>
      ))}
    </div>
  );
}

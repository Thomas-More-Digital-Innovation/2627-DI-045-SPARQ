import { useT } from "../i18n";
import { MyApps } from "./MyApps";
import { Profile } from "./Profile";

/** The user's own settings: name and language, and their logins at apps. */
export function Settings() {
  const t = useT().settings;
  return (
    <section className="mx-auto w-full max-w-4xl px-5 pt-12 pb-20">
      <h1 className="mb-2 text-3xl font-semibold tracking-tight">{t.title}</h1>
      <Profile />
      <MyApps />
    </section>
  );
}

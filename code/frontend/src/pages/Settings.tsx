import { LogoutIcon } from "../components/icons";
import { PageTitle } from "../components/PageTitle";
import { useSignOut } from "../components/Layout";
import { logoutButton } from "../components/ui";
import { useT } from "../i18n";
import { MyApps } from "./MyApps";
import { Password } from "./Password";
import { Profile } from "./Profile";

/** The user's own settings: name and language, and their logins at apps. */
export function Settings() {
  const all = useT();
  const t = all.settings;
  const signOut = useSignOut();
  return (
    <section className="mx-auto w-full max-w-4xl px-5 pt-8 pb-20 sm:pt-12">
      <PageTitle title={t.title} intro={t.subtitle} />
      <Profile />
      <Password />
      <MyApps />
      {/* The header has no room for it on phones. */}
      <button onClick={signOut} className={`${logoutButton} mt-10 w-full py-3.5 md:hidden`}>
        <LogoutIcon className="size-4" />
        {all.header.logout}
      </button>
    </section>
  );
}

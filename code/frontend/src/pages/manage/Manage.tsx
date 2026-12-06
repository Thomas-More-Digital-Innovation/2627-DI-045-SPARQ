import { PlugIcon, SparkleIcon, UsersIcon } from "../../components/icons";
import { Section } from "../../components/Section";
import { useT } from "../../i18n";

/** Admin area: one tab per part (users, AI connectors). */
export function Manage() {
  const t = useT();
  return (
    <Section
      title={t.manage.title}
      tabs={[
        { to: "/manage/users", label: t.manage.users, icon: UsersIcon },
        { to: "/manage/connectors", label: t.connectors.tab, icon: SparkleIcon },
        { to: "/manage/apps", label: t.apps.tab, icon: PlugIcon },
      ]}
    />
  );
}

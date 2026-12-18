import { ChartIcon, PlugIcon, SparkleIcon, UsersIcon } from "../../components/icons";
import { Section } from "../../components/Section";
import { useT } from "../../i18n";

/** Admin area: one tab per part (usage, users, connectors). */
export function Manage() {
  const t = useT();
  return (
    <Section
      title={t.manage.title}
      tabs={[
        { to: "/manage/usage", label: t.usage.tab, icon: ChartIcon },
        { to: "/manage/users", label: t.manage.users, icon: UsersIcon },
        { to: "/manage/connectors", label: t.connectors.tab, icon: SparkleIcon },
        { to: "/manage/apps", label: t.apps.tab, icon: PlugIcon },
      ]}
    />
  );
}

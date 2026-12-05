import { Section } from "../../components/Section";
import { useT } from "../../i18n";

/** Admin area: one tab per part (for now: users). */
export function Manage() {
  const t = useT().manage;
  return <Section title={t.title} tabs={[{ to: "/manage/users", label: t.users }]} />;
}

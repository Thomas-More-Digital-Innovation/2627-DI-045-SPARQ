import { Link } from "react-router";

import { SparqMark } from "../components/SparqMark";
import { primaryButton } from "../components/ui";
import { useT } from "../i18n";

export function NotFound() {
  const t = useT();
  return (
    <section className="m-auto flex flex-col items-center gap-4 px-5 text-center">
      <SparqMark className="mb-4 w-16" />
      <h1 className="text-2xl font-semibold tracking-tight">{t.notFound.title}</h1>
      <p className="mb-4 text-muted">{t.notFound.body}</p>
      <Link to="/" className={primaryButton}>
        {t.notFound.back}
      </Link>
    </section>
  );
}

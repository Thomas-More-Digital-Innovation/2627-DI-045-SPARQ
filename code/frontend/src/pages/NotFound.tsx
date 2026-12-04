import { Link } from "react-router";

import { SparqMark } from "../components/SparqMark";
import { primaryButton } from "../components/ui";

export function NotFound() {
  return (
    <section className="m-auto flex flex-col items-center gap-4 px-5 text-center">
      <SparqMark className="mb-4 w-16" />
      <h1 className="text-2xl font-semibold tracking-tight">Deze pagina bestaat niet</h1>
      <p className="mb-4 text-muted">Laten we teruggaan naar het gesprek.</p>
      <Link to="/" className={primaryButton}>
        Terug naar Sparq
      </Link>
    </section>
  );
}

import { useState, type FormEvent, type ReactNode } from "react";
import { useLoaderData, useRevalidator } from "react-router";

import { ListInput } from "../../components/ListInput";
import { ghostButton, input, primaryButton } from "../../components/ui";
import { useT } from "../../i18n";
import {
  ApiError, CONNECTOR_KINDS, changeConnector, createConnector, deleteConnector, setSummaryChoice,
  type Catalog, type Connector, type ConnectorKind, type Provider, type SummaryChoice,
} from "../../lib/api";

const card = "rounded-[2rem] bg-white shadow-[0_20px_60px_-20px_rgb(29_27_34/0.15)]";
const badge = "rounded-full bg-teal-soft px-2.5 py-0.5 text-xs font-normal";

export interface ConnectorsData {
  catalog: Catalog;
  connectors: Connector[];
  summary: SummaryChoice;
}

export function ConnectorsError() {
  return <p role="alert" className="text-flame">{useT().connectors.loadFailed}</p>;
}

/** Admins: the LLM, STT and TTS services agents can use, with their keys. */
export function Connectors() {
  const t = useT().connectors;
  const { catalog, connectors, summary } = useLoaderData<ConnectorsData>(); // loaded by the route
  return (
    <>
      <p className="mb-8 text-muted">{t.intro}</p>
      <div className="grid gap-10">
        {CONNECTOR_KINDS.map((kind) => (
          <Kind key={kind} kind={kind} providers={catalog.providers[kind]}
            connectors={connectors.filter((c) => c.kind === kind)} />
        ))}
        <Summary choice={summary} llms={connectors.filter((c) => c.kind === "llm")} providers={catalog.providers.llm} />
      </div>
    </>
  );
}

/** One LLM and model summarise every conversation, whichever agent it was with. */
function Summary({ choice, llms, providers }: { choice: SummaryChoice; llms: Connector[]; providers: Provider[] }) {
  const t = useT().connectors;
  const { revalidate } = useRevalidator();
  const [connectorId, setConnectorId] = useState(choice.connector_id ? String(choice.connector_id) : "");
  const [model, setModel] = useState(choice.model ?? "");
  const [state, setState] = useState<"idle" | "busy" | "saved" | "failed">("idle");

  const fallback = llms.find((c) => c.is_default) ?? llms[0];
  const current = llms.find((c) => String(c.id) === connectorId) ?? fallback;
  const providerDefault = providers.find((p) => p.id === current?.provider)?.default_model;

  async function save() {
    setState("busy");
    try {
      await setSummaryChoice({ connector_id: connectorId ? Number(connectorId) : null, model: connectorId && model ? model : null });
      await revalidate();
      setState("saved");
    } catch {
      setState("failed");
    }
  }

  return (
    <section>
      <h2 className="text-lg font-semibold">{t.summaryTitle}</h2>
      <p className="mb-3 text-sm text-muted">{t.summaryHint}</p>
      <div className={`${card} flex flex-wrap items-end gap-4 p-6`}>
        <Field label={t.summaryConnector}>
          <select className={input} value={connectorId} onChange={(e) => { setConnectorId(e.target.value); setModel(""); setState("idle"); }}>
            <option value="">{t.defaultLlm.replace("{name}", fallback?.name ?? "–")}</option>
            {llms.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label={t.summaryModel}>
          <select className={input} value={model} disabled={!connectorId} onChange={(e) => { setModel(e.target.value); setState("idle"); }}>
            <option value="">{current?.models[0] ?? providerDefault ?? t.providerDefault}</option>
            {connectorId && current?.models.slice(1).map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </Field>
        <button className={primaryButton} disabled={state === "busy"} onClick={save}>
          {state === "busy" ? t.saving : t.save}
        </button>
        {state === "saved" && <p className="text-sm text-teal">{t.saved}</p>}
        {state === "failed" && <p role="alert" className="text-sm text-flame">{t.failed}</p>}
      </div>
    </section>
  );
}

function Kind({ kind, providers, connectors }: { kind: ConnectorKind; providers: Provider[]; connectors: Connector[] }) {
  const t = useT().connectors;
  const [editing, setEditing] = useState<Connector | "new" | null>(null);
  return (
    <section>
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{t.kinds[kind]}</h2>
          <p className="text-sm text-muted">{t.hints[kind]}</p>
        </div>
        {editing === null && (
          <button className={`${ghostButton} text-ink ring-1 ring-line`} onClick={() => setEditing("new")}>
            + {t.add}
          </button>
        )}
      </div>
      {editing === "new" && <ConnectorForm kind={kind} providers={providers} onDone={() => setEditing(null)} />}
      <ul className={`overflow-hidden ${card}`}>
        {connectors.map((c) =>
          editing !== "new" && editing?.id === c.id ? (
            <li key={c.id} className="border-b border-line last:border-b-0">
              <ConnectorForm kind={kind} providers={providers} connector={c} onDone={() => setEditing(null)} />
            </li>
          ) : (
            <Row key={c.id} connector={c} provider={providers.find((p) => p.id === c.provider)}
              onEdit={() => setEditing(c)} />
          ),
        )}
        {connectors.length === 0 && <li className="px-6 py-6 text-center text-muted">{t.none}</li>}
      </ul>
    </section>
  );
}

function Row({ connector: c, provider, onEdit }: { connector: Connector; provider?: Provider; onEdit: () => void }) {
  const t = useT().connectors;
  const { revalidate } = useRevalidator();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      await revalidate();
    } catch {
      setError(t.failed);
    }
  }

  const details = [provider?.label ?? c.provider, c.url, c.models.join(", "), c.voices.join(", ")].filter(Boolean);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line px-6 py-4 last:border-b-0">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {c.name}
          {c.is_default && <span className={badge}>{t.isDefault}</span>}
          {provider?.key && !c.has_key && <span className={`${badge} bg-flame/15`}>{t.noKey}</span>}
        </p>
        <p className="truncate text-sm text-muted">{details.join(" · ")}</p>
      </div>
      {confirming ? (
        <div className="flex items-center gap-2" role="alertdialog" aria-label={t.delete}>
          <span className="text-sm">{t.confirmDelete.replace("{name}", c.name)}</span>
          <button className="rounded-full bg-flame px-4 py-2 text-sm font-medium text-white transition hover:bg-flame/85"
            onClick={() => act(() => deleteConnector(c.id))}>
            {t.yes}
          </button>
          <button className={ghostButton} onClick={() => setConfirming(false)}>{t.no}</button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-1">
          {!c.is_default && (
            <button className={ghostButton} onClick={() => act(() => changeConnector(c.id, { is_default: true }))}>
              {t.setDefault}
            </button>
          )}
          <button className={ghostButton} onClick={onEdit}>{t.edit}</button>
          <button className={ghostButton} onClick={() => setConfirming(true)}>{t.delete}</button>
        </div>
      )}
      {error && <p role="alert" className="w-full text-sm text-flame">{error}</p>}
    </li>
  );
}

function ConnectorForm({ kind, providers, connector, onDone }: {
  kind: ConnectorKind;
  providers: Provider[];
  connector?: Connector;
  onDone: () => void;
}) {
  const t = useT().connectors;
  const { revalidate } = useRevalidator();
  // The provider is fixed once created: a different one needs other fields and keys.
  const [providerId, setProviderId] = useState(connector?.provider ?? providers[0].id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const p = providers.find((x) => x.id === providerId) ?? providers[0];
  const [url, setUrl] = useState(connector?.url ?? p.default_url ?? "");
  // The saved key goes to the URL: a new URL needs the key again (the backend checks too).
  const keyKept = connector?.has_key && url.trim() === (connector.url ?? "");

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "");
    const changes = {
      name: field("name"),
      url: p.url ? field("url") : undefined,
      models: p.model ? (JSON.parse(field("models")) as string[]) : undefined,
      api_key: p.key ? field("api_key") : undefined,
      voices: kind === "tts" ? (JSON.parse(field("voices")) as string[]) : undefined,
      is_default: form.get("is_default") === "on" || undefined,
    };
    setBusy(true);
    setError(null);
    try {
      await (connector ? changeConnector(connector.id, changes) : createConnector({ ...changes, kind, provider: p.id }));
      await revalidate();
      onDone();
    } catch (err) {
      setError(err instanceof ApiError && err.status === 422 ? t.invalid : t.failed);
    } finally {
      setBusy(false);
    }
  }

  const empty = (value: string | null | undefined) => t.empty.replace("{value}", value ?? t.providerDefault);
  return (
    // key: a different provider starts with fresh fields
    <form key={p.id} onSubmit={save} className={`${connector ? "" : `${card} mb-4`} flex flex-col gap-4 p-6`}>
      <h3 className="font-semibold">{connector ? t.editTitle : t.newTitle}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.provider}>
          <select className={input} value={p.id} disabled={!!connector} onChange={(e) => {
            const next = providers.find((x) => x.id === e.target.value) ?? providers[0];
            setProviderId(next.id);
            setUrl(next.default_url ?? "");
          }}>
            {providers.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </Field>
        <Field label={t.name}>
          <input className={input} name="name" defaultValue={connector?.name ?? p.label} maxLength={60} required />
        </Field>
        {p.url && (
          <Field label={t.url}>
            <input className={input} name="url" type="url" value={url} onChange={(e) => setUrl(e.target.value)}
              placeholder={p.url_required ? "https://…" : empty(null)} required={p.url_required} maxLength={500} />
          </Field>
        )}
        {p.key && (
          <Field label={t.apiKey} hint={keyKept ? t.keyKept : connector?.has_key ? t.keyAgain : undefined}>
            <input className={input} name="api_key" type="password" autoComplete="off"
              required={!keyKept} maxLength={4096} />
          </Field>
        )}
      </div>
      {p.model && (
        <Field group label={t.models} hint={t.modelsHint}>
          <ListInput name="models" initial={connector?.models ?? []} firstIsDefault
            placeholder={p.default_model ? `${t.example} ${p.default_model}` : t.modelPlaceholder} />
        </Field>
      )}
      {kind === "tts" && (
        <Field group label={t.voices} hint={t.voicesHint}>
          <ListInput name="voices" initial={connector?.voices ?? []}
            placeholder={p.voices ? `${t.example} ${Object.values(p.voices)[0]}` : t.voicePlaceholder} />
        </Field>
      )}
      {!connector?.is_default && (
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" name="is_default" className="size-4 accent-ink" />
          {t.makeDefault}
        </label>
      )}
      {error && <p role="alert" className="text-sm text-flame">{error}</p>}
      <div className="flex gap-2">
        <button className={primaryButton} disabled={busy}>{busy ? t.saving : t.save}</button>
        <button type="button" className={ghostButton} onClick={onDone}>{t.cancel}</button>
      </div>
    </form>
  );
}

/** group: several controls (not a <label>, which would pass clicks to its first button). */
function Field({ label, hint, group, children }: { label: string; hint?: string; group?: boolean; children: ReactNode }) {
  const Tag = group ? "div" : "label";
  return (
    <Tag className="flex flex-col gap-2" role={group ? "group" : undefined} aria-label={group ? label : undefined}>
      <span className="px-1 text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="px-1 text-sm text-muted">{hint}</span>}
    </Tag>
  );
}

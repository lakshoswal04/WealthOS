"use client";

import clsx from "clsx";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { SettingsCard, SettingsFrame, fieldClass } from "@/components/settings/frame";
import { Icon, Loading } from "@/components/trade/primitives";
import { account, type BrokerStatus, type SyncResult } from "@/lib/trade-api";

type Broker = BrokerStatus["broker"];

const TABS: { key: Broker; name: string; hue: number }[] = [
  { key: "zerodha", name: "Zerodha", hue: 12 }, { key: "groww", name: "Groww", hue: 215 },
  { key: "dhan", name: "Dhan", hue: 150 }, { key: "upstox", name: "Upstox", hue: 270 },
];

type Field = "client_id" | "api_key" | "api_secret";
interface Step {
  title: string;
  body: string;
  link?: { href: string; label: string };
  redirect?: boolean;            // show the redirect URL to copy
  fields?: Field[];              // inputs on this step; a step with api_secret saves the credentials
  login?: boolean;               // the "Log in with …" step
  groww?: boolean;               // Groww's connect step (token, or key + secret)
  done?: boolean;                // connected
}

/* Each broker's own console, redirect and login, from its official API docs. */
const STEPS: Record<Broker, Step[]> = {
  zerodha: [
    { title: "Sign up / Login", body: "Open the Kite Connect developer console and sign in (or sign up) with your Zerodha account. Your Zerodha login needs TOTP two-factor authentication turned on.",
      link: { href: "https://developers.kite.trade/apps", label: "Open the Kite Connect developer console" } },
    { title: "Create an app", body: "Choose “Create new app” and pick the Personal type, which Zerodha offers free. Give it any name, for example WealthOS, and enter your Zerodha client ID." },
    { title: "Set the redirect URL", body: "Paste this exact address into the app’s Redirect URL field. Kite only ever returns to the address you register.", redirect: true },
    { title: "Copy the API key", body: "Open the app you created and copy its API key.", fields: ["api_key"] },
    { title: "Copy the API secret", body: "Copy the app’s API secret too. Both are encrypted before they are stored, and never shown again.", fields: ["api_secret"] },
    { title: "Log in with Kite", body: "Kite asks you to log in and approve access. You return here with a session that lasts until 6 AM tomorrow; log in again each trading day.", login: true },
    { title: "Connected", body: "Your Zerodha holdings can now be imported into WealthOS. Orders stay on paper.", done: true },
  ],
  dhan: [
    { title: "Log in to Dhan", body: "Open Dhan Web and log in with your Dhan account. DhanHQ trading APIs, which include holdings, are free for every Dhan user.",
      link: { href: "https://web.dhan.co/", label: "Open Dhan Web" } },
    { title: "Create an API key", body: "Go to your Profile → Trading & Data APIs, choose “Generate Access Token / API Key”, switch to API key, and name it WealthOS. Dhan API keys last 12 months.",
      link: { href: "https://dhanhq.co/docs/v2/", label: "DhanHQ API docs" } },
    { title: "Set the redirect URL", body: "Paste this exact address as the key’s Redirect URL. It is unique to your WealthOS account, which is how Dhan’s login finds its way back to you.", redirect: true },
    { title: "Client ID and API key", body: "Enter your Dhan client ID (shown under your profile) and the API key you just created.", fields: ["client_id", "api_key"] },
    { title: "Copy the API secret", body: "Copy the key’s API secret too. Everything is encrypted before it is stored, and never shown again.", fields: ["api_secret"] },
    { title: "Log in with Dhan", body: "Dhan asks you to log in and approve access. You return here with a session that lasts about 24 hours.", login: true },
    { title: "Connected", body: "Your Dhan holdings can now be imported into WealthOS. Orders stay on paper.", done: true },
  ],
  groww: [
    { title: "Subscribe to the Trade API", body: "Groww’s Trade API needs an active Trading API subscription on your Groww account. Open Trading APIs in your Groww profile to subscribe.",
      link: { href: "https://groww.in/user/profile/trading-apis", label: "Open Groww Trading APIs" } },
    { title: "Open Groww Cloud", body: "On Groww Cloud’s API keys page, choose “Generate API key”, name it WealthOS and continue. Groww has no login redirect, so there is no redirect URL to set.",
      link: { href: "https://groww.in/trade-api/api-keys", label: "Open Groww Cloud API keys" } },
    { title: "Connect", body: "Fastest: generate an access token on Groww Cloud and paste it here (it lasts until 6 AM). Or save the API key and secret: approve the key on Groww Cloud each day, then WealthOS fetches the day’s token.", groww: true },
    { title: "Connected", body: "Your Groww holdings can now be imported into WealthOS. Orders stay on paper.", done: true },
  ],
  upstox: [
    { title: "Sign up / Login", body: "Open the Upstox developer console and log in with your Upstox trading account. Open an Upstox account first if you do not have one.",
      link: { href: "https://account.upstox.com/developer/apps", label: "Open the Upstox developer console" } },
    { title: "Create an app", body: "Choose “New App”. Give it any name, for example WealthOS. Upstox developer apps are free." },
    { title: "Set the redirect URL", body: "Paste this exact address into the app’s Redirect URL field. Upstox only ever returns to the address you register.", redirect: true },
    { title: "Copy the API key", body: "Open the app you created and copy its API key.", fields: ["api_key"] },
    { title: "Copy the API secret", body: "Copy the app’s API secret too. Both are encrypted before they are stored, and never shown again.", fields: ["api_secret"] },
    { title: "Log in with Upstox", body: "Upstox asks you to approve access. Approving returns you here with a session that lasts until 03:30 IST tomorrow; log in again each trading day.", login: true },
    { title: "Connected", body: "Live option chains, open interest, futures and real-time prices now come from your account, and your holdings can be imported. Orders stay on paper.", done: true },
  ],
};

const NAMES: Record<Broker, string> = { zerodha: "Zerodha", groww: "Groww", dhan: "Dhan", upstox: "Upstox" };
const LOGIN_LABEL: Record<Broker, string> = { zerodha: "Log in with Kite", dhan: "Log in with Dhan", groww: "Connect Groww", upstox: "Log in with Upstox" };

/* Upstox keeps its own endpoints (it also powers live market data); the others share one set. */
function api(b: Broker) {
  if (b === "upstox") {
    return {
      save: (key: string, secret: string) => account.saveUpstox(key, secret),
      login: async () => ({ authorization_url: (await account.upstoxLogin()).authorization_url, connected: false }),
      sync: () => account.upstoxSync(),
      disconnect: (forget: boolean) => account.upstoxDisconnect(forget),
    };
  }
  return {
    save: (key: string, secret: string, clientId?: string) => account.saveBroker(b, key, secret, clientId),
    login: () => account.brokerLogin(b),
    sync: () => account.brokerSync(b),
    disconnect: (forget: boolean) => account.brokerDisconnect(b, forget),
  };
}

export default function BrokersPage() {
  return <Suspense fallback={<Loading />}><Brokers /></Suspense>;
}

function Brokers() {
  const params = useSearchParams();
  const returned = (params.get("broker") ?? (params.get("upstox") ? "upstox" : null)) as Broker | null;
  const outcome = params.get("status") ?? params.get("upstox");
  const message = params.get("message");
  const [tab, setTab] = useState<Broker>(returned && returned in NAMES ? returned : "zerodha");
  const [brokers, setBrokers] = useState<BrokerStatus[] | null>(null);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const r = await account.brokers();
    setBrokers(r.brokers);
    setNote(r.note);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const current = brokers?.find((b) => b.broker === tab);

  return (
    <SettingsFrame title="Broker APIs" hint="Connect your own broker account to import real holdings. WealthOS never places real orders: trading stays on paper.">
      {returned && outcome === "connected" && (
        <div className="mb-6 rounded-[var(--radius)] border border-[color-mix(in_oklab,var(--up)_40%,transparent)] px-5 py-3 text-body text-[var(--up)]">
          {NAMES[returned]} is connected.{returned === "upstox" ? " Live option data and real-time prices are on." : " You can import your holdings now."}
        </div>
      )}
      {returned && outcome === "error" && (
        <div className="mb-6 rounded-[var(--radius)] border border-[color-mix(in_oklab,var(--down)_40%,transparent)] px-5 py-3 text-body text-[var(--down)]">
          {message || `The ${NAMES[returned]} login did not complete.`}
        </div>
      )}

      <div className="mb-8 flex flex-wrap gap-3" role="tablist" aria-label="Brokers">
        {TABS.map((t) => {
          const st = brokers?.find((b) => b.broker === t.key)?.state;
          return (
            <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
              className={clsx("flex items-center gap-2.5 rounded-full border px-5 py-2.5 text-body-lg transition-colors",
                tab === t.key ? "border-[var(--ink-secondary)] bg-[var(--surface-2)] text-[var(--ink-primary)]"
                  : "border-[var(--hairline-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]")}>
              <span className="flex h-7 w-7 items-center justify-center rounded-full text-caption font-bold text-white"
                style={{ background: `hsl(${t.hue} 55% 42%)` }}>{t.name[0]}</span>
              {t.name}
              {st === "connected" && <span className="h-2 w-2 rounded-full bg-[var(--up)]" title="Connected" />}
            </button>
          );
        })}
      </div>

      {!brokers ? <Loading /> : current && <Wizard key={tab} broker={tab} status={current} onChange={load} />}

      <p className="mt-8 flex items-start gap-2.5 text-body text-[var(--ink-muted)]">
        <Icon name="lock" size={17} className="mt-0.5" />
        {note || "Credentials are encrypted at rest."}
      </p>
    </SettingsFrame>
  );
}

function initialStep(steps: Step[], s: BrokerStatus) {
  if (s.state === "connected") return steps.length - 1;
  if (s.credentials_saved) {
    const i = steps.findIndex((x) => x.login || x.groww);
    return i < 0 ? 0 : i;
  }
  return 0;
}

function Wizard({ broker, status, onChange }: { broker: Broker; status: BrokerStatus; onChange: () => Promise<void> }) {
  const steps = STEPS[broker];
  const calls = api(broker);
  const [step, setStep] = useState(initialStep(steps, status));
  const [values, setValues] = useState<Record<Field, string>>({ client_id: "", api_key: "", api_secret: "" });
  const [token, setToken] = useState("");
  const [growwMode, setGrowwMode] = useState<"token" | "key">("token");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [walkthrough, setWalkthrough] = useState(false);
  const [sync, setSync] = useState<SyncResult | null>(null);
  useEffect(() => { setStep(initialStep(steps, status)); }, [status.state, status.credentials_saved]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = steps[step];
  const name = NAMES[broker];
  const set = (f: Field, v: string) => setValues((x) => ({ ...x, [f]: v }));

  async function connectedNow() {
    await onChange();
    setStep(steps.length - 1);
  }

  async function next() {
    setError(null);
    if (s.fields) {
      if (s.fields.includes("client_id") && values.client_id.trim().length < 4) { setError(`Enter your ${name} client ID.`); return; }
      if (s.fields.includes("api_key") && values.api_key.trim().length < 6) { setError(`Paste the API key from your ${name} app.`); return; }
      if (s.fields.includes("api_secret")) {
        if (values.api_secret.trim().length < 6) { setError(`Paste the API secret from your ${name} app.`); return; }
        setBusy(true);
        try {
          await calls.save(values.api_key.trim(), values.api_secret.trim(), values.client_id.trim());
          setValues((x) => ({ ...x, api_secret: "" }));
          await onChange();
        } catch (err) { setError((err as Error).message); setBusy(false); return; }
        setBusy(false);
      }
    }
    if (s.login) {
      setBusy(true);
      try {
        const r = await calls.login();
        if (r.authorization_url) { window.location.href = r.authorization_url; return; }
        await connectedNow();
      } catch (err) { setError((err as Error).message); }
      setBusy(false);
      return;
    }
    if (s.groww) {
      setBusy(true);
      try {
        if (growwMode === "token") {
          if (token.trim().length < 20) throw new Error("Paste the whole access token from Groww Cloud.");
          await account.brokerToken("groww", token.trim());
          setToken("");
        } else {
          if (values.api_key.trim().length < 6 || values.api_secret.trim().length < 6) throw new Error("Paste both the API key and the API secret.");
          await calls.save(values.api_key.trim(), values.api_secret.trim());
          setValues((x) => ({ ...x, api_secret: "" }));
          await calls.login();
        }
        await connectedNow();
      } catch (err) { setError((err as Error).message); }
      setBusy(false);
      return;
    }
    setStep((v) => Math.min(v + 1, steps.length - 1));
  }

  async function pasteToken() {
    setBusy(true); setError(null);
    try {
      if (token.trim().length < 20) throw new Error("Paste the whole access token.");
      await account.brokerToken(broker, token.trim());
      setToken(""); setPasteOpen(false);
      await connectedNow();
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  async function doSync() {
    setBusy(true); setError(null);
    try { setSync(await calls.sync()); await onChange(); }
    catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }

  const label = (f: Field) => ({ client_id: `${name} client ID`, api_key: "API key", api_secret: "API secret" }[f]);
  const nextLabel = s.login ? (status.state === "expired" ? "Log in again" : LOGIN_LABEL[broker])
    : s.groww ? (growwMode === "token" ? "Save token and connect" : "Save and get today’s token")
      : s.fields?.includes("api_secret") ? "Save and continue" : "Continue";

  return (
    <>
      <SettingsCard className="px-10 pb-10 pt-11">
        <div className="mb-10 grid gap-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
          {steps.map((_, i) => (
            <div key={i} className={clsx("h-1 rounded-full", i <= step ? "bg-[var(--ink-primary)]" : "bg-[var(--surface-4)]")} />
          ))}
        </div>
        <div className="flex items-center justify-between text-small uppercase tracking-[0.12em] text-[var(--ink-muted)]">
          <span>Step {step + 1} of {steps.length}</span><span className="normal-case tracking-normal">{name}</span>
        </div>
        <h2 className="mt-4 text-h2 font-semibold">{s.title}</h2>
        <p className="mt-3 max-w-2xl text-body-lg leading-relaxed text-[var(--ink-secondary)]">{s.body}</p>

        <div className="mt-6 min-h-[64px] space-y-3">
          {s.link && (
            <a href={s.link.href} target="_blank" rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-full border border-[var(--hairline-strong)] px-5 py-2.5 text-body hover:bg-[var(--surface-3)]">
              {s.link.label} ↗
            </a>
          )}
          {s.redirect && (status.redirect_uri ? (
            <div className="flex max-w-2xl items-center gap-2">
              <code className="flex-1 truncate rounded-[var(--radius-sm)] border border-[var(--hairline-strong)] bg-[var(--surface-2)] px-4 py-3 text-body">{status.redirect_uri}</code>
              <button onClick={() => { void navigator.clipboard?.writeText(status.redirect_uri!); setCopied(true); }}
                className="flex items-center gap-1.5 rounded-full border border-[var(--hairline-strong)] px-4 py-2.5 text-body hover:bg-[var(--surface-3)]">
                <Icon name="copy" size={15} /> {copied ? "Copied" : "Copy"}
              </button>
            </div>
          ) : <p className="text-body text-[var(--ink-muted)]">The redirect URL is unavailable; reload the page.</p>)}
          {s.fields?.map((f, i) => (
            <input key={f} autoFocus={i === 0} type={f === "api_secret" ? "password" : "text"} value={values[f]}
              onChange={(e) => set(f, e.target.value)} placeholder={label(f)} aria-label={label(f)}
              autoComplete={f === "api_secret" ? "new-password" : "off"} spellCheck={false} className={clsx(fieldClass, "block max-w-xl")} />
          ))}
          {s.login && (
            <p className="text-body text-[var(--ink-muted)]">
              {status.state === "expired" ? "Your last session has ended. " : ""}Key ending ••••{status.api_key_hint} is saved.
            </p>
          )}
          {s.groww && (
            <div className="space-y-3">
              <div className="inline-flex rounded-full border border-[var(--hairline-strong)] p-1 text-body">
                {(["token", "key"] as const).map((m) => (
                  <button key={m} onClick={() => setGrowwMode(m)}
                    className={clsx("rounded-full px-4 py-1.5", growwMode === m ? "bg-[var(--surface-4)] text-[var(--ink-primary)]" : "text-[var(--ink-muted)]")}>
                    {m === "token" ? "Paste an access token" : "Use API key and secret"}
                  </button>
                ))}
              </div>
              {growwMode === "token" ? (
                <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Access token" aria-label="Groww access token"
                  autoComplete="off" className={clsx(fieldClass, "block max-w-xl")} />
              ) : (
                <>
                  <input value={values.api_key} onChange={(e) => set("api_key", e.target.value)} placeholder="API key" aria-label="API key" autoComplete="off" spellCheck={false} className={clsx(fieldClass, "block max-w-xl")} />
                  <input type="password" value={values.api_secret} onChange={(e) => set("api_secret", e.target.value)} placeholder="API secret" aria-label="API secret" autoComplete="new-password" className={clsx(fieldClass, "block max-w-xl")} />
                  {status.credentials_saved && <p className="text-small text-[var(--ink-muted)]">Key ending ••••{status.api_key_hint} is saved; approve it on Groww Cloud today, then save again to fetch the token.</p>}
                </>
              )}
            </div>
          )}
          {s.done && (
            <div className="space-y-4">
              <dl className="grid max-w-2xl grid-cols-2 gap-4 text-body">
                <div><dt className="text-small text-[var(--ink-muted)]">Account</dt><dd>{status.display_name ?? name}</dd></div>
                <div><dt className="text-small text-[var(--ink-muted)]">Session ends</dt>
                  <dd>{status.token_expires_at ? new Date(status.token_expires_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—"}</dd></div>
                <div><dt className="text-small text-[var(--ink-muted)]">Last holdings sync</dt>
                  <dd>{status.last_successful_sync_at ? new Date(status.last_successful_sync_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "Never"}</dd></div>
                <div><dt className="text-small text-[var(--ink-muted)]">Orders</dt><dd>Paper only</dd></div>
              </dl>
              {status.state !== "connected" && (
                <p className="text-body text-[var(--warning-ink)]">The session has ended. {broker === "groww" ? "Paste a fresh token or fetch today’s." : "Log in again."}</p>
              )}
              <div className="flex flex-wrap gap-3">
                {status.state === "connected" ? (
                  <button onClick={doSync} disabled={busy} className="btn-glow px-5 py-2.5 text-body disabled:opacity-60">
                    {busy ? "Syncing…" : "Import holdings"}
                  </button>
                ) : (
                  <button onClick={() => setStep(steps.findIndex((x) => x.login || x.groww))} className="btn-glow px-5 py-2.5 text-body">
                    {broker === "groww" ? "Reconnect" : "Log in again"}
                  </button>
                )}
                <button onClick={async () => { await calls.disconnect(false); await onChange(); }} className="rounded-full border border-[var(--hairline-strong)] px-5 py-2.5 text-body hover:bg-[var(--surface-3)]">Disconnect</button>
                <button onClick={async () => { await calls.disconnect(true); await onChange(); setStep(0); }} className="rounded-full px-5 py-2.5 text-body text-[var(--down)] hover:bg-[var(--surface-3)]">Disconnect and forget key</button>
              </div>
              {sync && (
                <p className="text-body text-[var(--ink-secondary)]">
                  {sync.run.status === "success"
                    ? `Imported ${sync.run.holdings_seen} holding(s): ${sync.run.holdings_created} new, ${sync.run.holdings_updated} updated` +
                      (sync.run.details.unknown_symbols_skipped ? `, ${sync.run.details.unknown_symbols_skipped} outside the NIFTY 100 skipped.` : ".")
                    : `Sync failed: ${sync.run.error_message}`}
                </p>
              )}
            </div>
          )}
          {error && <p className="text-body text-[var(--down)]">{error}</p>}
        </div>

        <div className="mt-10 flex items-center justify-between border-t border-[var(--hairline)] pt-8">
          <button onClick={() => { setError(null); setStep((v) => Math.max(v - 1, 0)); }} disabled={step === 0 || busy}
            className="rounded-full border border-[var(--hairline-strong)] px-6 py-3 text-body-lg disabled:opacity-30">Back</button>
          {!s.done && (
            <button onClick={next} disabled={busy} className="btn-glow px-8 py-3 text-body-lg disabled:opacity-60">
              {busy ? "Working…" : nextLabel}
            </button>
          )}
        </div>
      </SettingsCard>

      {broker === "dhan" && !s.done && (
        <div className="mt-4 rounded-[var(--radius-lg)] border border-[var(--hairline)] px-6 py-4">
          <button onClick={() => setPasteOpen((v) => !v)} className="flex w-full items-center justify-between text-left text-body">
            <span><span className="font-semibold">Quicker:</span> paste a 24-hour access token from Dhan Web instead</span>
            <Icon name="chevron" size={18} className={clsx("transition-transform", pasteOpen && "rotate-180")} />
          </button>
          {pasteOpen && (
            <div className="mt-3 flex max-w-2xl flex-wrap gap-2">
              <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Dhan access token" aria-label="Dhan access token"
                autoComplete="off" className={clsx(fieldClass, "min-w-0 flex-1")} />
              <button onClick={pasteToken} disabled={busy} className="btn-glow px-5 py-2.5 text-body disabled:opacity-60">Connect</button>
            </div>
          )}
        </div>
      )}

      {status.setup_note && <p className="mt-4 text-small text-[var(--ink-muted)]">{status.setup_note}{status.docs_url && <> · <a href={status.docs_url} target="_blank" rel="noreferrer" className="underline hover:text-[var(--ink-primary)]">API docs ↗</a></>}</p>}

      <button onClick={() => setWalkthrough((v) => !v)}
        className="mt-6 flex w-full items-center justify-between rounded-[var(--radius-lg)] px-2 py-3 text-left">
        <span className="flex items-center gap-4">
          <span className="flex h-11 w-11 items-center justify-center rounded-[10px] bg-[var(--accent-wash)] text-[var(--accent-bright)]"><Icon name="play" size={20} /></span>
          <span className="text-body-lg font-semibold">The whole {name} setup at a glance</span>
        </span>
        <Icon name="chevron" size={20} className={clsx("transition-transform", walkthrough && "rotate-180")} />
      </button>
      {walkthrough && (
        <ol className="mb-2 ml-[60px] list-decimal space-y-2 text-body text-[var(--ink-secondary)]">
          {steps.map((st) => <li key={st.title}><span className="text-[var(--ink-primary)]">{st.title}.</span> {st.body}</li>)}
        </ol>
      )}
    </>
  );
}

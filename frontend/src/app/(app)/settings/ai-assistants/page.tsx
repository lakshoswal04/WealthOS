"use client";

import { useCallback, useEffect, useState } from "react";
import { SettingsCard, SettingsFrame, fieldClass } from "@/components/settings/frame";
import { Icon, Loading } from "@/components/trade/primitives";
import { tokens, type ApiTokenInfo } from "@/lib/trade-api";

const API_URL = (process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:8010").replace(/\/$/, "");

function config(token: string) {
  return JSON.stringify({
    mcpServers: {
      wealthos: {
        command: "/absolute/path/to/mcp_server/.venv/bin/python",
        args: ["/absolute/path/to/mcp_server/wealthos_mcp.py"],
        env: { WEALTHOS_API_URL: API_URL, WEALTHOS_TOKEN: token },
      },
    },
  }, null, 2);
}

/** Personal access tokens for the WealthOS MCP server (Claude Desktop, ChatGPT and other MCP clients). */
export default function AIAssistantsPage() {
  const [list, setList] = useState<ApiTokenInfo[] | null>(null);
  const [name, setName] = useState("Claude Desktop");
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const load = useCallback(async () => setList((await tokens.list()).tokens), []);
  useEffect(() => { void load().catch((e: Error) => setError(e.message)); }, [load]);

  async function create() {
    setError(null);
    try { const t = await tokens.create(name); setFresh(t.token); await load(); }
    catch (e) { setError((e as Error).message); }
  }
  async function revoke(id: number) {
    if (!window.confirm("Revoke this token? Anything using it stops working at once.")) return;
    await tokens.revoke(id); await load();
  }
  async function copy(text: string, what: string) {
    await navigator.clipboard.writeText(text).catch(() => {});
    setCopied(what); window.setTimeout(() => setCopied(null), 1800);
  }

  return (
    <SettingsFrame title="AI assistants"
      hint="Connect Claude Desktop, ChatGPT or any MCP client to WealthOS. They can read the models, test strategies and paper trade; they cannot change your password, tokens or broker keys.">
      <SettingsCard className="p-6">
        <h2 className="text-h3 font-semibold">Use WealthOS inside your AI assistant</h2>
        <p className="mt-2 max-w-2xl text-body leading-relaxed text-[var(--ink-secondary)]">
          The WealthOS MCP server (in <code className="rounded bg-[var(--surface-3)] px-1">mcp_server/</code> of the project) lets an assistant
          ask for today&apos;s model picks and the regime, describe and backtest strategies, save them here, and place paper orders after you agree.
          It runs on your computer and signs in with a token you create below.
        </p>
        <ol className="mt-4 space-y-1.5 text-small text-[var(--ink-secondary)]">
          <li>1. Create a token and copy it (it is shown once).</li>
          <li>2. Install the server: <code className="rounded bg-[var(--surface-3)] px-1">cd mcp_server && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt</code></li>
          <li>3. Paste the config into Claude Desktop → Settings → Developer → Edit config, fix the two paths, and restart it.</li>
        </ol>
      </SettingsCard>

      <SettingsCard className="mt-5 p-6">
        <h2 className="text-body-lg font-semibold">Create a token</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Token name" className={`${fieldClass} max-w-sm`} />
          <button onClick={create} disabled={!name.trim()} className="btn-glow px-5 py-2.5 text-body disabled:opacity-50"><Icon name="plus" size={16} /> Create token</button>
        </div>
        {error && <p className="mt-3 text-small text-[var(--down)]">{error}</p>}
        {fresh && (
          <div className="mt-5 rounded-[14px] border border-[rgb(245_158_11/0.4)] bg-[rgb(245_158_11/0.06)] p-4">
            <p className="text-small font-medium text-[var(--warning-ink)]">Copy it now: it will not be shown again.</p>
            <div className="mt-2 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-[8px] bg-[var(--surface-2)] px-3 py-2 text-small">{fresh}</code>
              <button onClick={() => copy(fresh, "token")} className="btn-ghost px-3 py-1.5 text-small"><Icon name="copy" size={14} /> {copied === "token" ? "Copied" : "Copy"}</button>
            </div>
            <div className="mt-4 flex items-center justify-between">
              <span className="text-small text-[var(--ink-secondary)]">Claude Desktop config</span>
              <button onClick={() => copy(config(fresh), "config")} className="btn-ghost px-3 py-1.5 text-small"><Icon name="copy" size={14} /> {copied === "config" ? "Copied" : "Copy config"}</button>
            </div>
            <pre className="mt-2 overflow-x-auto rounded-[10px] bg-[var(--surface-2)] p-3 text-caption leading-relaxed text-[var(--ink-secondary)]">{config(fresh)}</pre>
          </div>
        )}
      </SettingsCard>

      <SettingsCard className="mt-5 p-6">
        <h2 className="text-body-lg font-semibold">Active tokens</h2>
        {!list ? <Loading /> : list.length === 0 ? <p className="mt-2 text-small text-[var(--ink-muted)]">None yet.</p> : (
          <ul className="mt-3 divide-y divide-[var(--hairline)]">
            {list.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <div className="text-body font-medium">{t.name}</div>
                  <div className="text-caption text-[var(--ink-muted)]">
                    <code>{t.prefix}…</code> · created {t.created_at?.slice(0, 10)} · {t.uses} use{t.uses === 1 ? "" : "s"}
                    {t.last_used_at ? ` · last used ${t.last_used_at.slice(0, 10)}` : ""}
                  </div>
                </div>
                <button onClick={() => revoke(t.id)} className="rounded-full border border-[rgb(240_82_82/0.4)] px-3.5 py-1.5 text-small text-[var(--critical-ink)] hover:bg-[rgb(240_82_82/0.08)]">Revoke</button>
              </li>
            ))}
          </ul>
        )}
      </SettingsCard>
    </SettingsFrame>
  );
}

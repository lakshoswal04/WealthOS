"use client";

import type { ReactNode } from "react";
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { oiShort } from "@/lib/tfmt";
import type { OptionChain } from "@/lib/trade-api";

const AXIS = { tick: { fill: "var(--ink-muted)", fontSize: 11 }, tickLine: false, axisLine: false };
const TIP = { contentStyle: { background: "var(--surface-2)", border: "1px solid var(--hairline-strong)", borderRadius: 10, fontSize: 12 },
  labelStyle: { color: "var(--ink-secondary)" } };

function Frame({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className="rounded-[var(--radius-lg)] border border-[var(--hairline)] bg-[var(--surface-1)] p-5">
      <h3 className="text-body-lg font-semibold">{title}</h3>
      <p className="mt-1 text-small text-[var(--ink-muted)]">{note}</p>
      <div className="mt-4 h-64">{children}</div>
    </section>
  );
}

/** Open interest, dealer gamma and the volatility smile, strike by strike. */
export function SmartCharts({ chain }: { chain: OptionChain }) {
  const data = chain.rows.map((r) => ({
    strike: r.strike, callOI: r.ce.oi, putOI: r.pe.oi, callChg: r.ce.oi_change, putChg: r.pe.oi_change,
    gex: r.gex ?? 0, callIV: r.ce.iv || null, putIV: r.pe.iv || null,
  }));
  const spot = chain.spot;

  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Frame title="Open interest by strike" note="Calls and puts at each strike. The tallest bars are the OI walls traders watch as resistance and support.">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }} barGap={2}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="strike" {...AXIS} minTickGap={24} />
            <YAxis {...AXIS} width={48} tickFormatter={(v: number) => oiShort(v)} />
            <Tooltip {...TIP} formatter={(v: number) => oiShort(v)} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <ReferenceLine x={chain.atm_strike} stroke="var(--accent-bright)" strokeDasharray="3 3" label={{ value: "ATM", fill: "var(--accent-bright)", fontSize: 11, position: "top" }} />
            <Bar dataKey="callOI" name="Call OI" fill="var(--series-3)" radius={[4, 4, 0, 0]} />
            <Bar dataKey="putOI" name="Put OI" fill="var(--series-2)" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </Frame>

      <Frame title="Change in open interest today" note="Positive bars are new positions being written; negative bars are positions being closed.">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }} barGap={2}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="strike" {...AXIS} minTickGap={24} />
            <YAxis {...AXIS} width={48} tickFormatter={(v: number) => oiShort(v)} />
            <Tooltip {...TIP} formatter={(v: number) => oiShort(v)} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <ReferenceLine y={0} stroke="var(--axis)" />
            <Bar dataKey="callChg" name="Call OI change" fill="var(--series-3)" radius={[3, 3, 0, 0]} />
            <Bar dataKey="putChg" name="Put OI change" fill="var(--series-2)" radius={[3, 3, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </Frame>

      <Frame title="Estimated dealer gamma by strike" note={`${chain.gex_note ?? ""} Above the gamma flip, hedging tends to damp moves; below it, to add to them.`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="strike" {...AXIS} minTickGap={24} />
            <YAxis {...AXIS} width={64} tickFormatter={rupeesShort} />
            <Tooltip {...TIP} formatter={(v: number) => `${v < 0 ? "−" : ""}₹${oiShort(Math.abs(v))}`} />
            <ReferenceLine y={0} stroke="var(--axis)" />
            {chain.gamma_flip != null && (
              <ReferenceLine x={nearest(data.map((d) => d.strike), chain.gamma_flip)} stroke="var(--series-5)" strokeDasharray="4 3"
                label={{ value: `Flip ${Math.round(chain.gamma_flip)}`, fill: "var(--series-5)", fontSize: 11, position: "top" }} />
            )}
            <Bar dataKey="gex" name="Net GEX" radius={[3, 3, 0, 0]}>
              {data.map((d) => <Cell key={d.strike} fill={d.gex >= 0 ? "var(--series-2)" : "var(--series-3)"} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </Frame>

      <Frame title="Volatility smile" note={`Implied volatility at each strike. Spot is ${spot.toFixed(0)}; a steeper put side means the market pays more for downside protection.`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="strike" {...AXIS} minTickGap={24} />
            <YAxis {...AXIS} width={48} domain={["auto", "auto"]} tickFormatter={(v: number) => `${v.toFixed(1)}%`} />
            <Tooltip {...TIP} formatter={(v: number) => `${Number(v).toFixed(2)}%`} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <ReferenceLine x={chain.atm_strike} stroke="var(--accent-bright)" strokeDasharray="3 3" />
            <Line type="monotone" dataKey="callIV" name="Call IV" stroke="var(--series-3)" dot={false} strokeWidth={2} connectNulls />
            <Line type="monotone" dataKey="putIV" name="Put IV" stroke="var(--series-2)" dot={false} strokeWidth={2} connectNulls />
          </LineChart>
        </ResponsiveContainer>
      </Frame>
    </div>
  );
}

function nearest(values: number[], target: number) {
  return values.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a), values[0]);
}

/** Rupees short enough for an axis: "−₹2,000Cr", "₹85L". */
function rupeesShort(v: number) {
  const a = Math.abs(v), sign = v < 0 ? "−" : "";
  if (a >= 1e7) return `${sign}₹${Math.round(a / 1e7).toLocaleString("en-IN")}Cr`;
  if (a >= 1e5) return `${sign}₹${Math.round(a / 1e5)}L`;
  return `${sign}₹${Math.round(a).toLocaleString("en-IN")}`;
}

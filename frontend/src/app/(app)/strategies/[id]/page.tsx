"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { StrategyBuilder } from "@/components/strategy/builder";
import { TradeHead } from "@/components/trade/app-shell";
import { Loading } from "@/components/trade/primitives";
import { useApi } from "@/lib/auth";
import { strategies } from "@/lib/trade-api";

export default function StrategyPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading } = useApi(() => strategies.get(Number(id)), [id]);
  return (
    <div className="mx-auto max-w-[1300px]">
      <Link href="/strategies" className="text-small text-[var(--ink-muted)] hover:text-[var(--ink-primary)]">← My strategies</Link>
      {loading ? <Loading /> : !data ? (
        <div className="glass mt-6 rounded-[var(--radius-lg)] p-8 text-center">
          <h1 className="text-h3 font-semibold">Strategy not found</h1>
          <p className="mt-2 text-small text-[var(--ink-muted)]">{error ?? "It may have been deleted."}</p>
        </div>
      ) : (
        <>
          <div className="mt-3"><TradeHead title={data.name} lede={data.description ?? undefined} /></div>
          <StrategyBuilder key={data.id} saved={data} />
        </>
      )}
    </div>
  );
}

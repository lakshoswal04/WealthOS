"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { StrategyBuilder } from "@/components/strategy/builder";
import { TradeHead } from "@/components/trade/app-shell";
import { Loading } from "@/components/trade/primitives";

export default function NewStrategyPage() {
  return (
    <Suspense fallback={<Loading />}>
      <NewStrategy />
    </Suspense>
  );
}

function NewStrategy() {
  const params = useSearchParams();
  return (
    <div className="mx-auto max-w-[1300px]">
      <TradeHead title="Strategy *builder*"
        lede="Write a trading idea in plain words. WealthOS turns it into rules you can check and edit, tests them on real NSE prices with fees and slippage, and can run them for you on paper." />
      <StrategyBuilder initialPrompt={params.get("prompt")?.slice(0, 2000) ?? undefined} />
    </div>
  );
}

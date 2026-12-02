"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Flame } from "lucide-react";
import { formatEther } from "viem";
import { publicClient } from "@/lib/web3/client";
import { contracts } from "@/lib/web3/contracts";
import { addressUrl, COIN } from "@/lib/web3/chain";
import { stakesBuybackAbi } from "@/lib/web3/abis";
import { formatEth } from "@/lib/format";

interface Stats {
  held: number;
  spent: number;
  burned: number;
  live: boolean;
}

/** Live numbers from the buyback-and-burn contract. Renders nothing until it is deployed. */
export function BuybackStats() {
  const address = contracts.stakesBuyback;
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    if (!address || /^0x0+$/.test(address)) return;
    let stop = false;
    const load = async () => {
      try {
        const c = publicClient();
        const [held, spent, burned, token] = await Promise.all([
          c.getBalance({ address }),
          c.readContract({ address, abi: stakesBuybackAbi, functionName: "totalSpent" }),
          c.readContract({ address, abi: stakesBuybackAbi, functionName: "totalBurned" }),
          c.readContract({ address, abi: stakesBuybackAbi, functionName: "token" }),
        ]);
        if (!stop) {
          setStats({
            held: Number(formatEther(held)),
            spent: Number(formatEther(spent)),
            burned: Number(formatEther(burned)),
            live: !/^0x0+$/.test(token),
          });
        }
      } catch {
        /* keep the last numbers; a flaky RPC shouldn't blank the panel */
      }
    };
    load();
    const id = window.setInterval(load, 60_000);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [address]);

  if (!address || /^0x0+$/.test(address)) return null;
  const link = addressUrl(address);

  return (
    <div className="mt-6 w-full rounded-[12px] border border-line bg-panel-2/70 p-4 text-left">
      <div className="flex items-center justify-between gap-3">
        <span className="label flex items-center gap-2 text-gold">
          <Flame className="size-3.5" /> Buyback &amp; burn
        </span>
        {link && (
          <a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-fg">
            Contract <ExternalLink className="size-3" />
          </a>
        )}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Stat label="Waiting" value={stats ? formatEth(stats.held, 2) : "—"} unit={COIN} />
        <Stat label="Spent" value={stats ? formatEth(stats.spent, 2) : "—"} unit={COIN} />
        <Stat label="Burned" value={stats ? formatEth(stats.burned, 0) : "—"} unit="$STAKES" />
      </div>
      <p className="mt-3 text-[12px] leading-relaxed text-muted">
        {stats && !stats.live
          ? `Every fee lands here. Buybacks start once $STAKES trades on an Elysium DEX.`
          : `Every fee lands here and is spent buying $STAKES, which goes straight to the dead address.`}
      </p>
    </div>
  );
}

function Stat({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="min-w-0 rounded-[8px] bg-bg/40 px-2.5 py-2">
      <div className="text-[10.5px] uppercase tracking-[0.12em] text-muted">{label}</div>
      <div className="num mt-1 truncate text-[14px] font-semibold text-fg">{value}</div>
      {unit && <div className="text-[10.5px] text-muted">{unit}</div>}
    </div>
  );
}

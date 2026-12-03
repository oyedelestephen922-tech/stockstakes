"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  Gift,
  LoaderCircle,
  Wallet,
} from "lucide-react";
import { formatUnits, getAddress } from "viem";
import { Panel } from "@/components/ui/Panel";
import { Button } from "@/components/ui/Button";
import { useWallet } from "@/providers/wallet-provider";
import { publicClient } from "@/lib/web3/client";
import { contracts } from "@/lib/web3/contracts";
import { addressUrl, txUrl } from "@/lib/web3/chain";
import { stakesAirdropAbi } from "@/lib/web3/abis";
import { claimAirdrop } from "@/lib/web3/staking";
import type { TxResult } from "@/lib/web3/types";

interface CampaignSummary {
  name: string;
  campaignId: number;
  deadline: number;
  total: string;
  recipients: number;
}
interface Allocation {
  campaign: CampaignSummary;
  index: number;
  amount: bigint;
  proof: `0x${string}`[];
  claimed: boolean;
}

const fmt = (wei: bigint | string) =>
  Number(formatUnits(BigInt(wei), 18)).toLocaleString("en-US", {
    maximumFractionDigits: 2,
  });
const live = (a: string | null | undefined): a is `0x${string}` =>
  !!a && !/^0x0+$/.test(a);

/** Lists the $STAKES airdrops published in /public/airdrop and lets the connected wallet claim. */
export function AirdropClaim() {
  const wallet = useWallet();
  const address =
    wallet.session?.kind === "injected" ? wallet.session.address : null;
  const [campaigns, setCampaigns] = useState<CampaignSummary[] | null>(null);
  const [mine, setMine] = useState<Allocation[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<TxResult | null>(null);

  useEffect(() => {
    fetch("/airdrop/index.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : []))
      .then((list: CampaignSummary[]) =>
        setCampaigns(Array.isArray(list) ? list : []),
      )
      .catch(() => setCampaigns([]));
  }, []);

  const load = useCallback(async () => {
    if (!address || !campaigns || !live(contracts.stakesAirdrop))
      return setMine(null);
    const me = address.toLowerCase();
    const found: Allocation[] = [];
    for (const c of campaigns) {
      try {
        const j = await fetch(`/airdrop/${c.name}.json`, {
          cache: "no-store",
        }).then((r) => r.json());
        const entry = j.claims?.[me];
        if (!entry) continue;
        const claimed = await publicClient().readContract({
          address: contracts.stakesAirdrop,
          abi: stakesAirdropAbi,
          functionName: "isClaimed",
          args: [BigInt(c.campaignId), BigInt(entry.index)],
        });
        found.push({
          campaign: c,
          index: entry.index,
          amount: BigInt(entry.amount),
          proof: entry.proof,
          claimed,
        });
      } catch {
        /* one broken list shouldn't hide the others */
      }
    }
    setMine(found);
  }, [address, campaigns]);

  useEffect(() => {
    load();
  }, [load]);

  const claim = async (a: Allocation) => {
    if (!wallet.provider || !address) return;
    setBusy(a.campaign.name);
    setResult(null);
    const r = await claimAirdrop(
      { provider: wallet.provider, address },
      {
        campaignId: a.campaign.campaignId,
        index: a.index,
        account: getAddress(address),
        amount: a.amount,
        proof: a.proof,
      },
    );
    setResult(r);
    setBusy(null);
    if (r.status === "confirmed") load();
  };

  const now = Date.now() / 1000;
  const open = (campaigns ?? []).filter((c) => c.deadline > now);

  return (
    <div className="mt-10 space-y-4">
      {campaigns === null ? (
        <Panel className="px-6 py-8 text-[15px] text-muted">
          Loading airdrops…
        </Panel>
      ) : campaigns.length === 0 ? (
        <Panel className="px-6 py-10 text-center">
          <Gift className="mx-auto size-8 text-gold" />
          <p className="mt-4 text-[18px] font-semibold">
            No airdrop is open yet
          </p>
          <p className="mx-auto mt-2 max-w-md text-[14.5px] leading-relaxed text-muted">
            When one goes live it will be announced by @ElyStakes and appear
            here. Nobody will ever DM you a claim link.
          </p>
        </Panel>
      ) : (
        <>
          {open.map((c) => (
            <Panel key={c.name} className="px-6 py-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="label text-gold">Airdrop #{c.campaignId}</div>
                  <div className="mt-1 text-[18px] font-semibold capitalize">
                    {c.name.replace(/-/g, " ")}
                  </div>
                </div>
                <div className="num text-[13.5px] text-muted sm:text-right">
                  {fmt(c.total)} $STAKES ·{" "}
                  {c.recipients.toLocaleString("en-US")} wallets
                  <br />
                  Claim by{" "}
                  {new Date(c.deadline * 1000)
                    .toUTCString()
                    .replace(/:\d\d GMT$/, " UTC")}
                </div>
              </div>
            </Panel>
          ))}

          <Panel className="px-6 py-6">
            {!address ? (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-[15px] text-fg-soft">
                  Connect your wallet to see what you can claim.
                </p>
                <Button onClick={wallet.openConnect}>
                  <Wallet className="size-4" /> Connect wallet
                </Button>
              </div>
            ) : mine === null ? (
              <p className="flex items-center gap-2 text-[15px] text-muted">
                <LoaderCircle className="size-4 animate-spin" /> Checking your
                wallet…
              </p>
            ) : mine.length === 0 ? (
              <p className="text-[15px] text-muted">
                This wallet isn&apos;t on any airdrop list.
              </p>
            ) : (
              <ul className="divide-y divide-line">
                {mine.map((a) => {
                  const ended = a.campaign.deadline <= now;
                  return (
                    <li
                      key={a.campaign.name}
                      className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0 last:pb-0"
                    >
                      <div>
                        <div className="text-[13px] capitalize text-muted">
                          {a.campaign.name.replace(/-/g, " ")}
                        </div>
                        <div className="num mt-1 text-[24px] font-semibold">
                          {fmt(a.amount)} $STAKES
                        </div>
                      </div>
                      {a.claimed ? (
                        <span className="inline-flex items-center gap-1.5 text-[14px] text-accent">
                          <CheckCircle2 className="size-4" /> Claimed
                        </span>
                      ) : ended ? (
                        <span className="text-[14px] text-muted">
                          Claim window closed
                        </span>
                      ) : (
                        <Button
                          onClick={() => claim(a)}
                          disabled={busy !== null}
                        >
                          {busy === a.campaign.name ? (
                            <LoaderCircle className="size-4 animate-spin" />
                          ) : (
                            <Gift className="size-4" />
                          )}
                          Claim
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {result && (
              <p
                className={`mt-4 text-[13.5px] ${result.status === "confirmed" ? "text-accent" : "text-gold"}`}
              >
                {result.status === "confirmed"
                  ? "Claimed! The $STAKES are in your wallet. "
                  : "reason" in result
                    ? `${result.reason} `
                    : ""}
                {"hash" in result && result.hash && txUrl(result.hash) && (
                  <a
                    href={txUrl(result.hash)!}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
                  >
                    View transaction <ExternalLink className="size-3" />
                  </a>
                )}
              </p>
            )}
          </Panel>
        </>
      )}

      {live(contracts.stakesAirdrop) && addressUrl(contracts.stakesAirdrop) && (
        <p className="text-[13px] text-muted">
          Airdrop contract:{" "}
          <a
            href={addressUrl(contracts.stakesAirdrop)!}
            target="_blank"
            rel="noreferrer"
            className="num break-all text-fg-soft hover:text-fg"
          >
            {contracts.stakesAirdrop}
          </a>
        </p>
      )}
    </div>
  );
}

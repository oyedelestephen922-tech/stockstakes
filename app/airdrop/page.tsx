import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AirdropClaim } from "@/components/airdrop/AirdropClaim";

export const metadata: Metadata = {
  title: "$STAKES Airdrop",
  description: "Check whether your wallet can claim a $STAKES airdrop from ElyStakes, and claim it on Elysium.",
};

export default function AirdropPage() {
  return (
    <div className="relative">
      <div className="bg-terminal-grid pointer-events-none absolute inset-x-0 top-0 h-80 [mask-image:linear-gradient(black,transparent)]" />
      <article className="relative mx-auto max-w-3xl px-4 pb-24 pt-12 sm:px-6 md:pt-20">
        <Link href="/" className="inline-flex items-center gap-1.5 text-[13px] text-muted transition-colors hover:text-fg">
          <ArrowLeft className="size-3.5" /> Back to ElyStakes
        </Link>
        <div className="label mt-10 flex items-center gap-3">
          <span className="h-px w-8 bg-accent" />
          Airdrop
        </div>
        <h1 className="mt-4 text-[40px] font-semibold leading-[1] tracking-[-0.04em] sm:text-[56px]">$STAKES airdrop</h1>
        <p className="mt-6 text-[17px] leading-relaxed text-fg-soft">
          Rewards for ElyStakes players and $STAKES holders. Each airdrop is a published list fixed on-chain: connect your
          wallet, and if you&apos;re on it, claim with one transaction. You only pay gas.
        </p>
        <AirdropClaim />
      </article>
    </div>
  );
}

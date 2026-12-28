import type { TokenInfo } from "@/lib/types";

/**
 * $STAKES token info.
 * `contractAddress` stays null until the token is deployed. The UI shows
 * "CA Coming Soon" wherever it is null — never put a placeholder address here.
 */
export const token: TokenInfo = {
  symbol: "$STAKES",
  name: "StakeInks",
  contractAddress: "0x9E572437DaD312dE89313eAb92eB53aaD68430C8",
  chain: "Ink",
  description: "$STAKES is the native token of StakeInks. 100% of protocol fees buy it back and burn it.",
};

export const tokenPillars = [
  {
    title: "Ecosystem",
    body: "The native asset of StakeInks, tied to the platform as it grows.",
  },
  {
    title: "Buyback & burn",
    body: "Every fee is spent buying $STAKES on-chain and sending it to the dead address. Fixed in the contracts.",
  },
  {
    title: "Transparency",
    body: "The official contract address is published here and on @ElyStakes. Nowhere else.",
  },
] as const;

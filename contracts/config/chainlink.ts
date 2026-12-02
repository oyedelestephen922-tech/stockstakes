/**
 * Chainlink price feeds used by StakesOracle to sanity-check the keeper's prices,
 * keyed by chain ID, then by market symbol.
 *
 * Elysium (99901) has no Chainlink stock feeds yet, so none are attached and the
 * oracle relies on its challenge window (the guardian can void a bad price).
 * Add addresses here when feeds appear; the deploy script checks each one on-chain
 * (code + description) before using it.
 */
export const chainlinkFeeds: Record<number, Record<string, `0x${string}`>> = {
  99901: {},
};

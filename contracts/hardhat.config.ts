import hardhatToolboxViemPlugin from "@nomicfoundation/hardhat-toolbox-viem";
import { configVariable, defineConfig } from "hardhat/config";

// Load contracts/.env if present (Node ≥ 20.12). Hardhat's configVariable() reads process.env.
try {
  process.loadEnvFile(new URL("./.env", import.meta.url));
} catch {
  // no .env — fine for tests
}

// Ink (Kraken's OP Stack L2 on Ethereum). Gas is ETH.
// The public RPC is shared and rate-limited; for the deploy, an Alchemy URL in INK_RPC_URL is more reliable.
const MAINNET_RPC = process.env.INK_RPC_URL || "https://rpc-gel.inkonchain.com";
const MAINNET_EXPLORER = process.env.INK_EXPLORER_URL || "https://explorer.inkonchain.com";
const MAINNET_VERIFY_API = process.env.INK_VERIFY_API_URL || "https://explorer.inkonchain.com/api";
const TESTNET_RPC = process.env.INK_SEPOLIA_RPC_URL || "https://rpc-gel-sepolia.inkonchain.com";
const TESTNET_EXPLORER = "https://explorer-sepolia.inkonchain.com";

export default defineConfig({
  plugins: [hardhatToolboxViemPlugin],
  solidity: {
    profiles: {
      default: { version: "0.8.34", settings: { evmVersion: "cancun" } },
      production: {
        version: "0.8.34",
        settings: { evmVersion: "cancun", optimizer: { enabled: true, runs: 200 } },
      },
    },
  },
  test: {
    solidity: {
      fuzz: { runs: 512 },
      invariant: { runs: 128, depth: 60, failOnRevert: false },
    },
  },
  chainDescriptors: {
    57073: {
      name: "Ink",
      chainType: "generic",
      blockExplorers: {
        blockscout: { name: "Ink Explorer", url: MAINNET_EXPLORER, apiUrl: MAINNET_VERIFY_API },
      },
    },
    763373: {
      name: "Ink Sepolia",
      chainType: "generic",
      blockExplorers: {
        blockscout: { name: "Ink Sepolia Explorer", url: TESTNET_EXPLORER, apiUrl: `${TESTNET_EXPLORER}/api` },
      },
    },
  },
  networks: {
    // A node started with `npx hardhat node` — used to rehearse the full deploy locally.
    localhost: {
      type: "http",
      chainType: "generic",
      url: "http://127.0.0.1:8545",
    },
    ink: {
      type: "http",
      chainType: "generic",
      url: MAINNET_RPC,
      accounts: [configVariable("DEPLOYER_PRIVATE_KEY")],
    },
    inkSepolia: {
      type: "http",
      chainType: "generic",
      url: TESTNET_RPC,
      accounts: [configVariable("DEPLOYER_PRIVATE_KEY")],
    },
  },
});

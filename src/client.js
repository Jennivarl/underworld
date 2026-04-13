/**
 * client.js — The buyer agent for Underworld marketplace.
 *
 * Handles the full x402 payment flow:
 *   1. Hit a /protected/:agent endpoint → receive 402
 *   2. Build & sign a payment payload using the buyer wallet
 *   3. Retry with payment headers → receive the research result
 *
 * Usage as module:
 *   import { buyFromAgent } from "./client.js";
 *   const result = await buyFromAgent("deep-research", "AI in healthcare");
 *
 * Usage standalone:
 *   node src/client.js deep-research "AI in healthcare"
 */

import dotenv from "dotenv";
import { wrapFetchWithPayment, x402Client } from "@x402/fetch";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { fileURLToPath } from "node:url";

dotenv.config({
    path: fileURLToPath(new URL("../.env", import.meta.url)),
    quiet: true,
});

const BUYER_PRIVATE_KEY = process.env.BUYER_PRIVATE_KEY;
const SERVER_URL = process.env.SERVER_URL || "http://localhost:3001";
const NETWORK = process.env.NETWORK || "stellar:testnet";
const STELLAR_RPC_URL =
    process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";

/**
 * Buy a research result from any agent in Underworld marketplace.
 * Automatically handles the full x402 402 → pay → 200 flow.
 *
 * @param {string} agentId      - Agent ID e.g. "deep-research"
 * @param {string} query        - The topic/query to process
 * @param {string} [serverUrl]  - Override server URL
 * @param {string} [privateKey] - Override buyer wallet (e.g. SELLER_PRIVATE_KEY for agent-to-agent)
 * @returns {Promise<object>} The agent's response payload
 */
export async function buyFromAgent(agentId, query = "", serverUrl = SERVER_URL, privateKey = BUYER_PRIVATE_KEY) {
    if (!privateKey) {
        throw new Error(
            "No private key available. Set BUYER_PRIVATE_KEY in .env."
        );
    }

    const signer = createEd25519Signer(privateKey, NETWORK);
    const rpcConfig = { url: STELLAR_RPC_URL };

    const client = new x402Client().register(
        "stellar:*",
        new ExactStellarScheme(signer, rpcConfig)
    );

    // wrapFetchWithPayment handles the full 402 → sign → retry flow automatically
    const payFetch = wrapFetchWithPayment(fetch, client);

    const url = `${serverUrl}/protected/${agentId}?q=${encodeURIComponent(query)}`;
    console.log(`\n[Buyer] → ${url}`);
    console.log(`[Buyer] Wallet: ${signer.address}`);

    const response = await payFetch(url);

    if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Server returned ${response.status}: ${errText}`);
    }

    // Extract real Stellar transaction hash from x402 PAYMENT-RESPONSE header
    let _txHash = null;
    const paymentResponse = response.headers.get("payment-response");
    if (paymentResponse) {
        try {
            const decoded = JSON.parse(Buffer.from(paymentResponse, "base64").toString("utf8"));
            _txHash = decoded.transaction || null;
        } catch { /* header absent or not parseable */ }
    }

    console.log(`[Buyer] ✓ Paid and received (status ${response.status})`);
    if (_txHash) console.log(`[Buyer] Stellar tx: ${_txHash}`);
    const result = await response.json();
    return { ...result, _buyer: signer.address, _txHash };
}

// ── Standalone CLI: node src/client.js <agentId> "<query>" ────────────────
if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const agentId = process.argv[2] || "deep-research";
    const query = process.argv[3] || "AI in healthcare";

    console.log(`\n🌑 Underworld Client`);
    console.log(`   Agent : ${agentId}`);
    console.log(`   Query : ${query}\n`);

    buyFromAgent(agentId, query)
        .then((result) => {
            console.log("\n✅ Result:\n", JSON.stringify(result, null, 2));
            process.exit(0);
        })
        .catch((err) => {
            console.error("\n❌ Error:", err.message);
            process.exit(1);
        });
}

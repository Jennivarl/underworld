/**
 * setup-trustline.js
 * One-time script: adds a USDC trustline to any Stellar testnet account.
 *
 * Usage:
 *   node setup-trustline.js <SECRET_KEY>
 *
 * Example:
 *   node setup-trustline.js SC6RKOIEE3LZ5AECIYNY7GRZXS4ZUKSMQZAAMQ4GNOTUQFFUR4IVY3IR
 */

import {
    Horizon,
    Keypair,
    Asset,
    TransactionBuilder,
    Operation,
    BASE_FEE,
    Networks,
} from "@stellar/stellar-sdk";

const HORIZON_URL = "https://horizon-testnet.stellar.org";
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

const secretKey = process.argv[2];
if (!secretKey) {
    console.error("Usage: node setup-trustline.js <SECRET_KEY>");
    process.exit(1);
}

const keypair = Keypair.fromSecret(secretKey);
const server = new Horizon.Server(HORIZON_URL);
const USDC = new Asset("USDC", USDC_ISSUER);

console.log(`Account : ${keypair.publicKey()}`);

// Fund with testnet XLM via Friendbot first
console.log("Funding with testnet XLM via Friendbot...");
const friendbotRes = await fetch(
    `https://friendbot.stellar.org?addr=${keypair.publicKey()}`
);
const friendbotJson = await friendbotRes.json();
if (!friendbotRes.ok && !friendbotJson.title?.includes("createAccountAlreadyExist")) {
    console.error("Friendbot error:", friendbotJson);
    process.exit(1);
}
console.log("✅ XLM funded!");

console.log("Adding USDC trustline...");
const account = await server.loadAccount(keypair.publicKey());

const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
})
    .addOperation(Operation.changeTrust({ asset: USDC }))
    .setTimeout(30)
    .build();

tx.sign(keypair);

const result = await server.submitTransaction(tx);
console.log(`✅ Trustline added! Tx hash: ${result.hash}`);
console.log(`\nNow go to https://faucet.circle.com, select Stellar Testnet,`);
console.log(`and paste: ${keypair.publicKey()}`);

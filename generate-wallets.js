/**
 * generate-wallets.js
 * Generates two fresh Stellar keypairs (seller + buyer) and prints them.
 * Run once, save the output somewhere safe.
 */
import { Keypair } from "@stellar/stellar-sdk";

const seller = Keypair.random();
const buyer = Keypair.random();

console.log("===========================================");
console.log("  SELLER WALLET (receives USDC payments)");
console.log("===========================================");
console.log("Public key :", seller.publicKey());
console.log("Secret key :", seller.secret());
console.log();
console.log("===========================================");
console.log("  BUYER WALLET (auto-pays for research)");
console.log("===========================================");
console.log("Public key :", buyer.publicKey());
console.log("Secret key :", buyer.secret());
console.log();
console.log("SAVE THESE KEYS — you will not see them again.");

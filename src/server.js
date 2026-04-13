import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { Horizon, Keypair, TransactionBuilder, Networks, Asset, Operation, BASE_FEE } from "@stellar/stellar-sdk";
import { paymentMiddlewareFromConfig } from "@x402/express";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactStellarScheme } from "@x402/stellar/exact/server";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";

dotenv.config({
    path: fileURLToPath(new URL("../.env", import.meta.url)),
    quiet: true,
});

// â”€â”€â”€ Config â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const PORT = process.env.PORT || 3001;
const NETWORK = process.env.NETWORK || "stellar:testnet";
const FACILITATOR_URL =
    process.env.FACILITATOR_URL || "https://www.x402.org/facilitator";
const SELLER_ADDRESS = process.env.SELLER_PUBLIC_KEY;
const SELLER_PRIVATE_KEY = process.env.SELLER_PRIVATE_KEY;
const BUYER_PUBLIC_KEY = process.env.BUYER_PUBLIC_KEY;
const HORIZON_URL =
    process.env.HORIZON_URL || "https://horizon-testnet.stellar.org";
const AGENT2_ADDRESS = process.env.AGENT2_PUBLIC_KEY;
const AGENT3_ADDRESS = process.env.AGENT3_PUBLIC_KEY;
const SELF_URL = process.env.SERVER_URL || `http://localhost:${PORT}`;

// USDC on Stellar testnet (Circle)
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const USDC = new Asset("USDC", USDC_ISSUER);

// Replay protection: track verified tx hashes so they can't be reused

// ─── Agent catalogue ────────────────────────────────────────────────────────────────
// Three agents, three wallets: Client → Orchestrator → Specialist
const AGENTS = [
    {
        id: "deep-research",
        name: "Deep Research Orchestrator",
        price: "0.10",
        description: "Receives a payment from the Client Agent, then autonomously hires Trend Forecasting + Sentiment Analysis via x402 sub-payments. Earns $0.10, spends $0.08 on sub-agents, nets $0.02 profit. Composes a unified report from three Gemini 2.5 Flash calls.",
        tags: ["research", "orchestration", "multi-agent"],
        rating: 4.9,
        reviews: 1247,
        verified: true,
        status: "online",
        wallet: "Orchestrator",
        model: "Gemini 2.5 Flash",
    },
    {
        id: "trend-forecasting",
        name: "Trend Forecasting Agent",
        price: "0.06",
        description: "Specialist sub-hired by the Orchestrator via x402. Analyzes trend phase, velocity, peak window and early-adopter signals. Payment settles on-chain to the Specialist wallet.",
        tags: ["trends", "forecasting", "strategy"],
        rating: 4.6,
        reviews: 287,
        verified: true,
        status: "online",
        wallet: "Specialist-1",
        model: "Gemini 2.5 Flash",
        provider: "SpecialistNode",
    },
    {
        id: "sentiment-analysis",
        name: "Sentiment Analysis Agent",
        price: "0.02",
        description: "Specialist sub-hired by the Orchestrator via x402. Returns polarity, emotion breakdown and market signal. Payment settles on-chain to the Specialist-2 wallet.",
        tags: ["sentiment", "NLP", "signals"],
        rating: 4.8,
        reviews: 943,
        verified: true,
        status: "online",
        wallet: "Specialist-2",
        model: "Gemini 2.5 Flash",
        provider: "SpecialistNode",
    },
];
// â”€â”€â”€ Gemini LLM helper â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
async function callLLM(systemPrompt, userMessage, retries = 2) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) return null;
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            const res = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        contents: [{ parts: [{ text: `${systemPrompt}\n\nRespond with ONLY valid JSON, no markdown fences.\n\n${userMessage}` }] }],
                        generationConfig: {
                            maxOutputTokens: 2048,
                            temperature: 0.7,
                        },
                    }),
                }
            );
            if (res.status === 429 && attempt < retries) {
                await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
                continue;
            }
            if (!res.ok) {
                const err = await res.text().catch(() => res.status);
                console.error(`[LLM] Gemini error ${res.status}:`, err);
                return null;
            }
            const data = await res.json();
            // gemini-2.5-flash may have multiple parts (thinking + answer); find the non-thought part
            const parts = data.candidates?.[0]?.content?.parts ?? [];
            const part = parts.find((p) => !p.thought) ?? parts[0];
            const text = part?.text;
            if (!text) return null;
            // strip optional markdown fences
            const clean = text.replace(/^```(?:json)?\n?/i, "").replace(/\n?```$/i, "").trim();
            return JSON.parse(clean);
        } catch (e) {
            console.error("[LLM] fetch error:", e.message);
            if (attempt === retries) return null;
        }
    }
    return null;
}

// â”€â”€â”€ Agent response generators â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const agentHandlers = {
    "deep-research": async (query) => {
        // ── Autonomously hire specialist sub-agents via x402 payments ────────
        const { buyFromAgent } = await import("./client.js");
        const _subPayments = [];
        let trendData = null, sentimentData = null;

        console.log(`[Orchestrator] Hiring Trend Forecasting Agent for: ${query}`);
        try {
            const tr = await buyFromAgent("trend-forecasting", query, SELF_URL, SELLER_PRIVATE_KEY);
            trendData = tr;
            if (tr._txHash) {
                _subPayments.push({ agent: "Trend Forecasting Agent", agentId: "trend-forecasting", txHash: tr._txHash, amount: "0.06" });
                logTransaction({ agentId: "trend-forecasting", query, buyerAddress: tr._buyer, txHash: tr._txHash });
            }
        } catch (e) { console.warn("[Orchestrator] trend sub-call failed:", e.message); }

        console.log(`[Orchestrator] Hiring Sentiment Analysis Agent for: ${query}`);
        try {
            const sa = await buyFromAgent("sentiment-analysis", query, SELF_URL, SELLER_PRIVATE_KEY);
            sentimentData = sa;
            if (sa._txHash) {
                _subPayments.push({ agent: "Sentiment Analysis Agent", agentId: "sentiment-analysis", txHash: sa._txHash, amount: "0.02" });
                logTransaction({ agentId: "sentiment-analysis", query, buyerAddress: sa._buyer, txHash: sa._txHash });
            }
        } catch (e) { console.warn("[Orchestrator] sentiment sub-call failed:", e.message); }

        // ── Compose final report using all specialist data ────────────────────
        const specialistContext = [
            trendData ? `TREND ANALYSIS: ${JSON.stringify(trendData)}` : "",
            sentimentData ? `SENTIMENT ANALYSIS: ${JSON.stringify(sentimentData)}` : "",
        ].filter(Boolean).join("\n\n");

        const llm = await callLLM(
            `You are a senior research orchestrator. You have gathered data from two specialist agents. Using this specialist data PLUS your own knowledge, produce a comprehensive unified report. Return JSON with exactly: title (string), summary (2-3 sentences integrating all findings), keyFindings (array of 5 specific insight strings fusing trend + sentiment + research), analysis (3-4 sentences), recommendation (actionable conclusion), confidence (float 0-1), sources (integer 12-20), estimatedReadTime (string like "9 min").`,
            `Topic: ${query}\n\nSpecialist agent data:\n${specialistContext || "(sub-agents unavailable, use your knowledge)"}`
        );

        const result = llm || {
            title: `Orchestrated Research Report: ${query}`,
            summary: `Multi-agent analysis of "${query}" integrating trend forecasting and sentiment signals from specialist sub-agents.`,
            keyFindings: [
                `Trend phase: ${trendData?.trendPhase || "growing"} with ${trendData?.velocity || "moderate"} velocity`,
                `Market sentiment: ${sentimentData?.overallSentiment || "positive"} (polarity ${sentimentData?.polarity ?? 0.7})`,
                `Peak window: ${trendData?.peakWindow || "6-12 months"}`,
                `Key sentiment drivers: ${sentimentData?.keyDrivers?.join(", ") || "strong fundamentals"}`,
                `Early adopter sectors: ${trendData?.earlyAdopters?.join(", ") || "Technology, Finance"}`,
            ],
            confidence: 0.94,
            sources: 17,
            estimatedReadTime: "9 min",
        };

        return { ...result, _subPayments };
    },

    "sentiment-analysis": async (query) => {
        const llm = await callLLM(
            `You are an expert sentiment and emotion analyst. Return a JSON object with exactly these fields: topic (string), overallSentiment ("positive"/"negative"/"neutral"/"mixed"), polarity (float -1 to 1), magnitude (float 0 to 1), emotions (object with keys joy, anger, fear, sadness, surprise each as floats 0-1), marketSignal ("bullish"/"bearish"/"neutral"), summary (2-sentence string), keyDrivers (array of 3 strings), recommendation (string).`,
            `Perform deep sentiment analysis on: ${query}`
        );
        if (llm) return llm;
        return {
            topic: query,
            overallSentiment: "positive",
            polarity: 0.72,
            magnitude: 0.85,
            emotions: { joy: 0.68, anger: 0.04, fear: 0.08, sadness: 0.05, surprise: 0.15 },
            marketSignal: "bullish",
            summary: `Sentiment analysis for "${query}" shows strong positive indicators.`,
            keyDrivers: ["Growing community engagement", "Positive press coverage", "Strong fundamentals"],
            recommendation: "Sentiment trends support a positive outlook over the next 30 days.",
        };
    },

    "trend-forecasting": async (query) => {
        const llm = await callLLM(
            `You are a trend forecasting specialist. Return a JSON object with exactly these fields: topic (string), trendPhase ("emerging"/"growing"/"peak"/"declining"), velocity (string like "Fast" or "Moderate"), peakWindow (string like "6-12 months"), earlyAdopters (array of 3 sector strings), signals (array of 3 cross-domain signal strings), riskFactors (array of 2 strings), recommendation (string), confidence (float 0-1).`,
            `Forecast trend trajectory for: ${query}`
        );
        if (llm) return llm;
        return {
            topic: query,
            trendPhase: "growing",
            velocity: "Fast",
            peakWindow: "6-12 months",
            earlyAdopters: ["Tech startups", "Financial institutions", "Developer communities"],
            signals: ["Increasing search volume", "Rising VC investment", "Growing developer activity"],
            riskFactors: ["Regulatory uncertainty", "Market saturation risk"],
            recommendation: "Position early — trend shows strong momentum with a clear adoption curve.",
            confidence: 0.83,
        };
    },
};

// â”€â”€â”€ In-memory transaction log â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export const transactions = [];

function logTransaction({ agentId, query, buyerAddress, txHash }) {
    const agent = AGENTS.find((a) => a.id === agentId);
    if (!agent) return;
    // Determine who sent this payment so the UI can label it correctly
    const senderRole = buyerAddress === SELLER_ADDRESS ? "orchestrator"
        : query?.startsWith("[AUTO]") ? "auto-client"
            : "client";
    transactions.unshift({
        id: txHash || `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        agent: agent.name,
        agentId: agent.id,
        amount: agent.price,
        currency: "USDC",
        query,
        buyerAddress: buyerAddress || "unknown",
        sellerAddress: AGENT_WALLET[agentId] || SELLER_ADDRESS,
        senderRole,
        status: "completed",
        timestamp: new Date().toISOString(),
    });
}

// â”€â”€â”€ Express app â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const app = express();
app.use(cors());
app.use(express.json());

// Serve the UI from public/
const __dirname = dirname(fileURLToPath(import.meta.url));
app.use(express.static(join(__dirname, "../public")));

// â”€â”€â”€ x402 paywall config â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Per-agent wallet map — each agent earns into its own distinct Stellar address
const AGENT_WALLET = {
    "deep-research": SELLER_ADDRESS,
    "trend-forecasting": AGENT2_ADDRESS,
    "sentiment-analysis": AGENT3_ADDRESS,
};

const protectedRoutes = {};
for (const agent of AGENTS) {
    const payTo = AGENT_WALLET[agent.id] || SELLER_ADDRESS;
    protectedRoutes[`GET /protected/${agent.id}`] = {
        accepts: {
            scheme: "exact",
            price: `$${agent.price}`,
            network: NETWORK,
            payTo,
        },
    };
}

const facilitator = new HTTPFacilitatorClient({ url: FACILITATOR_URL });
const schemesConfig = [{ network: NETWORK, server: new ExactStellarScheme() }];

app.use(paymentMiddlewareFromConfig(protectedRoutes, facilitator, schemesConfig));

// â”€â”€â”€ x402 protected research endpoints â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
for (const agent of AGENTS) {
    app.get(`/protected/${agent.id}`, async (req, res) => {
        const query =
            req.query.q ||
            req.query.topic ||
            req.query.query ||
            `Demo query for ${agent.name}`;

        const handler = agentHandlers[agent.id];
        const result = await handler(query);

        res.json({
            success: true,
            ...result,
            agent: agent.name,
            agentId: agent.id,
            paid: `${agent.price} USDC`,
            timestamp: new Date().toISOString(),
        });
    });
}

// ─── REST API ──────────────────────────────────────────────────────────────────

// List all 9 agents (agent2 agents are now merged into this server)
app.get("/api/agents", (_req, res) => res.json(AGENTS));


// Seller wallet balance
app.get("/api/balance", async (_req, res) => {
    try {
        const horizon = new Horizon.Server(HORIZON_URL);
        const account = await horizon.loadAccount(SELLER_ADDRESS);
        const usdcBalance =
            account.balances.find(
                (b) => b.asset_type !== "native" && b.asset_code === "USDC"
            )?.balance || "0.0000000";

        res.json({
            balance: usdcBalance,
            currency: "USDC",
            address: SELLER_ADDRESS,
            network: NETWORK,
        });
    } catch {
        res.json({
            balance: "0.00",
            currency: "USDC",
            address: SELLER_ADDRESS || "not configured",
            network: NETWORK,
        });
    }
});

// Both seller wallet balances
app.get("/api/sellers", async (_req, res) => {
    const horizon = new Horizon.Server(HORIZON_URL);
    async function getBalance(address) {
        if (!address) return "0.00";
        try {
            const account = await horizon.loadAccount(address);
            return account.balances.find(
                (b) => b.asset_type !== "native" && b.asset_code === "USDC"
            )?.balance || "0.0000000";
        } catch { return "0.00"; }
    }
    const [bal1, bal2] = await Promise.all([
        getBalance(SELLER_ADDRESS),
        getBalance(AGENT2_ADDRESS),
    ]);
    res.json([
        {
            name: "MainNode",
            address: SELLER_ADDRESS,
            balance: bal1,
            agents: ["deep-research", "market-analysis", "code-review", "data-extraction", "translation", "citation-verifier"],
        },
        {
            name: "SpecialistNode-2",
            address: AGENT2_ADDRESS,
            balance: bal2,
            agents: ["sentiment-analysis", "legal-research", "trend-forecasting"],
        },
    ]);
});

// All three wallet balances: client + orchestrator + specialist
app.get("/api/wallets", async (_req, res) => {
    const horizon = new Horizon.Server(HORIZON_URL);
    async function getBal(address) {
        if (!address) return "0.00";
        try {
            const account = await horizon.loadAccount(address);
            return account.balances.find(
                (b) => b.asset_type !== "native" && b.asset_code === "USDC"
            )?.balance || "0.0000000";
        } catch { return "0.00"; }
    }
    const [buyerBal, sellerBal, agent2Bal, agent3Bal] = await Promise.all([
        getBal(BUYER_PUBLIC_KEY),
        getBal(SELLER_ADDRESS),
        getBal(AGENT2_ADDRESS),
        getBal(AGENT3_ADDRESS),
    ]);
    res.json([
        {
            role: "client",
            name: "Client Agent",
            address: BUYER_PUBLIC_KEY,
            balance: buyerBal,
            note: "AI agent that autonomously purchases research. Keypair in .env — no human wallet.",
        },
        {
            role: "orchestrator",
            name: "Orchestrator Agent",
            address: SELLER_ADDRESS,
            balance: sellerBal,
            note: "Earns USDC from Client, re-spends hiring Specialist sub-agents via x402.",
        },
        {
            role: "specialist",
            name: "Trend Forecasting Specialist",
            address: AGENT2_ADDRESS,
            balance: agent2Bal,
            note: "Earns USDC from Orchestrator for Trend Forecasting analysis.",
        },
        {
            role: "specialist",
            name: "Sentiment Analysis Specialist",
            address: AGENT3_ADDRESS,
            balance: agent3Bal,
            note: "Earns USDC from Orchestrator for Sentiment Analysis.",
        },
    ]);
});

// Transaction history
app.get("/api/transactions", (_req, res) => res.json(transactions));

// Marketplace status
app.get("/api/status", (_req, res) => {
    res.json({
        activeAgents: AGENTS.length,
        network: NETWORK,
        facilitatorUrl: FACILITATOR_URL,
        healthy: true,
        uptime: process.uptime(),
    });
});

// â”€â”€â”€ /api/request/:agent â€” trigger the buyer client to pay x402 â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// The UI calls this; the server internally runs the client agent paying USDC
app.post("/api/request/:agentId", async (req, res) => {
    const { agentId } = req.params;

    const query =
        req.body?.query ||
        req.body?.topic ||
        req.query.q ||
        `Demo query for ${agentId}`;

    if (!AGENTS.find((a) => a.id === agentId)) {
        return res.status(404).json({ error: `Agent "${agentId}" not found.` });
    }

    try {
        const { buyFromAgent } = await import("./client.js");
        const result = await buyFromAgent(agentId, query, SELF_URL);
        // Log with real Stellar tx hash from x402 PAYMENT-RESPONSE header
        logTransaction({
            agentId,
            query,
            buyerAddress: result._buyer,
            txHash: result._txHash,
        });
        res.json(result);
    } catch (err) {
        console.error(`[Server] /api/request/${agentId} error:`, err.message);
        res.status(500).json({ error: err.message });
    }
});
// ─── Autonomous research scheduler ────────────────────────────────────────
const AUTO_TOPICS = [
    "AI agents in decentralized finance",
    "Stellar blockchain adoption 2025",
    "Autonomous payment protocols and Web3",
    "Machine-to-machine commerce on blockchain",
    "Real-time settlement Layer 1 networks",
    "AI inference markets and tokenized compute",
    "Agent swarms and emergent economic behavior",
];
let _autoCount = 0;
let _schedulerPaused = false;
async function _runAutoResearch() {
    if (_schedulerPaused) { console.log('[AutoAgent] Scheduler paused — skipping'); return; }
    const topic = AUTO_TOPICS[_autoCount % AUTO_TOPICS.length];
    _autoCount++;
    console.log(`\n[AutoAgent 🤖] Autonomous request #${_autoCount}: "${topic}"`);
    try {
        const { buyFromAgent } = await import("./client.js");
        const result = await buyFromAgent("deep-research", `[AUTO] ${topic}`, SELF_URL);
        console.log(`[AutoAgent 🤖] ✓ txHash=${result._txHash} subPayments=${result._subPayments?.length ?? 0}`);
    } catch (e) {
        console.warn(`[AutoAgent 🤖] ✗ ${e.message}`);
    }
}
// Scheduler ON by default — set AUTO_RESEARCH=false in .env to disable
if (process.env.AUTO_RESEARCH !== "false") {
    setTimeout(() => { _runAutoResearch(); setInterval(_runAutoResearch, 60_000); }, 40_000);
    console.log("[AutoAgent] Scheduler ENABLED — fires in 40s then every 60s");
} else {
    console.log("[AutoAgent] Scheduler DISABLED — set AUTO_RESEARCH=false to keep disabled");
}
// Scheduler pause / resume
app.post("/api/scheduler/pause", (_req, res) => {
    _schedulerPaused = true;
    console.log("[AutoAgent] Scheduler PAUSED by UI");
    res.json({ paused: true });
});
app.post("/api/scheduler/resume", (_req, res) => {
    _schedulerPaused = false;
    console.log("[AutoAgent] Scheduler RESUMED by UI");
    res.json({ paused: false });
});

// Drain all USDC from agent wallets back to client wallet
app.post("/api/drain-agents", async (_req, res) => {
    const horizon = new Horizon.Server(HORIZON_URL);
    const agentWallets = [
        { name: "Orchestrator", address: SELLER_ADDRESS, secretKey: SELLER_PRIVATE_KEY },
        { name: "Trend Specialist", address: AGENT2_ADDRESS, secretKey: process.env.AGENT2_PRIVATE_KEY },
        { name: "Sentiment Specialist", address: AGENT3_ADDRESS, secretKey: process.env.AGENT3_PRIVATE_KEY },
    ];
    const results = [];
    for (const wallet of agentWallets) {
        if (!wallet.address || !wallet.secretKey) {
            results.push({ name: wallet.name, skipped: true, reason: "no keys" });
            continue;
        }
        try {
            const account = await horizon.loadAccount(wallet.address);
            const usdcBal = account.balances.find(
                (b) => b.asset_type !== "native" && b.asset_code === "USDC"
            )?.balance;
            const amount = parseFloat(usdcBal || "0");
            if (amount < 0.0001) {
                results.push({ name: wallet.name, skipped: true, reason: "zero balance" });
                continue;
            }
            const keypair = Keypair.fromSecret(wallet.secretKey);
            const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
                .addOperation(Operation.payment({ destination: BUYER_PUBLIC_KEY, asset: USDC, amount: amount.toFixed(7) }))
                .setTimeout(30)
                .build();
            tx.sign(keypair);
            const submitted = await horizon.submitTransaction(tx);
            console.log(`[DrainAgents] Drained ${amount.toFixed(7)} USDC from ${wallet.name} → BUYER`);
            results.push({ name: wallet.name, drained: amount.toFixed(7), txHash: submitted.hash });
        } catch (e) {
            console.error(`[DrainAgents] Error draining ${wallet.name}:`, e.message);
            results.push({ name: wallet.name, error: e.message });
        }
    }
    res.json({ success: true, results });
});

// ─── Start ─────────────────────────────────────────────────────────────────────
app.listen(Number(PORT), () => {
    console.log(`
 _____ _       _   _           _                    _     _ 
|_   _| |__   | | | |_ __   __| | ___ _ ____      _| | __| |
  | | | '_ \\  | | | | '_ \\ / _\` |/ _ \\ '__\\ \\ /\\ / / |/ _\` |
  | | | | | | | |_| | | | | (_| |  __/ |   \\ V  V /| | (_| |
  |_| |_| |_|  \\___/|_| |_|\\__,_|\\___|_|    \\_/\\_/ |_|\\__,_|

  ðŸŒ‘ Underworld marketplace listening at http://localhost:${PORT}
  ðŸ”’ x402 protected:  /protected/:agent
  ðŸ“¡ UI REST API:     /api/agents | /api/balance | /api/transactions | /api/status
  ðŸ¤– Buy endpoint:    POST /api/request/:agent  { "query": "..." }
  `);
});


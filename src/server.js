import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { Horizon } from "@stellar/stellar-sdk";
import { paymentMiddlewareFromConfig } from "@x402/express";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactStellarScheme } from "@x402/stellar/exact/server";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";

dotenv.config({
    path: fileURLToPath(new URL("../.env", import.meta.url)),
    quiet: true,
});

// ─── Config ────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3001;
const NETWORK = process.env.NETWORK || "stellar:testnet";
const FACILITATOR_URL =
    process.env.FACILITATOR_URL || "https://www.x402.org/facilitator";
const SELLER_ADDRESS = process.env.SELLER_PUBLIC_KEY;
const HORIZON_URL =
    process.env.HORIZON_URL || "https://horizon-testnet.stellar.org";

// ─── Agent catalogue (matches Lovable UI exactly) ──────────────────────────
const AGENTS = [
    {
        id: "deep-research",
        name: "Deep Research Agent",
        price: "0.05",
        description:
            "Comprehensive research on any topic with cited sources, structured reports, and actionable insights.",
        tags: ["research", "analysis", "reports"],
        rating: 4.9,
        reviews: 1247,
        verified: true,
        icon: "🔬",
        status: "online",
    },
    {
        id: "market-analysis",
        name: "Market Analysis Agent",
        price: "0.08",
        description:
            "Real-time market data analysis, trend identification, and competitive intelligence reports.",
        tags: ["market", "trends", "data"],
        rating: 4.7,
        reviews: 834,
        verified: true,
        icon: "📊",
        status: "online",
    },
    {
        id: "code-review",
        name: "Code Review Agent",
        price: "0.03",
        description:
            "Automated code review with security analysis, performance suggestions, and best practices.",
        tags: ["code", "security", "review"],
        rating: 4.8,
        reviews: 2103,
        verified: true,
        icon: "⚡",
        status: "online",
    },
    {
        id: "data-extraction",
        name: "Data Extraction Agent",
        price: "0.02",
        description:
            "Extract structured data from any source — web scraping, PDFs, APIs, and databases.",
        tags: ["data", "scraping", "ETL"],
        rating: 4.6,
        reviews: 567,
        verified: false,
        icon: "🗃️",
        status: "online",
    },
    {
        id: "translation",
        name: "Translation Agent",
        price: "0.01",
        description:
            "High-quality translation across 50+ languages with context-aware localization.",
        tags: ["translation", "NLP", "i18n"],
        rating: 4.5,
        reviews: 1892,
        verified: true,
        icon: "🌐",
        status: "online",
    },
    {
        id: "citation-verifier",
        name: "Citation Verifier",
        price: "0.008",
        description:
            "Verify research citations, check source credibility, and validate claims with confidence scores.",
        tags: ["citations", "verification", "trust"],
        rating: 4.4,
        reviews: 312,
        verified: false,
        icon: "🔍",
        status: "online",
    },
];

// ─── Agent response generators ─────────────────────────────────────────────
const agentHandlers = {
    "deep-research": (query) => ({
        title: `Research Report: ${query}`,
        summary: `Comprehensive analysis of "${query}" covering key concepts, recent developments, and strategic insights.`,
        sections: [
            "Overview",
            "Key Findings",
            "Data Analysis",
            "Market Context",
            "Recommendations",
        ],
        keyFindings: [
            `"${query}" is experiencing rapid growth driven by technological adoption.`,
            "Primary stakeholders are shifting toward decentralized approaches.",
            "Three major trends will define the next 24 months.",
        ],
        confidence: 0.92,
        sources: 14,
        estimatedReadTime: "8 min",
    }),

    "market-analysis": (query) => ({
        title: `Market Analysis: ${query}`,
        summary: `Market intelligence for "${query}" with trend data and competitive landscape.`,
        marketSize: "$4.2B",
        growth: "23% YoY",
        trend: "bullish",
        topPlayers: ["Player A", "Player B", "Player C"],
        riskLevel: "medium",
        competitors: 8,
        recommendation: "Strong buy signal based on current momentum.",
    }),

    "code-review": (query) => ({
        title: `Code Review: ${query}`,
        summary: "Security and quality analysis complete.",
        score: 87,
        passed: true,
        issues: { critical: 0, warnings: 2, suggestions: 5 },
        highlights: [
            "No critical vulnerabilities found.",
            "Consider adding input validation on line 42.",
            "Async error handling could be improved.",
        ],
    }),

    "data-extraction": (query) => ({
        title: `Data Extraction: ${query}`,
        records: 142,
        fields: ["id", "name", "value", "timestamp", "source"],
        format: "JSON",
        quality: 0.98,
        summary: `Successfully extracted 142 records from "${query}".`,
        processingTime: "1.2s",
    }),

    translation: (query) => ({
        title: "Translation Complete",
        original: query,
        translated: `[ES] ${query}`,
        detectedLanguage: "en",
        targetLanguage: "es",
        confidence: 0.97,
        wordCount: query.split(" ").length,
    }),

    "citation-verifier": (query) => ({
        title: `Citation Verification: ${query}`,
        verified: true,
        credibilityScore: 0.88,
        sources: 6,
        flags: [],
        verdict: "HIGH CREDIBILITY — All citations verified against primary sources.",
    }),
};

// ─── In-memory transaction log ─────────────────────────────────────────────
export const transactions = [];

function logTransaction({ agentId, query, buyerAddress }) {
    const agent = AGENTS.find((a) => a.id === agentId);
    if (!agent) return;
    transactions.unshift({
        id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        agent: agent.name,
        agentId: agent.id,
        amount: agent.price,
        currency: "USDC",
        query,
        buyerAddress: buyerAddress || "unknown",
        sellerAddress: SELLER_ADDRESS,
        status: "completed",
        timestamp: new Date().toISOString(),
    });
}

// ─── Express app ───────────────────────────────────────────────────────────
const app = express();
app.use(cors());
app.use(express.json());

// Serve the UI from public/
const __dirname = dirname(fileURLToPath(import.meta.url));
app.use(express.static(join(__dirname, "../public")));

// ─── x402 paywall config ───────────────────────────────────────────────────
const protectedRoutes = {};
for (const agent of AGENTS) {
    protectedRoutes[`GET /protected/${agent.id}`] = {
        accepts: {
            scheme: "exact",
            price: `$${agent.price}`,
            network: NETWORK,
            payTo: SELLER_ADDRESS,
        },
    };
}

const facilitator = new HTTPFacilitatorClient({ url: FACILITATOR_URL });
const schemesConfig = [{ network: NETWORK, server: new ExactStellarScheme() }];

app.use(paymentMiddlewareFromConfig(protectedRoutes, facilitator, schemesConfig));

// ─── x402 protected research endpoints ────────────────────────────────────
for (const agent of AGENTS) {
    app.get(`/protected/${agent.id}`, (req, res) => {
        const query =
            req.query.q ||
            req.query.topic ||
            req.query.query ||
            `Demo query for ${agent.name}`;

        const handler = agentHandlers[agent.id];
        const result = handler(query);

        // Log the settled transaction
        logTransaction({ agentId: agent.id, query, buyerAddress: req.headers["x-payment-sender"] });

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

// ─── REST API for Lovable UI ───────────────────────────────────────────────

// List all agents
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

// ─── /api/request/:agent — trigger the buyer client to pay x402 ────────────
// The UI calls this; the server internally runs the client agent paying USDC
app.post("/api/request/:agentId", async (req, res) => {
    const { agentId } = req.params;
    const agent = AGENTS.find((a) => a.id === agentId);
    if (!agent) {
        return res.status(404).json({ error: `Agent "${agentId}" not found.` });
    }

    const query =
        req.body?.query ||
        req.body?.topic ||
        req.query.q ||
        `Demo query for ${agent.name}`;

    try {
        const { buyFromAgent } = await import("./client.js");
        const result = await buyFromAgent(agentId, query);
        res.json(result);
    } catch (err) {
        console.error(`[Server] /api/request/${agentId} error:`, err.message);
        res.status(500).json({ error: err.message });
    }
});

// ─── Start ─────────────────────────────────────────────────────────────────
app.listen(Number(PORT), () => {
    console.log(`
 _____ _       _   _           _                    _     _ 
|_   _| |__   | | | |_ __   __| | ___ _ ____      _| | __| |
  | | | '_ \\  | | | | '_ \\ / _\` |/ _ \\ '__\\ \\ /\\ / / |/ _\` |
  | | | | | | | |_| | | | | (_| |  __/ |   \\ V  V /| | (_| |
  |_| |_| |_|  \\___/|_| |_|\\__,_|\\___|_|    \\_/\\_/ |_|\\__,_|

  🌑 Underworld marketplace listening at http://localhost:${PORT}
  🔒 x402 protected:  /protected/:agent
  📡 UI REST API:     /api/agents | /api/balance | /api/transactions | /api/status
  🤖 Buy endpoint:    POST /api/request/:agent  { "query": "..." }
  `);
});

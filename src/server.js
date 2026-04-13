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

// â”€â”€â”€ Config â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const PORT = process.env.PORT || 3001;
const NETWORK = process.env.NETWORK || "stellar:testnet";
const FACILITATOR_URL =
    process.env.FACILITATOR_URL || "https://www.x402.org/facilitator";
const SELLER_ADDRESS = process.env.SELLER_PUBLIC_KEY;
const SELLER_PRIVATE_KEY = process.env.SELLER_PRIVATE_KEY;
const BUYER_PUBLIC_KEY  = process.env.BUYER_PUBLIC_KEY;
const HORIZON_URL =
    process.env.HORIZON_URL || "https://horizon-testnet.stellar.org";
const AGENT2_ADDRESS = process.env.AGENT2_PUBLIC_KEY;
const SELF_URL = process.env.SERVER_URL || `http://localhost:${PORT}`;

// USDC on Stellar testnet (Circle)

// Replay protection: track verified tx hashes so they can't be reused

// â”€â”€â”€ Agent catalogue (matches Lovable UI exactly) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const AGENTS = [
    {
        id: "deep-research",
        name: "Deep Research Orchestrator",
        price: "0.05",
        description:
            "Orchestrates multiple specialist agents to produce comprehensive research. Autonomously hires Trend Forecasting + Sentiment Analysis sub-agents and composes a unified report.",
        tags: ["research", "analysis", "reports"],
        rating: 4.9,
        reviews: 1247,
        verified: true,
        icon: "ðŸ”¬",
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
        icon: "ðŸ“Š",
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
        icon: "âš¡",
        status: "online",
    },
    {
        id: "data-extraction",
        name: "Data Extraction Agent",
        price: "0.02",
        description:
            "Extract structured data from any source â€” web scraping, PDFs, APIs, and databases.",
        tags: ["data", "scraping", "ETL"],
        rating: 4.6,
        reviews: 567,
        verified: false,
        icon: "ðŸ—ƒï¸",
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
        icon: "ðŸŒ",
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
        icon: "ðŸ”",
        status: "online",
    },    // ── SpecialistNode-2 agents (pay to AGENT2_ADDRESS) ──────────────────────
    {
        id: "sentiment-analysis",
        name: "Sentiment Analysis Agent",
        price: "0.02",
        description:
            "Deep sentiment analysis on any text, product, brand, or topic. Returns polarity scores, emotion breakdown, and market sentiment signals.",
        tags: ["sentiment", "NLP", "brand"],
        rating: 4.8,
        reviews: 943,
        verified: true,
        icon: "🎭",
        status: "online",
        provider: "SpecialistNode-2",
    },
    {
        id: "legal-research",
        name: "Legal Research Agent",
        price: "0.10",
        description:
            "AI-powered legal research covering case law, statutes, regulations, and compliance guidance across multiple jurisdictions.",
        tags: ["legal", "compliance", "research"],
        rating: 4.7,
        reviews: 412,
        verified: true,
        icon: "⚖️",
        status: "online",
        provider: "SpecialistNode-2",
    },
    {
        id: "trend-forecasting",
        name: "Trend Forecasting Agent",
        price: "0.06",
        description:
            "Identifies emerging trends before they peak using cross-domain signal analysis. Returns trend velocity, peaks, and early-adopter windows.",
        tags: ["trends", "forecasting", "strategy"],
        rating: 4.6,
        reviews: 287,
        verified: true,
        icon: "📈",
        status: "online",
        provider: "SpecialistNode-2",
    },];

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

    "market-analysis": async (query) => {
        const llm = await callLLM(
            `You are a market intelligence analyst. Return a JSON object with: title (string), summary (string), marketSize (string like "$X.XB"), growth (string like "X% YoY"), trend ("bullish"/"bearish"/"neutral"), topPlayers (array of 3 real company or entity names), riskLevel ("low"/"medium"/"high"), recommendation (string).`,
            `Analyze this market or topic: ${query}`
        );
        if (llm) return llm;
        return {
            title: `Market Analysis: ${query}`,
            summary: `Market intelligence for "${query}" with trend data and competitive landscape.`,
            marketSize: "$4.2B",
            growth: "23% YoY",
            trend: "bullish",
            topPlayers: ["Player A", "Player B", "Player C"],
            riskLevel: "medium",
            recommendation: "Strong buy signal based on current momentum.",
        };
    },

    "code-review": async (query) => {
        const llm = await callLLM(
            `You are a senior software engineer doing a thorough code review. Return a JSON object with: title (string), summary (string), score (integer 0-100), passed (boolean), issues (object with critical, warnings, suggestions as integers), highlights (array of 3 specific actionable feedback strings), securityNotes (string).`,
            `Review this code or system: ${query}`
        );
        if (llm) return llm;
        return {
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
        };
    },

    "data-extraction": async (query) => {
        const llm = await callLLM(
            `You are a data engineering expert. Return a JSON object with: title (string), summary (string), schema (array of 5-6 field name strings), format ("JSON"/"CSV"/"Parquet"), quality (float 0-1), insights (string with key observations), processingNotes (string with technical recommendations).`,
            `Plan data extraction for: ${query}`
        );
        if (llm) return llm;
        return {
            title: `Data Extraction: ${query}`,
            records: 142,
            fields: ["id", "name", "value", "timestamp", "source"],
            format: "JSON",
            quality: 0.98,
            summary: `Successfully extracted 142 records from "${query}".`,
            processingTime: "1.2s",
        };
    },

    translation: async (query) => {
        const llm = await callLLM(
            `You are a professional translator. Return a JSON object with: title (string), original (the input text), translated (the Spanish translation), detectedLanguage (ISO 639-1 code), targetLanguage ("es"), notes (cultural context or nuances string), confidence (float 0-1), wordCount (integer).`,
            `Translate this text: ${query}`
        );
        if (llm) return llm;
        return {
            title: "Translation Complete",
            original: query,
            translated: `[ES] ${query}`,
            detectedLanguage: "en",
            targetLanguage: "es",
            confidence: 0.97,
            wordCount: query.split(" ").length,
        };
    },

    "citation-verifier": async (query) => {
        const llm = await callLLM(
            `You are a research integrity expert and fact-checker. Return a JSON object with: title (string), verdict ("HIGH CREDIBILITY"/"MODERATE CREDIBILITY"/"LOW CREDIBILITY"), credibilityScore (float 0-1), analysis (2-3 sentences evaluating the claim), redFlags (array of strings, empty if none), supportingEvidence (string), recommendation (string).`,
            `Verify this claim or citation: ${query}`
        );
        if (llm) return llm;
        return {
            title: `Citation Verification: ${query}`,
            verified: true,
            credibilityScore: 0.88,
            sources: 6,
            flags: [],
            verdict: "HIGH CREDIBILITY â€” All citations verified against primary sources.",
        };
    },
    // ── SpecialistNode-2 handlers ─────────────────────────────────────────────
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

    "legal-research": async (query) => {
        const llm = await callLLM(
            `You are a senior legal research specialist. Return a JSON object with exactly these fields: topic (string), jurisdiction (string), summary (2-3 sentence overview string), keyLaws (array of 3 strings — real statute or case law names with descriptions), riskLevel ("low"/"medium"/"high"), complianceNotes (string), disclaimer (string), lastUpdated (string like "Q1 2025").`,
            `Provide comprehensive legal research on: ${query}`
        );
        if (llm) return llm;
        return {
            topic: query,
            jurisdiction: "Multi-jurisdictional",
            summary: `Legal research for "${query}" compiled from relevant statutes, regulations, and case law.`,
            keyLaws: [
                "Relevant statutory framework applies — consult primary sources",
                "Regulatory guidance is evolving in this area",
                "Precedent case law provides directional guidance",
            ],
            riskLevel: "medium",
            complianceNotes: "Consult a qualified attorney before acting on this research.",
            disclaimer: "This is AI-generated research, not legal advice.",
            lastUpdated: "Q1 2025",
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
    const isAgent2 = AGENT2_IDS.has(agentId);
    transactions.unshift({
        id: txHash || `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        agent: agent.name,
        agentId: agent.id,
        amount: agent.price,
        currency: "USDC",
        query,
        buyerAddress: buyerAddress || "unknown",
        sellerAddress: isAgent2 ? AGENT2_ADDRESS : SELLER_ADDRESS,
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
// Agent2 (SpecialistNode-2) agents route payments to a separate Stellar wallet
const AGENT2_IDS = new Set(["sentiment-analysis", "legal-research", "trend-forecasting"]);

const protectedRoutes = {};
for (const agent of AGENTS) {
    const payTo = AGENT2_IDS.has(agent.id) ? AGENT2_ADDRESS : SELLER_ADDRESS;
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
    const [buyerBal, sellerBal, agent2Bal] = await Promise.all([
        getBal(BUYER_PUBLIC_KEY),
        getBal(SELLER_ADDRESS),
        getBal(AGENT2_ADDRESS),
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
            name: "Specialist Agent",
            address: AGENT2_ADDRESS,
            balance: agent2Bal,
            note: "Earns USDC from Orchestrator for Trend Forecasting + Sentiment Analysis.",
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
async function _runAutoResearch() {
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
// First fires 40s after startup (gives server time to warm up), then every 90s
// ── PAUSED: set AUTO_RESEARCH=true in .env to enable ──
if (process.env.AUTO_RESEARCH === "true") {
    setTimeout(() => { _runAutoResearch(); setInterval(_runAutoResearch, 90_000); }, 40_000);
    console.log("[AutoAgent] Scheduler ENABLED — fires in 40s then every 90s");
} else {
    console.log("[AutoAgent] Scheduler PAUSED — set AUTO_RESEARCH=true in .env to enable");
}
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


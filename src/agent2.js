/**
 * agent2.js — Independent specialist agent server for Underworld marketplace.
 *
 * Runs on port 3002 with its own Stellar wallet.
 * Offers: sentiment-analysis, legal-research, image-description
 * Accepts x402 payments independently from the main marketplace.
 *
 * Start: node src/agent2.js
 */

import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { paymentMiddlewareFromConfig } from "@x402/express";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactStellarScheme } from "@x402/stellar/exact/server";
import { fileURLToPath } from "node:url";

dotenv.config({
    path: fileURLToPath(new URL("../.env", import.meta.url)),
    quiet: true,
});

// ─── Config ──────────────────────────────────────────────────────────────────
const PORT = process.env.AGENT2_PORT || 3002;
const NETWORK = process.env.NETWORK || "stellar:testnet";
const FACILITATOR_URL = process.env.FACILITATOR_URL || "https://www.x402.org/facilitator";
const SELLER_ADDRESS = process.env.AGENT2_PUBLIC_KEY;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

if (!SELLER_ADDRESS) {
    console.error("❌  AGENT2_PUBLIC_KEY not set in .env");
    process.exit(1);
}

// ─── Agent catalogue ─────────────────────────────────────────────────────────
export const AGENTS = [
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
    },
];

// ─── Gemini LLM helper ───────────────────────────────────────────────────────
async function callLLM(systemPrompt, userMessage, retries = 2) {
    if (!GEMINI_API_KEY) return null;
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            const res = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`,
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        contents: [{ parts: [{ text: `${systemPrompt}\n\nRespond with ONLY valid JSON, no markdown fences.\n\n${userMessage}` }] }],
                        generationConfig: { maxOutputTokens: 2048, temperature: 0.7 },
                    }),
                }
            );
            if (res.status === 429 && attempt < retries) {
                await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
                continue;
            }
            if (!res.ok) {
                console.error(`[Agent2 LLM] Error ${res.status}`);
                return null;
            }
            const data = await res.json();
            const parts = data.candidates?.[0]?.content?.parts ?? [];
            const part = parts.find((p) => !p.thought) ?? parts[0];
            const text = part?.text;
            if (!text) return null;
            const clean = text.replace(/^```(?:json)?\n?/i, "").replace(/\n?```$/i, "").trim();
            return JSON.parse(clean);
        } catch (e) {
            console.error("[Agent2 LLM] fetch error:", e.message);
            if (attempt === retries) return null;
        }
    }
    return null;
}

// ─── Agent handlers ──────────────────────────────────────────────────────────
const agentHandlers = {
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
            recommendation: "Position early - trend shows strong momentum with a clear adoption curve.",
            confidence: 0.83,
        };
    },
};

// ─── In-memory transaction log ───────────────────────────────────────────────
export const transactions = [];

function logTransaction({ agentId, query, buyerAddress }) {
    const agent = AGENTS.find((a) => a.id === agentId);
    if (!agent) return;
    transactions.unshift({
        id: `a2tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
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

// ─── Express app ─────────────────────────────────────────────────────────────
const app = express();
app.use(cors());
app.use(express.json());

// ─── x402 paywall ────────────────────────────────────────────────────────────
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

// ─── Protected agent endpoints ────────────────────────────────────────────────
for (const agent of AGENTS) {
    app.get(`/protected/${agent.id}`, async (req, res) => {
        const query = req.query.q || req.query.topic || req.query.query || `Demo query for ${agent.name}`;
        const handler = agentHandlers[agent.id];
        const result = await handler(query);
        logTransaction({ agentId: agent.id, query, buyerAddress: req.headers["x-payment-sender"] });
        res.json({
            success: true,
            ...result,
            agent: agent.name,
            agentId: agent.id,
            paid: `${agent.price} USDC`,
            provider: "SpecialistNode-2",
            sellerWallet: SELLER_ADDRESS,
            timestamp: new Date().toISOString(),
        });
    });
}

// ─── REST API ─────────────────────────────────────────────────────────────────
app.get("/api/agents", (_req, res) => res.json(AGENTS));
app.get("/api/transactions", (_req, res) => res.json(transactions));
app.get("/api/status", (_req, res) =>
    res.json({
        node: "SpecialistNode-2",
        activeAgents: AGENTS.length,
        network: NETWORK,
        sellerWallet: SELLER_ADDRESS,
        healthy: true,
        uptime: process.uptime(),
    })
);

// ─── Start ────────────────────────────────────────────────────────────────────
app.listen(Number(PORT), () => {
    console.log(`
  ╔══════════════════════════════════════════════╗
  ║   UNDERWORLD  ·  SpecialistNode-2            ║
  ║   Independent agent node on port ${PORT}       ║
  ╠══════════════════════════════════════════════╣
  ║   Wallet : ${SELLER_ADDRESS.slice(0, 20)}...  ║
  ║   Agents : sentiment · legal · trend         ║
  ╚══════════════════════════════════════════════╝
`);
});

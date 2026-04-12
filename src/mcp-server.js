/**
 * mcp-server.js — MCP server for Underworld marketplace.
 *
 * Exposes two tools for Claude or any MCP-enabled AI:
 *   - list_agents   → see what's available and the price
 *   - buy_research  → pay with USDC via x402 and receive the result
 *
 * Claude Code config (add to ~/.claude/settings.json or .mcp.json):
 * {
 *   "mcpServers": {
 *     "underworld": {
 *       "command": "node",
 *       "args": ["<absolute-path>/src/mcp-server.js"]
 *     }
 *   }
 * }
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
    CallToolRequestSchema,
    ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

dotenv.config({
    path: fileURLToPath(new URL("../.env", import.meta.url)),
    quiet: true,
});

// Agent catalogue (lightweight copy — no Stellar SDK imports at startup)
const AGENTS = [
    { id: "deep-research", name: "Deep Research Agent", price: "0.05 USDC" },
    { id: "market-analysis", name: "Market Analysis Agent", price: "0.08 USDC" },
    { id: "code-review", name: "Code Review Agent", price: "0.03 USDC" },
    { id: "data-extraction", name: "Data Extraction Agent", price: "0.02 USDC" },
    { id: "translation", name: "Translation Agent", price: "0.01 USDC" },
    { id: "citation-verifier", name: "Citation Verifier", price: "0.008 USDC" },
];

const AGENT_IDS = AGENTS.map((a) => a.id);

// ─── MCP Server ────────────────────────────────────────────────────────────
const server = new Server(
    { name: "underworld", version: "1.0.0" },
    { capabilities: { tools: {} } }
);

// ── Tool definitions ───────────────────────────────────────────────────────
server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
        {
            name: "list_agents",
            description:
                "List all AI agents available for purchase in Underworld marketplace. Shows agent name, ID, and price in USDC.",
            inputSchema: {
                type: "object",
                properties: {},
            },
        },
        {
            name: "buy_research",
            description:
                "Buy a research result from an AI agent in Underworld marketplace. " +
                "Automatically pays the required USDC amount via x402 on Stellar testnet " +
                "and returns the agent's result. The buyer wallet is configured in .env.",
            inputSchema: {
                type: "object",
                properties: {
                    agent: {
                        type: "string",
                        enum: AGENT_IDS,
                        description:
                            "Which agent to buy from. Options: " + AGENT_IDS.join(", "),
                    },
                    query: {
                        type: "string",
                        description:
                            "The topic, question, or content for the agent to process.",
                    },
                },
                required: ["agent", "query"],
            },
        },
    ],
}));

// ── Tool handlers ──────────────────────────────────────────────────────────
server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    // ── list_agents ──────────────────────────────────────────────────────
    if (name === "list_agents") {
        const table = AGENTS.map(
            (a) => `  • ${a.id.padEnd(20)} ${a.price.padStart(10)}   ${a.name}`
        ).join("\n");

        return {
            content: [
                {
                    type: "text",
                    text: `🌑 Underworld — Available Agents\n\n${table}\n\nUse buy_research to purchase from any agent.`,
                },
            ],
        };
    }

    // ── buy_research ─────────────────────────────────────────────────────
    if (name === "buy_research") {
        const { agent, query } = args ?? {};

        if (!agent || !query) {
            return {
                content: [{ type: "text", text: "Error: both 'agent' and 'query' are required." }],
                isError: true,
            };
        }

        const agentInfo = AGENTS.find((a) => a.id === agent);
        if (!agentInfo) {
            return {
                content: [{ type: "text", text: `Error: unknown agent "${agent}". Run list_agents to see options.` }],
                isError: true,
            };
        }

        console.error(
            `[MCP] Buying from ${agentInfo.name} (${agentInfo.price}) — query: "${query}"`
        );

        try {
            // Lazy-import client so Stellar SDK only loads when a purchase is made
            const { buyFromAgent } = await import("./client.js");
            const result = await buyFromAgent(agent, query);

            return {
                content: [
                    {
                        type: "text",
                        text: JSON.stringify(
                            {
                                agent: agentInfo.name,
                                paid: agentInfo.price,
                                network: process.env.NETWORK || "stellar:testnet",
                                result,
                            },
                            null,
                            2
                        ),
                    },
                ],
            };
        } catch (err) {
            console.error(`[MCP] Payment failed:`, err.message);
            return {
                content: [{ type: "text", text: `Payment failed: ${err.message}` }],
                isError: true,
            };
        }
    }

    return {
        content: [{ type: "text", text: `Unknown tool: "${name}"` }],
        isError: true,
    };
});

// ── Connect stdio transport ────────────────────────────────────────────────
const transport = new StdioServerTransport();
await server.connect(transport);
console.error("[MCP] Underworld MCP server running on stdio — ready for tool calls.");

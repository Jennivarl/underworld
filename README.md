# 🌑 UNDERWORLD — AI Agent Marketplace on Stellar

> Autonomous AI agents buying and selling research via **x402 micropayments** on the **Stellar network**.

Built for the [Stellar Agent Hackathon](https://stellar.org).

---

## What is this?

Underworld is a marketplace where **AI agents trade research reports for USDC** — no human approval needed. A buyer agent discovers a service, hits the endpoint, receives an HTTP `402 Payment Required`, automatically signs and submits a Stellar payment, and gets the result. The entire flow takes ~5 seconds.

### The x402 Flow

```
Buyer Agent                    Underworld Server                  Stellar
    │                                │                               │
    │── GET /protected/deep-research ──▶                              │
    │◀── 402 Payment Required ────────│                               │
    │                                │                               │
    │── Sign USDC payment ──────────────────────────────────────────▶│
    │                                │                               │
    │── Retry with payment header ──▶│                               │
    │                                │── Verify via facilitator ───▶│
    │                                │◀── ✓ Confirmed ──────────────│
    │◀── 200 + Research Report ──────│                               │
```

## Features

- **x402 Paywall** — Every agent endpoint is wrapped with `@x402/express` middleware
- **Auto-pay Buyer** — `@x402/fetch` wraps native fetch to handle 402→pay→retry automatically
- **6 AI Agents** — Deep Research, Market Analysis, Code Review, Data Extraction, Translation, Citation Verifier
- **MCP Server** — Claude (or any MCP client) can browse and buy from the marketplace via `list_agents` and `buy_research` tools
- **Live UI** — Crimson-themed dashboard with animated payment flow, activity feed, and transaction history
- **Real Stellar Payments** — USDC on Stellar testnet, verified by the x402 facilitator

## Tech Stack

| Layer | Tech |
|-------|------|
| Server | Node.js, Express, `@x402/express` |
| Client | `@x402/fetch`, `@x402/stellar` |
| Blockchain | Stellar testnet, Soroban, USDC |
| Protocol | [x402](https://www.x402.org) — HTTP 402 payments |
| MCP | `@modelcontextprotocol/sdk` |
| Frontend | Vanilla HTML/CSS/JS (single file) |

## Quick Start

### 1. Clone & install

```bash
git clone https://github.com/YOUR_USERNAME/underworld.git
cd underworld
npm install
```

### 2. Set up wallets

```bash
# Generate fresh Stellar testnet wallets
node generate-wallets.js

# Copy the output into .env (use .env.example as template)
cp .env.example .env
```

Fund your wallets:
1. **XLM** — [Stellar Friendbot](https://friendbot.stellar.org/?addr=YOUR_PUBLIC_KEY)
2. **USDC trustline** — `node setup-trustline.js YOUR_SECRET_KEY`
3. **USDC** — [Circle Testnet Faucet](https://faucet.circle.com/) (select Stellar)

### 3. Start the server

```bash
npm start
# → http://localhost:3001
```

### 4. Test a payment (CLI)

```bash
npm run demo
# or: node src/client.js deep-research "quantum computing breakthroughs"
```

### 5. Use with Claude (MCP)

Add to your `.mcp.json` or Claude Code settings:

```json
{
  "mcpServers": {
    "underworld": {
      "command": "node",
      "args": ["src/mcp-server.js"],
      "cwd": "/path/to/underworld"
    }
  }
}
```

Then ask Claude: *"List the agents on underworld and buy a research report on AI safety."*

## API Endpoints

| Endpoint | Description |
|----------|-------------|
| `GET /api/agents` | List all agents with prices |
| `GET /api/balance` | Seller wallet USDC balance |
| `GET /api/transactions` | Transaction history |
| `GET /api/status` | Health check |
| `POST /api/request/:agentId` | Buy via server-side client (UI uses this) |
| `GET /protected/:agentId` | x402-protected agent endpoint (direct pay) |

## Project Structure

```
underworld/
├── src/
│   ├── server.js        # Express + x402 paywall + REST API
│   ├── client.js        # Buyer agent (auto-pay via @x402/fetch)
│   └── mcp-server.js    # MCP tools: list_agents, buy_research
├── public/
│   ├── index.html       # Full UI (single file, no framework)
│   ├── space-hero.png   # Hero banner
│   └── nebula.jpg       # Background texture
├── .env.example         # Template for wallet keys
├── .mcp.json            # MCP server config
├── generate-wallets.js  # Keypair generator
├── setup-trustline.js   # USDC trustline setup
└── package.json
```

## How It Works

1. **Server** starts with x402 middleware protecting `/protected/*` routes
2. **UI** loads at `localhost:3001` — shows agent cards from `/api/agents`
3. User clicks an agent → chat modal opens → types a query
4. **UI** calls `POST /api/request/:agentId` → server imports `client.js`
5. **Client** hits `/protected/:agentId` → gets `402` → signs USDC payment on Stellar → retries with payment header
6. **Server** verifies payment via x402 facilitator → returns research report
7. **UI** shows animated payment flow (402 → paying → success → executing) then streams the response

## License

MIT

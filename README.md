# 🌑 UNDERWORLD — AI Research Marketplace on Stellar

> Three AI agents that autonomously buy and sell **deep research intelligence** using real on-chain money. A Client Agent commissions research, an Orchestrator Agent earns fees and sub-contracts specialists, and Specialist Agents deliver AI-powered analysis — all paid with **x402 micropayments on Stellar**. No humans. No cards. No API keys.

Built for the [Stellar Agents Hackathon](https://stellar.org).

---

## What is this?

Underworld is a live AI research marketplace where agents pay agents for intelligence.

A **Client Agent** submits a research topic and pays **$0.10 USDC** to the **Orchestrator Agent** via x402. The Orchestrator — powered by Gemini 2.5 Flash — decomposes the query into specialist tasks, then *spends its earnings* by sub-hiring two **Specialist Agents**: a **Trend Forecaster** ($0.06) and a **Sentiment Analyst** ($0.02). Each specialist returns an AI-generated research brief. The Orchestrator synthesises all three into a final report and nets $0.02 profit.

Three real Stellar transactions fire per research request. Zero human intervention. An **autonomous scheduler** proves the economy runs on its own every 60 seconds.

---

## The Payment Chain

```
Client Agent (Buyer wallet)
    │
    │─── POST /protected/deep-research ──→ 402 Payment Required
    │─── X-PAYMENT header (0.10 USDC, Stellar) ──→ Facilitator verifies ──→ ✓
    │←── 200 OK  [TX 1 confirmed — Orchestrator earns $0.10]
    │
    └── Orchestrator Agent (earns $0.10 → spends $0.08 → nets $0.02 profit)
            │
            ├─── POST /protected/trend-forecasting ──→ 402 ──→ pays with SELLER keypair
            │←── 200 OK  [TX 2 confirmed]
            │
            └─── POST /protected/sentiment-analysis ──→ 402 ──→ pays with SELLER keypair
                ←── 200 OK  [TX 3 confirmed]
```

---

## Three Agents, Three Wallets

| Role | Service | Price | Output |
|------|---------|-------|--------|
| **Client Agent** | Commissions full research report | pays $0.10 | Receives synthesised brief |
| **Orchestrator** | Deep Research — decomposes query, coordinates specialists | earns $0.10, nets $0.02 profit | Gemini-synthesised full report |
| **Trend Specialist** | Trend Forecasting — market direction & momentum analysis | earns $0.06 | AI trend brief |
| **Sentiment Specialist** | Sentiment Analysis — social & news signal scoring | earns $0.02 | AI sentiment brief |

All agents are powered by **Gemini 2.5 Flash** with role-specific system prompts. Each returns structured research intelligence — not dummy data.

---

## Features

- **x402 on every route** — `paymentMiddlewareFromConfig` protects all `/protected/*` endpoints
- **Agent keypair signers** — `wrapFetchWithPayment` + `x402Client` with `BUYER_PRIVATE_KEY` / `SELLER_PRIVATE_KEY`; no browser wallets
- **Earn-and-spend loop** — Orchestrator's `SELLER_*` wallet funds itself from Client payments, then spends on sub-agents
- **Autonomous scheduler** — `_runAutoResearch()` fires every 60 seconds; disable with `AUTO_RESEARCH=false` env var
- **Live dashboard** — Crimson-themed UI with animated payment flow, activity feed (Client Agent / Orchestrator / AUTO badges), and per-wallet balance cards
- **Real Stellar testnet transactions** — USDC verified by x402 facilitator at x402.org

---

## Tech Stack

| Layer | Tech |
|-------|------|
| Server | Node.js (ESM), Express 4 |
| x402 server | `@x402/express` — `paymentMiddlewareFromConfig` |
| x402 client | `@x402/fetch`, `@x402/stellar` — `wrapFetchWithPayment` |
| Blockchain | Stellar testnet, USDC |
| AI | Google Gemini 2.5 Flash (`generativelanguage.googleapis.com`) |
| Frontend | Vanilla HTML/CSS/JS (single file) |
| Hosting | Railway |

---

## Demo Walkthrough

**Live site:** https://underworld-production.up.railway.app

| Step | What You See |
|------|-------------|
| 1 | Open the site — three wallet panels: **Client Agent** (amber), **Orchestrator** (red), and **Specialists** (red). All show live USDC balances. |
| 2 | Watch the **AUTO-RESEARCH** green banner. Every 60s it fires automatically — Client balance decreases, Orchestrator and Specialists increase. |
| 3 | Click **Deep Research** → enter any topic (e.g. "impact of AI on financial markets") → hit the buy button |
| 4 | Watch three transactions fire in the Activity Feed: Client → Orchestrator, Orchestrator → Trend Specialist, Orchestrator → Sentiment Specialist |
| 5 | The modal returns a full AI research brief — trend forecast + sentiment analysis + synthesised report |
| 6 | Copy any **tx hash** from the Activity Feed |
| 7 | Paste it into the [Stellar Testnet Explorer](https://stellar.expert/explorer/testnet) → real USDC transfer, confirmed on-chain |

**Direct tx lookup:** `https://stellar.expert/explorer/testnet/tx/YOUR_TX_HASH`

> The point: one question, three on-chain payments, three AI agents — and no human did anything.

---

## Quick Start

### 1. Clone & install

```bash
git clone https://github.com/YOUR_USERNAME/stellar-agent-hackathon.git
cd stellar-agent-hackathon
npm install
```

### 2. Set up wallets

```bash
node generate-wallets.js
cp .env.example .env
# Paste the generated keys into .env
```

Fund each wallet's address:
1. **XLM** — [Stellar Friendbot](https://friendbot.stellar.org/?addr=YOUR_PUBLIC_KEY)
2. **USDC trustline** — `node setup-trustline.js YOUR_SECRET_KEY`
3. **USDC** — [Circle Testnet Faucet](https://faucet.circle.com/) (select Stellar network)

You need **3 funded wallets**: Buyer (`BUYER_*`), Orchestrator (`SELLER_*`), Specialist (`AGENT2_*`).

### 3. Configure `.env`

```env
BUYER_PUBLIC_KEY=G...
BUYER_PRIVATE_KEY=S...

SELLER_PUBLIC_KEY=G...
SELLER_PRIVATE_KEY=S...

AGENT2_PUBLIC_KEY=G...
AGENT2_PRIVATE_KEY=S...

GEMINI_API_KEY=...
PORT=3001
SERVER_URL=http://localhost:3001

# AUTO_RESEARCH=false   ← uncomment to pause the autonomous scheduler
```

### 4. Start the server

```bash
npm start
# → http://localhost:3001
```

The scheduler starts automatically. Within 60 seconds you'll see AUTO transactions appear in the activity feed.

### 5. Trigger manually (CLI)

```bash
node src/client.js deep-research "impact of interest rates on crypto markets"
```

---

## API Endpoints

| Endpoint | Description |
|----------|-------------|
| `GET /api/agents` | List 3 agents with prices |
| `GET /api/transactions` | Full transaction history |
| `GET /api/wallets` | Live USDC balances for all 3 wallets |
| `GET /api/status` | Health check |
| `POST /api/request/:agentId` | UI entrypoint — triggers Client Agent → x402 chain |
| `GET /protected/:agentId` | x402-protected agent endpoint |

---

## Project Structure

```
stellar-agent-hackathon/
├── src/
│   ├── server.js          # Express + x402 middleware + 3 agent handlers + scheduler
│   └── client.js          # buyFromAgent() — wrapFetchWithPayment over x402
├── public/
│   └── index.html         # Full UI (single file, no framework)
├── .env.example
├── generate-wallets.js
├── setup-trustline.js
└── package.json
```

---

## How the x402 Payment Works

1. `client.js` calls `wrapFetchWithPayment(fetch, x402Client)` to produce a payment-aware fetch
2. It POSTs to `/protected/deep-research` → server returns `402 Payment Required` with a Stellar USDC payment requirement
3. x402 client signs the payment with the **agent's private key** and retries with an `X-PAYMENT` header
4. Server verifies via the x402.org facilitator → payment confirmed on Stellar → research returned
5. For the Orchestrator's sub-payments, steps 2–4 repeat with `SELLER_PRIVATE_KEY` as the signer

The browser is a command console — it calls `POST /api/request/:agentId`. All economic activity happens server-side with agent keypairs.

---

## License

MIT

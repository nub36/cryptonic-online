# Cryptonic Online

Production-ready crypto analytics terminal with pump/dump detection, liquidation tracking, TradingView Lightweight Charts, and automatic Entry / TP1 / TP2 / TP3 / SL levels.

Target deployment: `https://cryptonic.online` on VPS `144.31.153.74`.

## Quick Start

Requirements: Node.js 22+, npm 10+, Docker and Docker Compose for production.

```bash
cp .env.example .env
npm install
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:8081/api/health`
- Realtime WebSocket: `ws://localhost:8081/ws`

Production build:

```bash
npm run typecheck
npm test
npm run build
docker compose up -d --build
```

## Architecture

```text
cryptonic-terminal/
├── backend/
│   └── src/
│       ├── api-routes/            REST API and runtime settings
│       ├── database/              SQLite history, statistics, settings
│       ├── exchange-connectors/   Binance, KuCoin, Gate.io, BingX via CCXT
│       ├── liquidation-tracker/   Binance, optional Bybit/OKX public streams
│       ├── market-data/           Top USDT market aggregation and polling
│       ├── signal-engine/         Volume/price detector and ATR risk levels
│       └── websocket-server/      Live signals, liquidations, market updates
├── frontend/
│   └── src/
│       ├── charts/                Lightweight Charts with TP/SL/Entry lines
│       ├── components-ui/         Dark Bloomberg-style UI components
│       ├── filters-panel/         Exchange, volume, volatility, timeframe filters
│       ├── liquidation-stream/    Real-time liquidation table
│       ├── signals-feed/          Signal cards and status tracking
│       ├── hooks/                 REST and WebSocket hooks
│       └── stores/                Zustand state
├── nginx/                         Host Nginx and Let's Encrypt configs
└── scripts/                       VPS, cleanup, GitHub automation
```

## VPS One-Command Deploy

After the repository is pushed to `https://github.com/nub36/cryptonic-online.git`, run this single command on the VPS console:

```bash
curl -fsSL https://raw.githubusercontent.com/nub36/cryptonic-online/main/deploy.sh | sudo bash
```

The standalone `deploy.sh` performs the requested cleanup, installs Docker/Nginx/Certbot, clones `nub36/cryptonic-online`, creates the Let's Encrypt certificate for `cryptonic.online`, and starts the Compose stack. If raw-file access is unavailable, use:

```bash
git clone https://github.com/nub36/cryptonic-online.git /opt/cryptonic-online && sudo bash /opt/cryptonic-online/deploy.sh
```

## Signal Engine

The volume/price detector runs over configurable candles:

1. Recent 1–5 minute volume is compared with the previous 30-minute baseline.
2. Price displacement is measured over `IMPULSE_CANDLES`.
3. ATR(14) defines the risk distance with a minimum safety floor.
4. Long signals calculate `Entry`, `SL`, `TP1 = 1:2`, `TP2 = 1:3`, `TP3 = 1:5`.
5. Short/dump signals mirror the levels.
6. Cooldown prevents duplicate signals for the same symbol and direction.
7. Active signals close as `closed_tp` or `closed_sl` from incoming candles.

A liquidation cascade creates an additional `liquidation_cascade` signal. Long liquidation cascades can indicate a capitulation rebound; short cascades map to dump continuation.

## REST API

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Service health |
| `GET` | `/api/markets` | Aggregated top USDT markets |
| `GET` | `/api/candles` | OHLCV by exchange, symbol, timeframe |
| `GET` | `/api/signals` | Signal history and filters |
| `GET` | `/api/signals/:id` | One signal |
| `GET` | `/api/stats` | Win rate, PnL, TP/SL statistics |
| `GET` | `/api/liquidations` | Liquidation history |
| `GET` | `/api/settings` | Runtime detector settings |
| `PATCH` | `/api/settings` | Update detector settings |

WebSocket clients connect to `/ws` and receive:

```json
{ "type": "signal:new", "payload": {} }
{ "type": "signal:update", "payload": {} }
{ "type": "liquidation:new", "payload": {} }
{ "type": "liquidation:cascade", "payload": {} }
{ "type": "market:snapshot", "payload": [] }
```

## Production Deployment

### 1. DNS

Create an `A` record:

```text
cryptonic.online.  IN  A  144.31.153.74
```

Wait until `dig +short cryptonic.online` returns the VPS IP.

### 2. GitHub Repository

Install GitHub CLI and authenticate, then run:

```bash
chmod +x scripts/*.sh
./scripts/create-github-repo.sh
```

The script creates the `cryptonic-online` repository and asks for confirmation before committing or pushing.

### 3. Deploy

Use local source synchronization:

```bash
LETSENCRYPT_EMAIL=admin@cryptonic.online ./scripts/deploy-vps.sh
```

Or deploy from GitHub after pushing `main`:

```bash
SOURCE_MODE=github \
GITHUB_REPOSITORY_URL=git@github.com:YOUR_USER/cryptonic-online.git \
LETSENCRYPT_EMAIL=admin@cryptonic.online \
./scripts/deploy-vps.sh
```

The deployment script:

- installs Docker, Nginx, Certbot and required packages without touching SSH;
- synchronizes the project to `/opt/cryptonic-online`;
- obtains a Let's Encrypt certificate with the HTTP challenge;
- installs HTTPS, HSTS and WebSocket proxy rules;
- starts backend and frontend containers;
- verifies `/api/health` and `https://cryptonic.online`.

### VPS Cleanup

The requested destructive cleanup runs before deployment by default:

```bash
./scripts/vps-cleanup.sh --yes
```

It stops all Docker containers and deletes all Docker volumes, as requested. SSH services are not touched. To preserve unrelated VPS data, skip it explicitly:

```bash
RUN_VPS_CLEANUP=0 ./scripts/deploy-vps.sh
```

## Operations

```bash
ssh root@144.31.153.74
cd /opt/cryptonic-online
docker compose logs -f backend
docker compose logs -f frontend
docker compose ps
docker compose pull && docker compose up -d --build
```

Renew TLS certificates:

```bash
certbot renew --dry-run
certbot renew
```

SQLite data persists in the `cryptonic-data` Docker volume.

## Important Configuration

| Variable | Default | Meaning |
|---|---:|---|
| `MAX_TRACKED_SYMBOLS` | `100` | Number of top USDT bases |
| `MIN_24H_VOLUME_USDT` | `10000000` | Minimum daily quote volume |
| `VOLUME_SPIKE_PERCENT` | `180` | Volume increase above baseline |
| `PRICE_IMPULSE_PERCENT` | `1.8` | Price displacement threshold |
| `IMPULSE_CANDLES` | `3` | Displacement lookback |
| `MIN_LIQUIDATION_USDT` | `50000` | Liquidation filter |
| `ENABLE_BYBIT_LIQUIDATIONS` | `false` | Optional public Bybit stream |
| `ENABLE_OKX_LIQUIDATIONS` | `false` | Optional public OKX stream |

All free public exchange APIs have rate limits. The default analysis interval and cooldowns are conservative; adjust them gradually and monitor backend logs.

## Disclaimer

Cryptonic is an analytics and monitoring tool. Signals are probabilistic, not guaranteed outcomes, and do not constitute individual investment advice. Use independent risk management and trade only risk capital.

# Cryptonic Online

Production-ready crypto analytics terminal with dual-mode Scalp/Swing pump-dump detection, liquidation tracking, TradingView Lightweight Charts, lifecycle telemetry and CSV calibration exports.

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

## VPS Deploy

After the repository is pushed to `https://github.com/nub36/cryptonic-online.git`, clone it on the VPS and review the root script before executing it with elevated privileges:

```bash
git clone https://github.com/nub36/cryptonic-online.git /opt/cryptonic-online
less /opt/cryptonic-online/deploy.sh
sudo bash /opt/cryptonic-online/deploy.sh
```

The standalone `deploy.sh` performs the requested cleanup, installs Docker/Nginx/Certbot, creates the Let's Encrypt certificate for `cryptonic.online`, and starts the Compose stack.

## Signal Engine

The dual-mode detector uses a fixed current-candle RVOL baseline and candle-quality filters:

| Mode | Timeframes | RVOL | Candle body | Stop Loss | TP1 / TP2 |
|---|---|---:|---:|---|---|
| Scalp | 1m, 5m | >= 2.5x | >= 60% | max(1.2 ATR, signal-candle risk) | 1.5R / 2.5R |
| Swing | 15m, 1h | >= 3.5x | >= 70%, no counter shadow | max(1.8 ATR, signal-candle risk) | 2R / 4R |

Swing signals on altcoins also require the BTC 15m regime filter: Long needs BTC above EMA-20 and not down more than 0.3%; Short mirrors the rule. A symbol-level cooldown is 45 minutes across exchanges and both directions. Counter-side liquidations over $30k within 60 seconds raise signal priority.

Each signal stores calibration telemetry including `mode`, `type`, `rvol`, candle body ratio, BTC trend, opposing liquidation volume, MAE, MFE and duration. The background lifecycle tracker updates `active`, `tp1_hit`, `tp2_hit`, `sl_hit` and `expired`.

A liquidation cascade creates an additional `liquidation_cascade` detector source. Long liquidation cascades can indicate a capitulation rebound; short cascades map to dump continuation.

## Chart Analytics

The chart toolbar enables independent layers for EMA 20/50/200, Bollinger Bands (20, 2), RSI (14), Order Blocks, Fair Value Gaps and Fibonacci retracement.

- EMA uses yellow, cyan and purple trend lines.
- Bollinger renders upper, SMA-20 middle and lower bands.
- RSI opens a synchronized lower panel with a fixed 0-100 scale and dashed 70/30 levels.
- Bullish and bearish Order Blocks are highlighted as translucent green/red zones.
- Bullish and bearish FVGs are rendered as dashed imbalance zones.
- Fibonacci levels are calculated from local swing extremes, with 0.618 highlighted as the golden pocket.

## REST API

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Service health |
| `GET` | `/api/markets` | Aggregated top USDT markets |
| `GET` | `/api/candles` | OHLCV by exchange, symbol, timeframe |
| `GET` | `/api/signals` | Signal history filtered by type, mode, status and date |
| `GET` | `/api/signals/export?format=csv` | Calibration CSV with lifecycle telemetry |
| `GET` | `/api/signals/:id` | One signal |
| `GET` | `/api/stats` | Win rate, R:R, MAE/MFE, PnL and TP/SL statistics |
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

## Security Configuration

- Copy `.env.example` to `.env`, set `ALLOWED_ORIGINS` to exact browser origins, and keep VAPID keys secret.
- Restrict the environment file with `chmod 600 .env`.
- Keep TLS enabled at Nginx and verify CSP, HSTS and CORS headers after every deployment.
- The application has no cookie-based sessions. Cross-origin browser access is denied unless an origin is explicitly allowed.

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
| `SIGNAL_COOLDOWN_MINUTES` | `45` | Minimum signal cooldown per symbol |
| `PRICE_IMPULSE_PERCENT` | `1.8` | Price displacement threshold |
| `IMPULSE_CANDLES` | `3` | Displacement lookback |
| `MIN_LIQUIDATION_USDT` | `50000` | Liquidation filter |
| `ENABLE_BYBIT_LIQUIDATIONS` | `false` | Optional public Bybit stream |
| `ENABLE_OKX_LIQUIDATIONS` | `false` | Optional public OKX stream |

All free public exchange APIs have rate limits. The default analysis interval and cooldowns are conservative; adjust them gradually and monitor backend logs.

## Disclaimer

Cryptonic is an analytics and monitoring tool. Signals are probabilistic, not guaranteed outcomes, and do not constitute individual investment advice. Use independent risk management and trade only risk capital.

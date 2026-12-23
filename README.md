# Fianza — Algorand Rental Deposit Escrow

Fianza is a blockchain rental-deposit escrow platform built on **Algorand** (Algorand Python / Puya ARC-4), **React + TypeScript + Vite**, and **Node.js / Express + MongoDB**.

> **TestNet Prototype:** Do not use on MainNet or lock real funds without an independent smart contract audit.

## Architecture

- **`projects/fianza-contracts`** — `FianzaEscrow` smart contract (one escrow per app, amounts in microALGO):
  - Fixed roles at creation (`create_agreement`): `landlord` (creator), `tenant`, `arbiter` (3 distinct non-zero addresses).
  - States: `CREATED (0)` → `FUNDED (1)` → `SETTLEMENT_PENDING (2)` → `DISPUTED (3)` → terminal states `RELEASED (4)`, `PARTIALLY_REFUNDED (5)`, `RESOLVED (6)`, `CLAIMED (7)`.
  - Timeouts: 7-day settlement response window (`claim_unanswered`), 30-day post-lease grace period (`claim_after_grace`), 30-day dispute resolution window (`resolve_stalled_dispute` 50/50 split).
  - Immutable app (no update/delete handlers), effects-before-interactions, `fee=0` inner payments covered via caller fee pooling.
- **`projects/fianza-backend`** — Express + MongoDB API:
  - JWT httpOnly cookie auth (`tokenVersion` revocation, constant-time login, 8–72 byte passwords, explicit CORS allowlist + Origin guard, Helmet, rate limiting).
  - Ed25519 `"MX"+message` Algorand wallet linking (`POST /api/wallet/challenge`, `POST /api/wallet/link`).
  - Rental agreements with one-time SHA-256-hashed invite codes.
  - **Cloudinary** image uploads with magic-byte sniffing (JPEG/PNG/GIF/WebP only), server-side SHA-256 hashing, and deterministic combined evidence digest (`GET /api/agreements/:id/evidence/digest`) anchored on-chain.
  - **Advisory AI damage reports** (`POST /api/agreements/:id/damage-report`) via Google Gemini (`@google/genai`) with SHA-256 verification of stored images and JSON schema validation. AI output is strictly advisory and never signs or triggers transactions.
- **`projects/fianza-frontend`** — React + TypeScript + Vite UI using `@txnlab/use-wallet-react` and the generated `FianzaEscrowClient`.

## Local Development

### 1. Smart Contracts & LocalNet
```bash
algokit localnet start
cd projects/fianza-contracts
python -m smart_contracts build
pytest -q
```

### 2. Backend
```bash
cd projects/fianza-backend
cp .env.example .env
# Fill MONGO_URI, JWT_SECRET (>=32 chars), CORS_ORIGIN=http://localhost:5173
npm ci
npm test
npm start
```

### 3. Frontend
```bash
cd projects/fianza-frontend
npm ci
npm run dev
```

## Deploying a New Escrow App to TestNet (Owner)

1. Set environment variables in `projects/fianza-contracts/.env` (never commit `.env`):
   - `DEPLOYER_MNEMONIC="<25-word TestNet mnemonic>"`
   - `FIANZA_TENANT_ADDRESS="<Algorand address>"`
   - `FIANZA_ARBITER_ADDRESS="<Algorand address>"`
   - `FIANZA_DEPOSIT_MICROALGO="5000000"`
   - `FIANZA_LEASE_END_UNIX="<future unix timestamp>"`
2. Build and deploy:
   ```bash
   cd projects/fianza-contracts
   python -m smart_contracts build
   algokit project deploy testnet
   ```
3. Update GitHub repository variables (`Settings > Secrets and variables > Actions > Variables`) with:
   - `VITE_APP_ID`: the newly deployed TestNet App ID
   - `VITE_API_URL`: your hosted backend URL (e.g. `https://api.example.com/api`)
4. On your hosted backend, set `COOKIE_SAMESITE=none`, `TRUST_PROXY=1`, and `CORS_ORIGIN=https://<your-github-pages-origin>`.

# FOODBRIDGE

FOODBRIDGE is a community-powered food assistance prototype for Minna, Niger State. It connects organisers and donors with transparent campaign records on Solana Devnet, and offers a Skills & Work directory so community members can share practical or specialist skills and look for paid work.

> The Anchor program is not deployed. Campaign cards use labelled demonstration data until a real Devnet program ID and generated IDL are configured. This prototype is not for real-money donations.

## Technology

- HTML5, CSS3 and vanilla JavaScript
- Node.js 22.13+, Express 5 and built-in SQLite
- Solana Devnet, Phantom wallet
- Rust and Anchor 0.30.1
- Local development server

## Features

Responsive homepage, campaign cards, wallet connection, campaign/contribution/distribution transactions, impact dashboard, SQLite-backed worker profiles, read-only Devnet campaign APIs and Anchor program.

## Getting started

1. Install Node.js 22.13 or newer.
2. From the project root, copy `.env.example` to `.env`.
3. Run `npm install`.
4. Run `npm start`.
5. Open `http://localhost:3000`.

The backend creates `server/data/foodbridge.sqlite` on first run. Worker profiles are stored off-chain. Contact details are public only when supplied with explicit consent. A one-time removal key is shown when a profile is submitted; save it privately.

The backend serves the frontend, stores worker profiles, validates profile removal, provides Solana status/config/IDL endpoints, and reads campaign accounts. Wallet-approved transactions are signed by Phantom in the browser. The backend never needs a private key.

If the page reports an empty or invalid JSON response, make sure the backend is running with `npm start` and open `http://localhost:3000`. Opening `index.html` directly from your file manager prevents the page from reaching its API.

## Solana setup

```bash
cd program
anchor build
anchor keys sync
anchor build
anchor keys list
```

Set the generated program ID in the root `.env` as `FOODBRIDGE_PROGRAM_ID`. Keep `SOLANA_NETWORK=devnet` and use a Devnet RPC endpoint. Deploy to Devnet only:

```bash
solana config set --url devnet
solana airdrop 2
anchor deploy --provider.cluster devnet
```

The generated IDL must be at `program/target/idl/foodbridge.json` and contain the same address as `.env`. Restart the backend after changing `.env`. Never commit `.env`, private keys or seed phrases. Do not deploy to Mainnet.

## Team workflow

1. Rust/Anchor contract.
2. HTML/CSS interface.
3. JavaScript and wallet integration.
4. Tests, documentation and presentation.

Use feature branches and pull requests. Do not merge deployment addresses or test state until verified.

## Remaining action

Install the prerequisites, run the API tests with `npm run test:api`, then build and deploy the Anchor program to Devnet. Transactions remain unavailable until the generated program ID and IDL match the backend configuration.

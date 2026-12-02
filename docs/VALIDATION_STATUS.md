# Validation status — BlockBid coursework starter

**Status at packaging: partially validated; not deployed.**

## Checks completed in the authoring environment

- `node --check` passed for `backend/src/server.cjs`, `scripts/deploy.cjs`, `test/BlockBidAuction.test.cjs`, and `hardhat.config.cjs`.
- TypeScript's JSX parser successfully parsed `frontend/src/App.jsx` and `frontend/src/main.jsx`. This is a syntax parse only; it does not verify imported packages or browser runtime behaviour.
- PowerPoint slides were rendered to images after repairing the formatting of slides 1, 7, 8 and 9 and visually inspected.
- The two editable Word documents were rendered page-by-page and visually checked for layout/overflow.

## Checks not completed

- NPM dependencies could not be installed because the package registry was unreachable from the authoring environment (`EAI_AGAIN registry.npmjs.org`).
- Therefore Hardhat/Solidity compilation, the Hardhat automated test suite, the Vite production build, browser integration testing, Supabase integration testing, and Sepolia deployment have **not** been run here.
- No contract address, transaction hash, test pass count, audit finding, PoC success, CVSS score, or deployment screenshot is fabricated in this package.

## Required before submission / demonstration

1. Install dependencies in the project root, `backend`, and `frontend` using the commands in `README.md`.
2. Run `npm run compile` and `npm test`; fix any compiler/test errors and save terminal evidence.
3. Run the Vite build and manually test MetaMask, role gating, auction CRUD, commit/reveal, withdrawals, and profile CRUD.
4. Execute the Supabase schema in your own project and configure server-only credentials in `backend/.env`.
5. Deploy only to Ethereum Sepolia with a dedicated test-only wallet. Save the address, transaction hash and Etherscan screenshots.
6. Complete the audit report and findings slides against the target assigned by the lecturer. Use only confirmed, reproducible findings and calculate CVSS v4.0 from a justified vector.

This is a coursework starter and has not received an independent security audit. Do not use it to hold real funds.

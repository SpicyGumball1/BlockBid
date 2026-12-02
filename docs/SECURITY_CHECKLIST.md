# BlockBid white-box security checklist

> This is a plan/checklist, not a claim that each item passed. Record the exact command, commit, environment, output and screenshot when you run each test.

## Smart contract review

| Area | Code locations | Review / test | Evidence to capture |
|---|---|---|---|
| Access control | `contracts/BlockBidAuction.sol` constructor, modifiers, role functions | Non-role wallet attempts create/update/delete/commit/reveal; non-seller attempts withdraw proceeds | Test output, revert reason, source screenshot |
| Reentrancy | `withdrawRefund`, `withdrawSellerProceeds`, `ReentrancyProbe.sol` | Probe callback tries nested `withdrawRefund`; confirm nested call reverts | PoC output and balances |
| CEI / external calls | Both withdraw functions | Confirm pending amount is zeroed before `.call`; revert restores state atomically | Source screenshot and test |
| Commit hash binding | commit hash (dihitung client-side), `revealBid` | Wrong salt, wrong bidder, wrong auction, wrong chain/contract fail | Negative tests |
| Phase transitions | `commitBid`, `revealBid`, `finalizeAuction` | Try early/late actions at exact boundaries | Timestamp-controlled tests |
| Deposit accounting | `commitBid`, `revealBid`, `finalizeAuction`, `claimNoWinnerRefund` | Over-deposit, invalid bid, losing bid, previous leader, non-reveal penalty, no-winner refund | Balance reconciliation |
| DoS / unbounded loops | finalization and claims | Verify finalization does not iterate all bidders | Code inspection / gas test |
| Input validation | `_validateAuctionInput` and user inputs | Empty/long names, long URI, zero reserve, invalid durations, too-soon start | Boundary tests |
| Soft delete | `deleteAuction` | Confirm only pre-start, no-bid auction can be soft-deleted; verify history isn't claimed erased | Test and event |

## Web / API review

| Area | Code locations | Review / test | Evidence |
|---|---|---|---|
| Wallet authentication | `backend/src/server.cjs` `/api/auth/*` | Invalid signature, altered message, expired nonce, reused nonce, wrong chain | HTTP response log / screenshot |
| Session handling | `requireSession`, JWT configuration, frontend sessionStorage | Expired/modified token, account change clears token | Request/response evidence |
| Authorization | Contract roles + frontend controls | Direct API call / direct contract call bypassing UI | PoC |
| Profile ownership | `/api/profile` routes | Attempt to change or delete another wallet's profile | API PoC |
| Secret exposure | `.env`, Vite bundle, `localStorage` | Confirm service-role key and deployer key are absent from frontend artifacts; assess reveal-secret risk | grep/build inspection |
| Input validation | profile validators and form inputs | Oversized name/bio, invalid URL, malformed address | API output |
| CORS / headers / rate limit | Express middleware | Unapproved origin, auth request burst, security headers | curl/browser evidence |
| Database access | `database/schema.sql` | Confirm RLS enabled and anon/authenticated roles cannot access profiles directly | Supabase policy screenshot |

## Suggested commands

```bash
npm run compile
npm test
npm --prefix backend run dev
npm --prefix frontend run build
```

Additional tools (optional, depending on lecturer expectations): Slither, Mythril, Foundry fuzzing, static analyzers, Burp Suite / OWASP ZAP for the web/API, and a CVSS v4.0 calculator. Record exact tool and version.

## Findings discipline

A finding is not confirmed because a checklist says it is possible. Each report item needs the evaluated target, exact file and line, source evidence, attacker preconditions, reproducible PoC, impact, standards mapping, CVSS v4.0 vector and score, fix and retest evidence. Report false positives and limitations too.

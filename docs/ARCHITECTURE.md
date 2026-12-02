# BlockBid architecture

## Component view

```text
MetaMask wallet
   |-- JSON-RPC transactions / signature
   v
React + Vite frontend --------------------> Ethereum Sepolia
   |                                           |
   | SIWE nonce + signature                   | BlockBidAuction.sol
   v                                           | - AccessControl roles
Express API                                    | - Auction CRUD
   |                                           | - Commit / reveal
   | verifies signature + one-time nonce       | - finalize
   | issues short-lived JWT                   | - withdraw refund / proceeds
   v                                           |
Supabase PostgreSQL <-------------------------+
   - profiles table (off-chain)
```

## Trust boundaries

- Wallet key custody remains in MetaMask. The dApp requests signatures and transactions; it never reads private keys.
- Contract role checks enforce on-chain write permissions. Frontend button visibility is only a usability feature.
- Public blockchain data cannot be made secret by adding a Viewer role.
- Express validates wallet signature and nonce before profile access. Profile ownership comes from JWT `sub`.
- Supabase service-role key exists only in backend environment variables.

## State ownership

| Data | Storage | Mutability | Access rule |
|---|---|---|---|
| Auction metadata and state | Ethereum contract | Create/update before start, soft-delete before start, then phase-controlled | Seller role for changes; Viewer helper reads |
| Bid commitment and deposit | Ethereum contract | Commit once; reveal once | Bidder role |
| Pending refund | Ethereum contract | Credited by contract; withdrawn by owner | Address-bound claim |
| Seller proceeds | Ethereum contract | Credited at finalization; withdrawn by seller | Seller address-bound |
| User profile | Supabase | Create/read/update/delete | Authenticated wallet session |
| Reveal value and salt | Browser localStorage + exported JSON | User-managed | Local browser / user file; sensitive secret |

## Auction state machine

`Scheduled -> Commit -> Reveal -> Awaiting settlement -> Ended`

A listing may be `Cancelled` or `Deleted` only before its scheduled start and when no bidders have committed. A finalized auction with no valid winner allows each non-revealing bidder to claim their deposit separately. The no-loop claim design avoids an unbounded loop over all bidders during settlement.

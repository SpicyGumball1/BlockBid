# 10-minute presentation speaking notes — BlockBid

The PowerPoint is intentionally editable. Update the target application, finding table, CVSS values, top-three findings, screenshots and PoC results after you receive the lecturer-assigned application and actually run the audit. Never present sample findings as facts.

| Slide | Time | Speaking notes |
|---|---:|---|
| 1. Title | 0:30 | Introduce BlockBid, the sealed-bid auction dApp, course and group. State that this is a Sepolia testnet learning project. |
| 2. Problem and solution | 1:00 | Explain how public bid values can be copied or front-run. Commit-reveal commits a hash first and reveals the value later. Do not claim the blockchain hides all metadata. |
| 3. Requirement coverage | 1:00 | Show the four roles, MetaMask login, on-chain auction CRUD and off-chain profile CRUD using Supabase. Explain soft delete. |
| 4. Smart contract workflow | 1:00 | Walk through Scheduled, Commit, Reveal, Finalize and Withdraw. Explain deposit, reserve price, refunds and non-reveal handling. |
| 5. Architecture | 1:00 | Describe wallet, React frontend, Ethereum Sepolia, Express API and Supabase. Point out private-key and service-role-key boundaries. |
| 6. Audit method | 1:00 | Explain white-box review: map roles, trace input and state changes, inspect external calls, reproduce with tests/PoC, then retest. |
| 7. Security controls | 0:45 | Mention AccessControl, ReentrancyGuard, CEI, pull payments, nonce verification, JWT and Supabase RLS. These are controls designed into BlockBid, not audit findings. |
| 8. Application evaluated | 0:45 | Name the exact application the lecturer assigned, repository, version/commit and audit scope. If none has been assigned yet, state that clearly and do not invent a target. |
| 9. Findings and top 3 | 1:30 | Present only confirmed findings from the assigned target. For each: title, severity, CVSS v4.0 score/vector, affected file, preconditions, impact and proof. |
| 10. Fix, retest and Q&A | 1:30 | Explain fixes, show retest evidence and remaining risk. Prepare to run each PoC again and explain every relevant code line. |

Total: 10:00.

## PoC Q&A preparation per finding

Be ready to answer: (1) What exact code path is vulnerable? (2) What permission and state preconditions exist? (3) What exact command, call or transaction triggers it? (4) What output proves it? (5) What is the real impact? (6) Why does the CVSS vector use each metric? (7) What exact code change mitigates it? (8) What retest shows the issue is fixed?

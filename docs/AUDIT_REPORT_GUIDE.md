# Audit report guide — COMP6873001

## Important distinction

The lecturer's brief says the lecturer will assign which team's application your group evaluates. Therefore:

- Use BlockBid source for your own dApp implementation and development evidence.
- When the lecturer assigns a target application, audit that exact target and its exact commit/version.
- Do not present BlockBid's security design checklist as confirmed vulnerabilities in the assigned target.
- Do not fabricate screenshots, exploit output, CVSS scores or a top-three list.

## Required finding fields

1. Finding ID and title.
2. Severity and CVSS v4.0 Base score/vector (explain metric choices).
3. CWE / OWASP WSTG / OWASP Smart Contract Top 10 / other applicable reference.
4. Affected component, file path, function and line range.
5. Description: root cause and missing/incorrect control.
6. Preconditions and threat actor capability.
7. Exploit scenario and actual impact.
8. Proof of Concept: exact steps/commands/transactions and expected vs actual result.
9. Source-code screenshot and PoC evidence.
10. Recommendation and patch approach.
11. Retest evidence and remaining risk.

## CVSS v4.0 notes

Use CVSS v4.0, not v3.1. Include the exact vector string and a defensible score from a v4.0 calculator. Discuss Base metrics: AV, AC, AT, PR, UI, VC, VI, VA, SC, SI and SA. If using Threat or Environmental metrics, label the nomenclature accordingly and justify them. CVSS Base is severity, not the whole business risk picture.

## White-box workflow

1. Freeze the assigned application: repository URL, commit hash, release/build, environment and scope.
2. Map roles, authentication, data stores, API endpoints, contract functions, external calls and business logic.
3. Trace untrusted input to sensitive state changes and money movement.
4. Review role checks, ownership checks, validation, reentrancy, phase/state transitions, secret handling, session lifecycle and RLS.
5. Write minimal safe PoCs in local/testnet environments only. Avoid attacks against real users, production assets or systems outside the approved scope.
6. Reproduce, capture exact output and preserve source screenshots.
7. Score each confirmed issue with CVSS v4.0 and reference the appropriate CWE/OWASP category.
8. Recommend code-level fixes; verify with retests.
9. Select top three findings only after all findings are scored consistently.

## Report summary tables

Use the editable DOCX template. A summary table should include Finding ID, component, vulnerability, CVSS v4.0 Base score, severity and status. The detailed findings section should include source path/line, screenshot ID, description, PoC, impact, remediation and retest.

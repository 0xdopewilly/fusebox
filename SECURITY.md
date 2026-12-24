# Security policy

Fusebox moves real money on X Layer mainnet, so security reports matter a lot to us.

## Reporting a vulnerability

Please report privately through GitHub: open the **Security** tab of this repository and choose
**Report a vulnerability**. Don't open a public issue or PR for a vulnerability.

Include what you found, where (contract and address, API route, or package and version), how to reproduce it, and
the impact you expect. We aim to reply within a few days, keep you updated while we fix it, and credit you when the
fix ships unless you'd rather stay anonymous.

## Scope

- The contracts deployed on X Layer mainnet (chain 196), listed in [`deployments/`](deployments/) and the
  [contract table in the README](README.md#architecture)
- The app and API at [usefusebox.com](https://usefusebox.com)
- The npm packages `fusebox-sdk`, `fusebox-mcp` and `fusebox-tools`
- The fuse circuits in `circuits/`

Out of scope: TapeOut's own processor and contracts, X Layer itself, third-party wallets, and denial of service.

## Current status

The contracts have **no third-party audit yet**. What stands in for one, including twelve invariants, a mutation
check and the static-analysis triage, is in [docs/ASSURANCE.md](docs/ASSURANCE.md). Balances on the demo and team
wallets are kept small. There is no paid bug bounty at the moment.

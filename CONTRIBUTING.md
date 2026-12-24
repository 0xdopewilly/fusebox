# Contributing to Fusebox

Thanks for wanting to help. Bug reports, fixes, new fuses and docs are all welcome.

## Where things live

| Folder | What it is | Stack |
|---|---|---|
| `web/` | The app, the API and the docs at [usefusebox.com](https://usefusebox.com) | Next.js, pnpm |
| `contracts/` | FuseboxWallet, FuseRegistry, FuseboxSetup, the relay and the timelock | Solidity, Foundry |
| `circuits/` | The fuses as TapeOut circuits: build, prove and certify | TypeScript, npm |
| `sdk/` | `fusebox-sdk` on npm | TypeScript, viem |
| `mcp/` | `fusebox-mcp` on npm (MCP server for AI agents) | Node |
| `tools/` | `fusebox-tools` on npm (tools for agent frameworks) | TypeScript |
| `deweb/` | The on-chain edition served by TapeKit | |
| `docs/` | Architecture, assurance, business notes | Markdown |

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how a payment travels through the fuses.

## Run it locally

You need Node 24, pnpm 11 and [Foundry](https://getfoundry.sh).

```bash
# the app
cd web && pnpm install && pnpm dev          # http://localhost:3000

# what CI runs
cd circuits && npm ci && npm test
cd contracts && forge build --sizes && forge test
cd web && pnpm typecheck && pnpm test
cd sdk && npm ci && npm run build
cd mcp && npm ci && npm test
```

`sdk/test/fork.test.mjs` runs the SDK against a local X Layer fork (anvil on port 8547 with `--auto-impersonate`)
and needs the env vars listed at the top of the file. The MCP tests read X Layer mainnet and never move funds.

The app works without secrets for browsing. Features that call outside services (the payee web check, the
assistant, alerts) need keys in `web/.env.local`; each one says what is missing instead of failing silently.

## Pull requests

- Open an issue first for anything bigger than a small fix, so we can agree on the approach.
- Keep a PR to one change, with tests for behaviour changes. Contract changes need Foundry tests, and new invariants
  belong in [docs/ASSURANCE.md](docs/ASSURANCE.md).
- Run the checks above before pushing.
- Never commit private keys, API keys or `.env` files.
- UI and docs copy: plain words, short sentences.

## Security

Please don't open public issues for vulnerabilities. See [SECURITY.md](SECURITY.md).

## License

By contributing you agree that your work is released under the [MIT License](LICENSE).

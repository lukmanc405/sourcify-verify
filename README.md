# sourcify-verify

Keyless CLI to check and verify Solidity contracts on [Sourcify](https://sourcify.dev) across 400+ EVM chains. No API key, no signup, no rate-limit gymnastics.

## Why

Etherscan-style verification is centralized, per-chain, and gated behind API keys. Sourcify is open, multi-chain, and keyless — but the API is HTTP and not great to drive by hand. This CLI makes it a one-liner.

## Install

```bash
npm i -g sourcify-verify
```

Requires Node 18+.

## Usage

### Check if a contract is verified

```bash
sourcify-verify check 1 0xdAC17F958D2ee523a2206206994597C13D831ec7
```

```
0xdAC17F958D2ee523a2206206994597C13D831ec7 on chain 1: VERIFIED
  match:    ● exact
  creation: ● exact
  runtime:  ● exact
  verified: 2024-08-08T10:31:58Z
  compiler: 0.4.17+commit.bdeb9e52
```

Exit code 0 if verified, 1 if not — pipeable.

### List supported chains

```bash
sourcify-verify chains arbitrum
```

### Submit a verification

You need a [Standard JSON Input](https://docs.soliditylang.org/en/latest/using-the-compiler.html#input-description) — Foundry, Hardhat, and `solc --standard-json` all produce one.

```bash
sourcify-verify verify 11155111 0xYourContract \
  --input ./build/standard-input.json \
  --compiler 0.8.24+commit.e11b9ed9 \
  --contract src/Token.sol:Token \
  --tx 0xCreationTxHash
```

The CLI submits, polls, and reports `exact_match` / `match` / failure.

### Lookup full metadata (JSON)

```bash
sourcify-verify lookup 1 0xdAC17F958D2ee523a2206206994597C13D831ec7 | jq .abi
```

## API

You can also use it as a library:

```typescript
import { SourcifyClient } from "sourcify-verify/api";

const client = new SourcifyClient();
const r = await client.lookup(1, "0xdAC...");
if (r.match) console.log("verified:", r.match);
```

## Configuration

| Env | Default | Purpose |
|-----|---------|---------|
| `SOURCIFY_SERVER` | `https://sourcify.dev/server` | Override the API endpoint (self-hosted Sourcify) |

## Match types

- **exact_match** — bytecode + metadata hash both match. Strongest guarantee.
- **match** (partial) — runtime bytecode matches, metadata hash differs. Source is correct, build settings may differ.
- **null** — not verified.

## License

MIT

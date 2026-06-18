#!/usr/bin/env node
// sourcify-verify CLI — keyless EVM contract verification via Sourcify
import { SourcifyClient, SourcifyApiError } from "./api.js";
import kleur from "kleur";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const VERSION = "0.1.0";

function usage() {
  console.log(`
${kleur.bold("sourcify-verify")} v${VERSION} — keyless Solidity contract verification

${kleur.bold("COMMANDS")}

  ${kleur.cyan("check")}    <chainId> <address>         Check if contract is verified
  ${kleur.cyan("verify")}   <chainId> <address> [opts]   Submit verification
  ${kleur.cyan("chains")}   [filter]                     List supported chains
  ${kleur.cyan("lookup")}   <chainId> <address>         Full contract data (JSON)

${kleur.bold("VERIFY OPTIONS")}

  --input <path>      Standard JSON input file (solc --standard-json output)
  --compiler <ver>    Compiler version (e.g. 0.8.24+commit.e11b9ed9)
  --contract <id>     Contract identifier (e.g. contracts/Token.sol:Token)
  --tx <hash>         Creation transaction hash (optional, improves match)

${kleur.bold("EXAMPLES")}

  sourcify-verify check 1 0xdAC17F958D2ee523a2206206994597C13D831ec7
  sourcify-verify chains arbitrum
  sourcify-verify verify 11155111 0x1234... --input build.json --compiler 0.8.24+commit.e11b9ed9 --contract src/Token.sol:Token

${kleur.bold("ENVIRONMENT")}

  SOURCIFY_SERVER    Override API endpoint (default: https://sourcify.dev/server)
`);
}

function die(msg: string): never {
  console.error(kleur.red("error:"), msg);
  process.exit(1);
}

function parseArgs(argv: string[]): { cmd: string; positional: string[]; flags: Record<string, string> } {
  const cmd = argv[0] ?? "";
  const positional: string[] = [];
  const flags: Record<string, string> = {};
  let i = 1;
  while (i < argv.length) {
    const arg = argv[i]!;
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const val = argv[++i] ?? "";
      flags[key] = val;
    } else {
      positional.push(arg);
    }
    i++;
  }
  return { cmd, positional, flags };
}

function isAddress(s: string): boolean {
  return /^0x[a-fA-F0-9]{40}$/.test(s);
}

function matchBadge(m: string | null): string {
  if (m === "exact_match") return kleur.green("● exact");
  if (m === "match") return kleur.yellow("◐ partial");
  return kleur.dim("○ none");
}

async function cmdCheck(client: SourcifyClient, args: string[]) {
  const [chainId, address] = args;
  if (!chainId || !address) die("usage: sourcify-verify check <chainId> <address>");
  if (!isAddress(address)) die(`invalid address: ${address}`);

  const r = await client.lookup(
    chainId,
    address,
    "creationMatch,runtimeMatch,verifiedAt,compilation"
  );

  if (!r.match) {
    console.log(`${kleur.bold(address)} on chain ${chainId}: ${kleur.red("NOT VERIFIED")}`);
    process.exit(1);
  }

  console.log(`${kleur.bold(address)} on chain ${chainId}: ${kleur.green("VERIFIED")}`);
  console.log(`  match:    ${matchBadge(r.match)}`);
  console.log(`  creation: ${matchBadge(r.creationMatch)}`);
  console.log(`  runtime:  ${matchBadge(r.runtimeMatch)}`);
  if (r.verifiedAt) console.log(`  verified: ${r.verifiedAt}`);
  if (r.compilation && typeof r.compilation === "object") {
    const c = r.compilation as Record<string, unknown>;
    if (c.compilerVersion) console.log(`  compiler: ${c.compilerVersion}`);
    if (c.language) console.log(`  language: ${c.language}`);
  }
}

async function cmdVerify(client: SourcifyClient, args: string[], flags: Record<string, string>) {
  const [chainId, address] = args;
  if (!chainId || !address) die("usage: sourcify-verify verify <chainId> <address> --input <path> --compiler <ver> --contract <id>");
  if (!isAddress(address)) die(`invalid address: ${address}`);

  const inputPath = flags.input;
  const compiler = flags.compiler;
  const contract = flags.contract;
  const tx = flags.tx;

  if (!inputPath) die("--input is required (path to standard JSON input)");
  if (!compiler) die("--compiler is required (e.g. 0.8.24+commit.e11b9ed9)");
  if (!contract) die("--contract is required (e.g. contracts/Token.sol:Token)");

  const fullPath = resolve(inputPath);
  if (!existsSync(fullPath)) die(`file not found: ${fullPath}`);

  let stdJsonInput: Record<string, unknown>;
  try {
    stdJsonInput = JSON.parse(readFileSync(fullPath, "utf-8"));
  } catch (e: unknown) {
    die(`failed to parse input JSON: ${(e as Error).message}`);
  }

  console.log(kleur.dim(`submitting verification for ${address} on chain ${chainId}...`));

  const ticket = await client.verify(chainId, address, {
    stdJsonInput,
    compilerVersion: compiler,
    contractIdentifier: contract,
    creationTransactionHash: tx,
  });

  console.log(kleur.dim(`ticket: ${ticket.verificationId} — polling...`));

  const result = await client.waitForVerify(ticket.verificationId);

  if (result.match) {
    console.log(`\n${kleur.green("✓")} Verification successful`);
    console.log(`  match:    ${matchBadge(result.match)}`);
    console.log(`  creation: ${matchBadge(result.creationMatch ?? null)}`);
    console.log(`  runtime:  ${matchBadge(result.runtimeMatch ?? null)}`);
  } else if (result.error) {
    console.error(`\n${kleur.red("✗")} Verification failed: ${result.error.message}`);
    process.exit(1);
  } else {
    console.error(`\n${kleur.red("✗")} Verification ended with unknown status`);
    console.error(JSON.stringify(result, null, 2));
    process.exit(1);
  }
}

async function cmdChains(client: SourcifyClient, filter?: string) {
  const chains = await client.chains();
  let filtered = chains;
  if (filter) {
    const f = filter.toLowerCase();
    filtered = chains.filter(
      (c) => c.name.toLowerCase().includes(f) || String(c.chainId).includes(f)
    );
  }
  if (filtered.length === 0) {
    console.log(kleur.dim("no chains match filter"));
    return;
  }
  console.log(kleur.bold(`${filtered.length} chain${filtered.length > 1 ? "s" : ""}:`));
  for (const c of filtered.slice(0, 80)) {
    console.log(`  ${kleur.cyan(String(c.chainId).padEnd(10))} ${c.name}`);
  }
  if (filtered.length > 80) console.log(kleur.dim(`  ...and ${filtered.length - 80} more`));
}

async function cmdLookup(client: SourcifyClient, args: string[]) {
  const [chainId, address] = args;
  if (!chainId || !address) die("usage: sourcify-verify lookup <chainId> <address>");
  if (!isAddress(address)) die(`invalid address: ${address}`);

  const r = await client.lookup(chainId, address, "all");
  console.log(JSON.stringify(r, null, 2));
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h") {
    usage();
    process.exit(0);
  }
  if (argv[0] === "--version" || argv[0] === "-v") {
    console.log(VERSION);
    process.exit(0);
  }

  const { cmd, positional, flags } = parseArgs(argv);
  const server = process.env.SOURCIFY_SERVER || undefined;
  const client = new SourcifyClient(server);

  try {
    switch (cmd) {
      case "check":
        await cmdCheck(client, positional);
        break;
      case "verify":
        await cmdVerify(client, positional, flags);
        break;
      case "chains":
        await cmdChains(client, positional[0]);
        break;
      case "lookup":
        await cmdLookup(client, positional);
        break;
      default:
        die(`unknown command: ${cmd}. Run with --help for usage.`);
    }
  } catch (e: unknown) {
    if (e instanceof SourcifyApiError) {
      die(`API ${e.status}: ${e.message}`);
    }
    throw e;
  }
}

main();

import { test } from "node:test";
import assert from "node:assert/strict";
import { SourcifyClient } from "../src/api.ts";

const client = new SourcifyClient();

// USDT on mainnet — known verified for years
const USDT = { chainId: 1, address: "0xdAC17F958D2ee523a2206206994597C13D831ec7" };

// Known unverified address
const UNVERIFIED = { chainId: 1, address: "0x0000000000000000000000000000000000000001" };

test("lookup verified contract returns match metadata", async () => {
  const r = await client.lookup(USDT.chainId, USDT.address, "creationMatch,runtimeMatch");
  assert.ok(r.match, "match should be set on verified contract");
  assert.equal(r.chainId, String(USDT.chainId));
  assert.equal(r.address, USDT.address);
});

test("lookup unverified contract returns nulls", async () => {
  const r = await client.lookup(UNVERIFIED.chainId, UNVERIFIED.address);
  assert.equal(r.match, null);
  assert.equal(r.creationMatch, null);
  assert.equal(r.runtimeMatch, null);
});

test("chains list returns supported chains", async () => {
  const chains = await client.chains();
  assert.ok(Array.isArray(chains));
  assert.ok(chains.length > 100, `expected >100 chains, got ${chains.length}`);
  const eth = chains.find((c) => c.chainId === 1);
  assert.ok(eth, "Ethereum mainnet (chainId 1) should be present");
  assert.equal(eth!.name, "Ethereum Mainnet");
});

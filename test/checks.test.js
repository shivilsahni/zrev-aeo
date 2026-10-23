import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { cleanDomain, sameBrand, llmsChecks, robotsAiSummary, structuredData, aeoScore, peerBand, isLlmsTxt } from "../src/checks.js";

const fx = (f) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");

test("cleanDomain takes URLs and bare domains", () => {
  assert.equal(cleanDomain("https://www.Acme.com/pricing?x=1"), "acme.com");
  assert.equal(cleanDomain("docs.acme.io"), "docs.acme.io");
  assert.equal(cleanDomain("not a domain"), null);
  assert.equal(cleanDomain("10.0.0.1"), null);
});

test("sameBrand treats subdomains and the same brand on another TLD as on-domain", () => {
  assert.ok(sameBrand("docs.acme.com", "acme.com"));
  assert.ok(sameBrand("notion.com", "notion.so"));
  assert.ok(!sameBrand("twitter.com", "acme.com"));
});

test("a complete llms.txt passes all seven checks", () => {
  const r = llmsChecks("acme.com", fx("good-llms.txt"));
  assert.equal(r.checks.length, 7);
  assert.equal(r.score, 100);
  assert.ok(r.checks.every(c => c.ok && c.fix === ""));
});

test("a weak llms.txt fails with a fix line for each miss", () => {
  const r = llmsChecks("acme.com", fx("weak-llms.txt"));
  assert.equal(r.score, 14); // only "not bloated" passes
  const failed = r.checks.filter(c => !c.ok);
  assert.equal(failed.length, 6);
  assert.ok(failed.every(c => c.fix.length > 20));
  assert.match(failed.find(c => /domain/.test(c.label)).fix, /twitter\.com/);
});

test("an HTML page served at /llms.txt does not count", () => {
  assert.ok(!isLlmsTxt("<!doctype html><html><body>Not found, but here is our homepage anyway</body></html>"));
  assert.ok(isLlmsTxt(fx("good-llms.txt")));
});

test("robots.txt: a full disallow blocks, a partial one does not", () => {
  const r = robotsAiSummary("User-agent: GPTBot\nDisallow: /\n\nUser-agent: ClaudeBot\nDisallow: /private\n\nUser-agent: *\nAllow: /");
  assert.deepEqual(r.blocked, ["GPTBot"]);
  assert.deepEqual(r.mentioned, ["GPTBot", "ClaudeBot"]);
  assert.equal(robotsAiSummary(null).exists, false);
  assert.equal(robotsAiSummary("<html>").exists, false);
});

test("structured data: nested @graph nodes are read and a broken block is caught", () => {
  const sd = structuredData(fx("home.html"));
  assert.ok(sd.present);
  assert.deepEqual(sd.types, ["Organization", "WebSite"]);
  const by = Object.fromEntries(sd.checks.map(c => [c.label.split(" (")[0], c.ok]));
  assert.equal(by["Organization declared with a name and url"], true);
  assert.equal(by["Organization links its other profiles"], true);
  assert.equal(by["An offering is described"], false);
  assert.equal(by["Every JSON-LD block parses"], false);
  assert.deepEqual(structuredData("<html></html>"), { present: false, types: [], checks: [] });
});

test("the AEO score is llms/2 + 25 for JSON-LD + 25 for open crawlers", () => {
  assert.equal(aeoScore({ llmsScore: 100, jsonld: true, blocked: [] }), 100);
  assert.equal(aeoScore({ llmsScore: 86, jsonld: true, blocked: [] }), 93);
  assert.equal(aeoScore({ llmsScore: 0, jsonld: true, blocked: [] }), 50);
  assert.equal(aeoScore({ llmsScore: 100, jsonld: false, blocked: ["GPTBot"] }), 50);
});

test("peer band places a score against the 2026 study", () => {
  assert.equal(peerBand(100).ahead, 70);
  assert.equal(peerBand(49).ahead, 15);
  assert.ok(peerBand(75).ahead > peerBand(74).ahead);
  assert.match(peerBand(10).line, /251/);
});

test("the CLI prints help and rejects a bad domain without touching the network", () => {
  const bin = new URL("../bin/zrev-aeo.js", import.meta.url).pathname;
  assert.match(execFileSync("node", [bin, "--help"]).toString(), /npx zrev-aeo <domain>/);
  const out = execFileSync("node", [bin, "not_a_domain", "--json"]).toString();
  assert.match(JSON.parse(out).error, /does not look like a domain/);
});

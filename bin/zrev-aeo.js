#!/usr/bin/env node
// zrev-aeo: how readable is a website to AI assistants? Scores llms.txt, structured data and AI-crawler access
// the same way the zRev AEO Lens does. Runs on your machine; talks only to the site you name.
import { readFile } from "node:fs/promises";
import { cleanDomain } from "../src/checks.js";
import { readDomain, liveAccess, checkLinks, VERSION } from "../src/read.js";

const HELP = `zrev-aeo ${VERSION}: how readable is a website to AI assistants?

Usage
  npx zrev-aeo <domain> [more domains]

Options
  --live          Also fetch the homepage as GPTBot, ClaudeBot and PerplexityBot (a firewall can block what robots.txt allows)
  --links         Also check that the llms.txt links on your own domain resolve (first 15)
  --all           Both of the above
  --file <path>   Grade a local llms.txt before you deploy it (one domain only)
  --min <score>   Exit with code 1 if any site scores below this (for CI)
  --json          Print JSON instead of the report
  -v, --version   Print the version
  -h, --help      Print this help

Score
  llms.txt grade / 2, plus 25 if the homepage has JSON-LD, plus 25 if robots.txt blocks no AI crawler.
  The same formula as the zRev AEO Lens and The State of AEO in B2B SaaS, 2026 (doi.org/10.5281/zenodo.23054243).

Examples
  npx zrev-aeo vercel.com
  npx zrev-aeo acme.com --file ./public/llms.txt --min 75
  npx zrev-aeo stripe.com linear.app --all`;

const argv = process.argv.slice(2);
const flags = { live: false, links: false, json: false, file: null, min: null };
const domains = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "-h" || a === "--help") { console.log(HELP); process.exit(0); }
  else if (a === "-v" || a === "--version") { console.log(VERSION); process.exit(0); }
  else if (a === "--live") flags.live = true;
  else if (a === "--links") flags.links = true;
  else if (a === "--all") flags.live = flags.links = true;
  else if (a === "--json") flags.json = true;
  else if (a === "--file") flags.file = argv[++i];
  else if (a === "--min") flags.min = Number(argv[++i]);
  else if (a.startsWith("-")) { console.error(`Unknown option ${a}. Try --help.`); process.exit(2); }
  else domains.push(a);
}
if (!domains.length) { console.log(HELP); process.exit(2); }
if (flags.file && domains.length !== 1) { console.error("--file grades one llms.txt, so give exactly one domain."); process.exit(2); }
if (flags.min !== null && !(flags.min >= 0 && flags.min <= 100)) { console.error("--min takes a score from 0 to 100."); process.exit(2); }

const color = process.stdout.isTTY && !process.env.NO_COLOR && !flags.json;
const paint = (code) => (s) => color ? `\x1b[${code}m${s}\x1b[0m` : String(s);
const bold = paint("1"), dim = paint("2"), green = paint("32"), red = paint("31"), amber = paint("33"), cyan = paint("36");
const tone = (n) => n >= 75 ? green : n >= 50 ? amber : red;
const tick = (ok) => ok ? green("✓") : red("✗");
const out = [];

async function one(raw) {
  const domain = cleanDomain(raw);
  if (!domain) return { input: raw, error: "That does not look like a domain." };
  let llmsText;
  if (flags.file) {
    try { llmsText = await readFile(flags.file, "utf8"); } catch (e) { return { input: raw, error: `Could not read ${flags.file}.` }; }
  }
  const r = await readDomain(domain, { llmsText });
  if (flags.live) r.live = await liveAccess(domain);
  if (flags.links && r.llms.exists) r.links = await checkLinks(domain, r._llmsTxt);
  delete r._llmsTxt;
  return r;
}

function report(r) {
  const p = (s = "") => out.push(s);
  if (r.error) { p(`${red("✗")} ${r.input}: ${r.error}`); p(); return; }
  p(`${bold(r.domain)}${r.title ? dim("  " + r.title.slice(0, 70)) : ""}`);
  if (!r.reachable) p(red(`  Could not fetch the homepage (unreachable, or it refuses automated readers). The score below covers llms.txt and robots.txt only.`));
  p(`  AEO score  ${bold(tone(r.aeo)(r.aeo))} ${dim("/ 100")}   ${r.peer.line}`);
  p();
  // llms.txt
  if (r.llms.exists) {
    p(`  ${bold("llms.txt")}  ${tone(r.llms.score)(r.llms.score)}${dim(" / 100")}  ${dim(`${r.llms.checks.filter(c => c.ok).length} of 7 checks · ${r.llms.source}`)}`);
    for (const c of r.llms.checks) { p(`    ${tick(c.ok)} ${c.label}`); if (!c.ok) p(dim(`      ${c.fix}`)); }
  } else {
    p(`  ${bold("llms.txt")}  ${red("missing")}  ${dim("worth half the score")}`);
    p(dim(`    No llms.txt at https://${r.domain}/llms.txt. It is a short Markdown map of your site for AI readers.`));
    p(dim(`    Draft one free: https://www.zrev.ai/llms-generator?domain=${r.domain}&utm_source=github&utm_medium=cli&utm_campaign=zrev-aeo`));
  }
  if (r.links) {
    const bad = r.links.dead.length + r.links.errors.length;
    p(`    ${tick(!bad)} ${r.links.checked} of ${r.links.of} links on your domain checked: ${r.links.dead.length} dead, ${r.links.redirects.length} redirect, ${r.links.errors.length} error`);
    for (const u of [...r.links.dead, ...r.links.errors]) p(red(`      ${u}`));
    for (const u of r.links.redirects) p(dim(`      ${u}`));
  }
  p();
  // structured data
  const sd = r.structuredData;
  p(`  ${bold("Structured data")}  ${sd.present ? green("present") : red("none on the homepage")}  ${dim(sd.present ? "25 of 25" : "0 of 25")}${sd.types.length ? dim("  " + sd.types.join(", ")) : ""}`);
  if (!sd.present) p(dim(`    Add a JSON-LD Organization node (name, url, logo, sameAs, description) to the homepage.`));
  for (const c of sd.checks) { p(`    ${tick(c.ok)} ${c.label}`); if (!c.ok) p(dim(`      ${c.fix}`)); }
  p();
  // crawlers
  p(`  ${bold("AI crawlers")}  ${r.robots.blocked.length ? red("blocked in robots.txt") : green("allowed")}  ${dim(r.robots.blocked.length ? "0 of 25" : "25 of 25")}`);
  p(`    ${dim(r.robots.line)}`);
  if (r.live) {
    for (const x of r.live.results) p(`    ${x.ok ? green("✓") : x.blocked ? red("✗") : amber("?")} ${x.bot.padEnd(14)} ${x.note}`);
    if (r.live.blocked.length && !r.robots.blocked.length) p(amber(`    robots.txt allows these crawlers but the server turns them away. Check your firewall or bot protection.`));
    if (!r.reachable && r.live.browser) p(dim(`    A plain browser: ${r.live.browser.note}`));
  }
  p();
}

const results = [];
for (const d of domains) {
  const r = await one(d);
  results.push(r);
  if (!flags.json) { report(r); process.stdout.write(out.splice(0).join("\n") + "\n"); }
}

if (flags.json) console.log(JSON.stringify(domains.length === 1 ? results[0] : results, null, 2));
else {
  if (results.length > 1) {
    console.log(bold("Summary"));
    for (const r of results) console.log(`  ${r.error ? red("  -") : tone(r.aeo)(String(r.aeo).padStart(3))}  ${r.domain || r.input}`);
    console.log();
  }
  const first = results.find(r => !r.error);
  console.log(dim(`Score = llms.txt grade / 2 + 25 for homepage JSON-LD + 25 if no AI crawler is blocked. Checks run locally; nothing is sent to zRev.`));
  if (first) console.log(dim(`What would an AI say your company does? The AI cold read is in the free AEO Lens for Chrome: `) + cyan(`https://chromewebstore.google.com/detail/zrev-aeo-lens/pabglhmkdkmbeggeegibghgnahholcgg`));
  if (first) console.log(dim(`Want the whole picture done for you? The AEO audit by zRev AI is a fixed $999 for one website: `) + cyan(`https://www.zrev.ai/aeo-audit?utm_source=github&utm_medium=cli`));
}

if (flags.min !== null && results.some(r => r.error || r.aeo < flags.min)) process.exit(1);

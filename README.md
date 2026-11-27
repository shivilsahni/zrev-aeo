# zrev-aeo

**How readable is your website to AI assistants?** One command scores a site's `llms.txt`, its structured data and
whether it lets AI crawlers in, then tells you what to fix.

```bash
npx github:shivilsahni/zrev-aeo vercel.com
```

No install, no account, no API key. It runs on your machine and talks only to the site you name.

```
vercel.com  Agentic Infrastructure - Vercel
  AEO score  100 / 100   Level with the 273 of 828 B2B software companies (33%) that scored 100 in the 2026 study.

  llms.txt  100 / 100  7 of 7 checks · https://vercel.com/llms.txt
    ✓ Has a top-level # title
    ✓ Has a > summary blockquote
    ✓ Links to key pages (28 found)
    ✓ Links stay on the domain
    ✓ Uses ## sections to organize
    ✓ Substantial content (5397 chars)
    ✓ Not bloated (under 30KB)

  Structured data  present  25 of 25  Organization, Service, SoftwareApplication
    ✓ Organization declared with a name and url
    ✓ Organization carries a logo
    ✓ Organization links its other profiles (sameAs)
    ✓ Organization or WebSite has a description
    ✓ An offering is described (Service, Product or SoftwareApplication)
    ✓ Every JSON-LD block parses (3 of 3)

  AI crawlers  allowed  25 of 25
    No AI-crawler rules (AI crawlers allowed)
```

Every failed check prints one line on how to fix it.

## The score

```
AEO score = llms.txt grade / 2  +  25 if the homepage has JSON-LD  +  25 if robots.txt blocks no AI crawler
```

The `llms.txt` grade is seven checks: a `#` title, a `>` summary, at least three links, at least 80% of links on your
own domain, `##` sections, more than 300 characters, under 30KB.

It is the same formula as the [zRev AEO Lens](https://chromewebstore.google.com/detail/zrev-aeo-lens/pabglhmkdkmbeggeegibghgnahholcgg)
and as [The State of AEO in B2B SaaS, 2026](https://www.zrev.ai/insights/state-of-aeo-b2b-saas-2026?utm_source=github&utm_medium=readme&utm_campaign=zrev-aeo),
a study of B2B software homepages (828 read in November 2026; dataset of the September edition: [doi.org/10.5281/zenodo.23054243](https://doi.org/10.5281/zenodo.23054243)).
So a score here can be read against that sample: the median was 75 and 30% scored 100.

The structured-data checks under the score (logo, sameAs, description, an offering, blocks that parse) are advice
only. They do not change the number, so the number stays comparable with the study.

## Options

```bash
npx github:shivilsahni/zrev-aeo <domain> [more domains]

  --live          Also fetch the homepage as GPTBot, ClaudeBot and PerplexityBot
  --links         Also check that the llms.txt links on your own domain resolve (first 15)
  --all           Both of the above
  --file <path>   Grade a local llms.txt before you deploy it (one domain only)
  --min <score>   Exit with code 1 if any site scores below this (for CI)
  --json          Print JSON instead of the report
```

`--live` exists because robots.txt is a request and a firewall is a wall: plenty of sites allow GPTBot in robots.txt
and then refuse it at the edge with a 403 or a challenge page. The test requests carry the crawler's name plus
`zrev-aeo live test`, so they are easy to spot in your logs.

### Check a draft llms.txt before you ship it

```bash
npx github:shivilsahni/zrev-aeo acme.com --file ./public/llms.txt
```

### Fail a build when the score drops

```yaml
# .github/workflows/aeo.yml
name: AEO
on: [push]
jobs:
  aeo:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      - run: npx -y github:shivilsahni/zrev-aeo acme.com --file ./public/llms.txt --min 75
```

### Use it as a library

```js
import { readDomain } from "zrev-aeo";          // fetches and scores
import { llmsChecks } from "zrev-aeo/checks";    // the rules alone, no network

const r = await readDomain("acme.com");
console.log(r.aeo, r.llms.checks, r.robots.blocked);
```

## What it does not do

It does not ask a model what your company does. That "cold read" (give an AI only your homepage text and see what it
thinks you sell) needs a language model, so it lives in the free
[AEO Lens for Chrome](https://chromewebstore.google.com/detail/zrev-aeo-lens/pabglhmkdkmbeggeegibghgnahholcgg). No
`llms.txt` yet? The free [llms.txt generator](https://www.zrev.ai/llms-generator?utm_source=github&utm_medium=readme&utm_campaign=zrev-aeo)
drafts one from your site.

Want the whole picture done for you? The [AEO audit](https://www.zrev.ai/aeo-audit?utm_source=github&utm_medium=readme&utm_campaign=zrev-aeo)
is a fixed $999 for one website: what AI assistants say about your company, each AI crawler tested live, and the fixes
written out. There is a sample report on the page.

## Privacy

Requests go to the site you check (its homepage, `/llms.txt`, `/robots.txt`, and with `--links` the links in its
llms.txt). Nothing goes anywhere else. No telemetry, no analytics, no phoning home.

## Requirements

Node 18 or later. No dependencies.

## License

MIT. Built by [zRev AI](https://www.zrev.ai?utm_source=github&utm_medium=readme&utm_campaign=zrev-aeo), which builds AI
into the sales and marketing systems B2B software companies already run.

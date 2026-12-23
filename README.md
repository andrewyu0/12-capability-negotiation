# RouteLab · Capability negotiation lab

[Open the interactive demo](https://andrewyu.co/12-capability-negotiation/)

Start with **Catalog mismatch**. The GUI lists `atlas-pro`, but the simulated runtime returns `404 model_not_found`. Check **View JSON** to see one attempt and `effective: null`. Review the proposed model, effort and tier, then choose **Approve fallback**. The new receipt confirms `atlas-core` and the original rejection remains in the trace.

Select **Stale catalog** and click **Refresh** to see the reverse case. The requested model can execute even when the cached list omits it. Edit any input to recompute the result, or choose **Reset** to return to the initial case.

All model IDs, catalogs and execution receipts are synthetic. The page runs locally in the browser, needs no keys and makes no provider calls. It makes no claims about real model availability.

## What the lab models

A CLI can store a model ID independently of the model picker in a GUI. The picker may have an older snapshot or use a different discovery scope. A server decides whether a particular request can execute. A listing alone cannot establish that decision. Even a successful receipt is evidence for that particular attempt.

[The resolver](lab.mjs) keeps those three sources of evidence separate.

1. **Configured** records the requested model, reasoning effort and service tier unchanged.
2. **Advertised** checks model membership and supported tiers in the selected snapshot. Refresh replaces cached v1.2 with v1.3 while preserving the request and its receipt. Unknown capabilities leave the request intact.
3. **Prepared** copies the model and effort. When a listed model lacks the requested optional tier, the resolver removes `service_tier` from the payload and records its requested value and reason in `omissions`. It never substitutes a different tier or assumes a default.
4. **Executed** attaches the selected receipt to the prepared payload. A simulated 200 confirms that payload. A 404 leaves `effective` null. The resolver proposes the first different advertised model in the order `atlas-core`, `atlas-pro`, `atlas-lite`.
5. **Approved** binds consent to the input values and exact proposed payload. Approval permits one separate simulated attempt. Edits, changing catalog versions, switching scenarios and resetting all clear consent. Refreshing the same version cannot grant approval.

[The UI](ui.mjs) renders the trace and effective settings from the same result available under **View JSON**. All scripts, styles, SVGs and the [licensed Inter font](assets/Inter-LICENSE.txt) are served from this repository. A content security policy sets `connect-src 'none'`.

## Reproduce the evidence

| Scenario | What to check |
| --- | --- |
| Catalog mismatch | The listed model fails with 404. Before approval there is one attempt. After approval the two receipts are 404 and 200, with high effort and priority preserved. |
| Stale catalog | v1.2 omits `atlas-pro`. Refresh adds it in v1.3 and leaves the successful receipt unchanged. |
| Unsupported tier | `atlas-lite` gets medium effort. Priority appears in the request and omission record, and the effective payload has no `service_tier` key. |
| Model not found | `atlas-legacy` is absent and rejected. Refresh alone leaves the result blocked. |
| Exact match | Requested and effective settings agree. There is no fallback proposal. |

### Run locally

From the repository root, start any static HTTP server. Python 3 works without a build or package installation.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [localhost:8000](http://127.0.0.1:8000/). The site uses ES modules, so serve it over HTTP instead of opening the HTML file directly.

### Test the rules

Use Node.js 18 or newer. [The deterministic tests](tests/lab.test.mjs) use only Node's standard library. They cover refresh, rejection, consent invalidation, omission before and after approval, and the full matrix of 96 combinations across the five inputs.

```sh
node tests/lab.test.mjs
```

### Verify in a browser

[The optional acceptance check](checks/browser.cjs) needs Node.js 20 or newer, Google Chrome and Playwright. To keep test tooling outside the project, install Playwright in a temporary directory. With the local server running, run either target.

```sh
tools_dir="$(mktemp -d)"
npm install --prefix "$tools_dir" --ignore-scripts playwright@1.62.1
export NODE_PATH="$tools_dir/node_modules"
node checks/browser.cjs http://127.0.0.1:8000/
node checks/browser.cjs https://andrewyu.co/12-capability-negotiation/
```

The check loads the actual page at 1280 × 800 and 390 × 844, uses the controls, reads the displayed JSON and prints a timestamped receipt. It fails on unexpected results, HTTP errors, script errors, horizontal overflow or requests outside the demo path.

## Limits

The two snapshots are fixed fixtures. Refresh performs no network discovery and the receipt selector controls only the first attempt. Every approved alternative has its own fixed success fixture. Reasoning effort is always supported. The lab does not simulate authentication, pricing, latency, repeated retries or a second rejection. State lasts only for the current page session. This teaching example implements a consent rule in the browser and provides no server-side enforcement.

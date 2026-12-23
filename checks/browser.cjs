// Optional end-to-end check. Pass either the local server or the public Pages URL.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const url = process.argv[2] ?? "http://127.0.0.1:8000/";

async function verify(browser, viewport) {
	const page = await browser.newPage({ viewport });
	const errors = [];
	const requests = [];
	page.setDefaultTimeout(7000);
	page.on("pageerror", error => errors.push(error.message));
	page.on("request", request => requests.push(request.url()));
	page.on("response", response => {
		if (response.status() >= 400) errors.push(response.status() + " " + response.url());
	});
	const response = await page.goto(url, { waitUntil: "networkidle" });
	assert.equal(response.status(), 200);
	assert.equal(page.url(), url);
	const click = name => page.getByRole("button", { name, exact: true }).click();
	const text = selector => page.locator(selector).innerText();
	const status = async expected => assert.equal(await text("#status"), expected);
	const audit = async () => {
		assert.equal(await page.evaluate(() =>
			document.documentElement.scrollWidth <= window.innerWidth), true, "horizontal overflow");
		await click("View JSON");
		const receipt = JSON.parse(await text("#json"));
		await click("Close JSON");
		return receipt;
	};

	await click("How it works");
	assert.match(await text("#help"), /fictional/);
	await page.keyboard.press("Escape");
	if (viewport.width <= 855) await page.getByRole("link", { name: "View trace ↓" }).click();
	await status("Awaiting approval");
	assert.match(await text("#listed"), /atlas-pro/);
	assert.match(await text("#trace"), /404 model_not_found/);
	assert.match(await text("#effective"), /null/);
	const blocked = await audit();
	assert.equal(blocked.effective, null);
	assert.equal(blocked.attempts.length, 1);
	assert.equal(blocked.attempts[0].receipt.code, "model_not_found");
	assert.equal(blocked.approved, false);
	assert.equal(blocked.proposal.payload.model, "atlas-core");

	await click("Approve fallback");
	await status("Fallback applied");
	assert.match(await text("#effective"), /atlas-core/);
	const approved = await audit();
	assert.deepEqual(approved.attempts.map(a => a.receipt.status), [404, 200]);
	assert.deepEqual(approved.effective, blocked.proposal.payload);
	assert.equal(approved.approved, true);
	await page.getByLabel("Reasoning effort").selectOption("low");
	await status("Awaiting approval");
	const edited = await audit();
	assert.equal(edited.effective, null);
	assert.equal(edited.proposal.payload.reasoning_effort, "low");

	await click("Stale catalog");
	assert.doesNotMatch(await text("#listed"), /atlas-pro/);
	const cached = await audit();
	assert.equal(cached.catalog.stale, true);
	assert.equal(cached.effective.model, "atlas-pro");
	await click("Refresh catalog");
	await status("Resolved");
	assert.match(await text("#listed"), /atlas-pro/);
	assert.match(await text("#trace"), /Catalog refreshed/);
	const fresh = await audit();
	assert.equal(fresh.catalog.stale, false);
	assert.equal(fresh.catalog.refreshedFrom, cached.catalog.version);
	assert.deepEqual(fresh.attempts, cached.attempts);

	await click("Unsupported tier");
	await status("Tier omitted");
	assert.match(await text("#trace"), /Priority tier omitted/);
	assert.match(await text("#effective"), /omitted/);
	const omitted = await audit();
	assert.equal(omitted.requested.service_tier, "priority");
	assert.ok(!Object.hasOwn(omitted.attempts[0].payload, "service_tier"));
	assert.ok(!Object.hasOwn(omitted.effective, "service_tier"));
	assert.equal(omitted.attempts[0].omissions[0].reason, "unsupported");

	await click("Model not found");
	await click("Refresh catalog");
	await status("Awaiting approval");
	const missing = await audit();
	assert.equal(missing.attempts[0].receipt.status, 404);
	assert.equal(missing.attempts.length, 1);
	assert.equal(missing.effective, null);
	await click("Exact match");
	await status("Resolved");
	const exact = await audit();
	assert.deepEqual(exact.effective, exact.requested);
	await page.getByLabel("Requested model").selectOption("atlas-lite");
	await page.getByLabel("Service tier").selectOption("standard");
	await page.getByLabel("Advertised catalog").selectOption("v1.2");
	await page.getByLabel("Execution receipt").selectOption("missing");
	await status("Awaiting approval");
	await click("Reset");
	assert.deepEqual(await audit(), blocked);

	assert.deepEqual(errors, []);
	const external = requests.filter(request => !request.startsWith(url));
	assert.deepEqual(external, []);
	await page.close();
	return {
		viewport, http: response.status(), requests: requests.length, externalRequests: external.length,
		rejected: blocked.attempts[0].receipt, beforeApproval: blocked.effective,
		approved: approved.attempts[1], afterEdit: edited.effective,
		refreshed: [cached.catalog.version, fresh.catalog.version],
		omissions: omitted.attempts[0].omissions, tierResult: omitted.effective,
		missing: missing.attempts[0].receipt, exact: exact.effective, reset: "passed",
	};
}

async function run() {
	const browser = await chromium.launch({ channel: "chrome" });
	try {
		const results = [];
		for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
			results.push(await verify(browser, viewport));
		}
		console.log(JSON.stringify({
			url, verifiedAt: new Date().toISOString(), chrome: browser.version(), results,
		}, null, 2));
	} finally {
		await browser.close();
	}
}

run().catch(error => { console.error(error); process.exitCode = 1; });

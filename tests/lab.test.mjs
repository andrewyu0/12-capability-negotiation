import test from "node:test";
import assert from "node:assert/strict";
import {
	approve, catalogs, edit, efforts, latest, models, receipts, refresh, resolve, start, tiers,
} from "../lab.mjs";

test("refresh replaces stale evidence without changing the request or receipt", () => {
	const state = start("stale");
	const before = resolve(state);
	assert.equal(before.catalog.stale, true);
	assert.equal(before.catalog.advertised["atlas-pro"], undefined);
	assert.equal(before.effective.model, "atlas-pro");

	const after = resolve(refresh(state));
	assert.equal(after.catalog.refreshedFrom, before.catalog.version);
	assert.equal(after.catalog.version, latest);
	assert.equal(after.catalog.stale, false);
	assert.ok(after.catalog.advertised["atlas-pro"]);
	assert.deepEqual(after.requested, before.requested);
	assert.deepEqual(after.attempts, before.attempts);
	assert.deepEqual(after.effective, before.effective);
	assert.deepEqual(resolve(state), before);
});

test("an advertised model can be rejected by the receipt", () => {
	const result = resolve(start("mismatch"));
	assert.ok(result.catalog.advertised[result.requested.model]);
	assert.deepEqual(result.attempts[0].receipt, {
		model: "atlas-pro", status: 404, code: "model_not_found",
	});
	assert.equal(result.effective, null);
});

test("a missing model stays blocked across resolution and refresh until approved", () => {
	const state = start("missing");
	for (const candidate of [state, refresh(state), refresh(refresh(state))]) {
		const result = resolve(candidate);
		assert.equal(result.catalog.advertised["atlas-legacy"], undefined);
		assert.equal(result.attempts.length, 1);
		assert.equal(result.proposal.payload.model, "atlas-core");
		assert.equal(result.approved, false);
		assert.equal(result.effective, null);
	}
});

test("approval preserves the rejection and authorizes only the displayed fallback", () => {
	const state = start("mismatch");
	const before = resolve(state);
	const approved = approve(state);
	const after = resolve(approved);
	assert.equal(after.approved, true);
	assert.deepEqual(after.attempts[0], before.attempts[0]);
	assert.equal(after.attempts.length, 2);
	assert.deepEqual(after.attempts[1].payload, before.proposal.payload);
	assert.deepEqual(after.attempts[1].receipt, {
		model: "atlas-core", status: 200, code: "accepted",
	});
	assert.deepEqual(after.effective, {
		model: "atlas-core", reasoning_effort: "high", service_tier: "priority",
	});
	assert.deepEqual(approve(approved), approved);
	assert.equal(resolve(state).effective, null);
});

test("edits and changed catalog versions invalidate previous approval", () => {
	const approved = approve(start("mismatch"));
	for (const [key, value] of Object.entries({
		model: "atlas-lite", effort: "low", tier: "standard", catalog: "v1.2", receipt: "accepted",
	})) {
		const changed = edit(approved, key, value);
		assert.equal(changed.approval, null);
		assert.equal(resolve(changed).attempts.length, 1);
		assert.equal(resolve({ ...changed, approval: approved.approval }).approved, false);
	}
	const cached = approve(edit(start("mismatch"), "catalog", "v1.2"));
	assert.equal(resolve(refresh(cached)).effective, null);
});

test("unsupported priority is absent from the payload and explicitly recorded", () => {
	const result = resolve(start("tier"));
	assert.equal(result.requested.service_tier, "priority");
	assert.deepEqual(result.attempts[0].omissions, [
		{ field: "service_tier", requested: "priority", reason: "unsupported", model: "atlas-lite" },
	]);
	assert.deepEqual(result.attempts[0].payload, { model: "atlas-lite", reasoning_effort: "medium" });
	assert.deepEqual(result.effective, result.attempts[0].payload);
});

test("a proposed tier omission is visible before consent and recorded after it", () => {
	const state = edit(edit(start("mismatch"), "catalog", "v1.2"), "model", "atlas-core");
	const { proposal } = resolve(state);
	assert.equal(proposal.payload.model, "atlas-lite");
	assert.equal(proposal.omissions[0].requested, "priority");
	assert.ok(!Object.hasOwn(proposal.payload, "service_tier"));
	assert.deepEqual(resolve(approve(state)).attempts[1].omissions, proposal.omissions);
});

test("every fixture combination preserves effort, logs omissions and requires consent", () => {
	for (const model of models) for (const effort of efforts) for (const tier of tiers)
	for (const catalog of Object.keys(catalogs)) for (const receipt of Object.keys(receipts)) {
		const inputs = { model, effort, tier, catalog, receipt };
		const state = { ...start("match"), inputs };
		const result = resolve(state);
		assert.deepEqual(resolve(state), result);
		assert.equal(result.attempts.length, 1);
		assert.equal(result.approved, false);
		if (receipt === "accepted") {
			assert.equal(result.effective.model, model);
			assert.equal(result.proposal, null);
			assert.equal(approve(state), state);
		} else {
			assert.equal(result.effective, null);
			assert.notEqual(result.proposal.payload.model, model);
		}
		const final = resolve(approve(state));
		for (const { payload, omissions } of final.attempts) {
			assert.equal(payload.reasoning_effort, effort);
			if (Object.hasOwn(payload, "service_tier")) {
				assert.equal(payload.service_tier, tier);
				assert.equal(omissions.length, 0);
			} else {
				assert.equal(omissions[0].requested, tier);
				assert.ok(!catalogs[catalog][payload.model].includes(tier));
			}
		}
		assert.deepEqual(final.effective, final.attempts.at(-1).payload);
	}
});

// All fixtures live here. Catalog membership is advisory, receipts are decisive.
export const models = ["atlas-pro", "atlas-core", "atlas-lite", "atlas-legacy"];
export const efforts = ["low", "medium", "high"];
export const tiers = ["standard", "priority"];
export const catalogs = {
	"v1.2": { "atlas-core": tiers, "atlas-lite": ["standard"] },
	"v1.3": { "atlas-pro": tiers, "atlas-core": tiers, "atlas-lite": ["standard"] },
};
export const latest = "v1.3";

const accepted = { status: 200, code: "accepted" };
const missing = { status: 404, code: "model_not_found" };
export const receipts = { missing, accepted };

const base = { model: "atlas-pro", effort: "high", tier: "priority", catalog: latest, receipt: "accepted" };
export const scenarios = {
	mismatch: { ...base, receipt: "missing" },
	stale: { ...base, catalog: "v1.2" },
	tier: { ...base, model: "atlas-lite", effort: "medium" },
	missing: { ...base, model: "atlas-legacy", receipt: "missing", tier: "standard" },
	match: base,
};

export function start(scenario) {
	return { inputs: { ...scenarios[scenario] }, refreshedFrom: null, approval: null };
}

export function edit(state, field, value) {
	const inputs = { ...state.inputs, [field]: value };
	return { inputs, refreshedFrom: field === "catalog" ? null : state.refreshedFrom, approval: null };
}

export function refresh(state) {
	const { catalog } = state.inputs;
	const next = catalog === latest ? state : edit(state, "catalog", latest);
	return { ...next, refreshedFrom: state.refreshedFrom ?? catalog };
}

// Never guess a replacement tier. An unlisted model has unknown capabilities.
function prepare(model, request, advertised) {
	const supported = advertised[model];
	const payload = { model, reasoning_effort: request.reasoning_effort };
	const omissions = [];
	if (supported && !supported.includes(request.service_tier)) {
		omissions.push({ field: "service_tier", requested: request.service_tier, reason: "unsupported", model });
	} else {
		payload.service_tier = request.service_tier;
	}
	return { payload, omissions };
}

function approvalFor(inputs, proposal) {
	return { inputs: { ...inputs }, payload: proposal.payload };
}

// Proposing a payload never issues a receipt. Only an explicit approval does.
export function approve(state) {
	const { proposal } = resolve(state);
	if (!proposal || state.approval) return state;
	return { ...state, approval: approvalFor(state.inputs, proposal) };
}

export function resolve({ inputs, refreshedFrom, approval }) {
	const { model, effort, tier, catalog, receipt } = inputs;
	const requested = { model, reasoning_effort: effort, service_tier: tier };
	const advertised = catalogs[catalog];
	const attempt = prepare(model, requested, advertised);
	const primary = { ...attempt, receipt: { ...receipts[receipt], model } };
	const result = {
		requested,
		catalog: { version: catalog, stale: catalog !== latest, refreshedFrom, advertised },
		attempts: [primary],
		proposal: null,
		approved: false,
		effective: null,
	};

	if (primary.receipt.status === 200) {
		result.effective = primary.payload;
		return result;
	}

	// Pick the first listed alternative in this fixed order. Never retry implicitly.
	const alternate = ["atlas-core", "atlas-pro", "atlas-lite"].find(
		name => name !== model && Object.hasOwn(advertised, name),
	);
	if (!alternate) return result;
	result.proposal = prepare(alternate, requested, advertised);
	const required = approvalFor(inputs, result.proposal);
	if (JSON.stringify(approval) !== JSON.stringify(required)) return result;

	// An independent synthetic fixture accepts the one approved alternative.
	result.approved = true;
	const fallback = { ...result.proposal, receipt: { ...accepted, model: alternate } };
	result.attempts.push(fallback);
	result.effective = fallback.payload;
	return result;
}

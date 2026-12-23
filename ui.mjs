import {
	approve, catalogs, edit, efforts, latest, models, receipts, refresh, resolve, start, tiers,
} from "./lab.mjs";

const $ = selector => document.querySelector(selector);
const buttons = document.querySelectorAll("[data-scenario]");
const cap = value => value[0].toUpperCase() + value.slice(1);
const receiptLabel = receipt => receipt.status + " " + receipt.code;
let selected = "mismatch";
let state = start(selected);

function options(field, values, label) {
	const select = $("#" + field);
	for (const value of values) select.add(new Option(label(value), value));
	select.addEventListener("change", () => {
		state = edit(state, field, select.value);
		selected = null;
		render();
	});
}

options("model", models, value => value);
options("effort", efforts, cap);
options("tier", tiers, cap);
options("catalog", Object.keys(catalogs).reverse(), key =>
	key + (key === latest ? "  ·  Current" : "  ·  Cached"));
options("receipt", Object.keys(receipts), key => receipts[key].status + " · " + receipts[key].code);

function loadScenario(name) {
	selected = name;
	state = start(name);
	render();
}

for (const button of buttons) {
	button.addEventListener("click", () => loadScenario(button.dataset.scenario));
}
$("#reset").addEventListener("click", () => loadScenario("mismatch"));
$("#refresh").addEventListener("click", () => {
	state = refresh(state);
	render();
});

function element(tag, text, className) {
	const node = document.createElement(tag);
	if (text !== undefined) node.textContent = text;
	if (className) node.className = className;
	return node;
}

function icon(id) {
	const ns = "http://www.w3.org/2000/svg";
	const svg = document.createElementNS(ns, "svg");
	svg.classList.add("icon");
	svg.setAttribute("aria-hidden", "true");
	const use = document.createElementNS(ns, "use");
	use.setAttribute("href", "assets/icons.svg#" + id);
	svg.append(use);
	return svg;
}

function step(tone, symbol, title, ...parts) {
	const row = element("li", undefined, tone);
	const marker = element("span", undefined, "marker");
	marker.append(icon(symbol));
	const message = element("div", undefined, "message");
	const detail = element("p");
	detail.append(...parts);
	message.append(element("h3", title), detail);
	row.append(marker, message);
	$("#trace").append(row);
	return row;
}

const code = value => element("code", value);
function summary(payload) {
	const tier = payload.service_tier ? cap(payload.service_tier) + " tier" : "Priority omitted";
	return [code(payload.model), " · " + cap(payload.reasoning_effort) + " effort · " + tier];
}

function showTrace({ requested, catalog, attempts, proposal, approved }) {
	const [primary, fallback] = attempts;
	const listed = Object.hasOwn(catalog.advertised, requested.model);
	$("#trace").replaceChildren();

	step("blue", "terminal", "Request configured", ...summary(requested));
	const listing = [code(requested.model), listed ? " is listed in " : " is absent from ",
		"catalog " + catalog.version + "."];
	if (catalog.refreshedFrom) {
		const previous = catalog.refreshedFrom === catalog.version
			? "Already current. " : "Updated from " + catalog.refreshedFrom + ". ";
		step("blue", "refresh", "Catalog refreshed", previous, ...listing);
	} else if (catalog.stale) {
		step("amber", "clock", "Stale catalog", ...listing, " Refresh to check " + latest + ".");
	} else {
		step(listed ? "green" : "amber", listed ? "check" : "missing",
			listed ? "Model advertised" : "Model not advertised", ...listing);
	}

	if (primary.omissions.length) {
		step("amber", "alert", "Priority tier omitted", code(requested.model),
			" only supports standard. Removed ", code("service_tier"), " from the payload.");
	}

	if (primary.receipt.status === 200) {
		step("green", "check", "Execution accepted", code(receiptLabel(primary.receipt)),
			" confirms ", code(requested.model), " can run.");
		return;
	}

	step("red", "x", "Execution rejected", element("code", receiptLabel(primary.receipt), "error"),
		" for ", code(requested.model), ".");
	if (approved) {
		step("green", "branch", "Fallback approved", ...summary(fallback.payload));
		step("green", "check", "Fallback accepted", code(receiptLabel(fallback.receipt)),
			" confirms ", code(fallback.payload.model), " can run.");
	} else if (proposal) {
		const row = step("amber", "branch", "Fallback proposed", ...summary(proposal.payload));
		const button = element("button", "Approve fallback", "primary");
		button.append(icon("arrow"));
		button.addEventListener("click", () => {
			state = approve(state);
			render();
			$("#inspect").focus({ preventScroll: true });
		});
		row.append(button);
	}
}

function showResult({ effective, catalog, proposal, approved, attempts }) {
	let status = "Resolved";
	let tone = "green";
	if (!effective) {
		status = proposal ? "Awaiting approval" : "Blocked";
		tone = proposal ? "amber" : "red";
	} else if (approved) {
		status = "Fallback applied";
	} else if (attempts[0].omissions.length) {
		status = "Tier omitted";
		tone = "amber";
	} else if (catalog.stale) {
		status = "Stale catalog";
		tone = "amber";
	}

	$("#status").className = "status " + tone;
	$("#status").textContent = status;
	const output = $("#effective");
	output.replaceChildren();
	if (!effective) {
		output.append(element("span", "null", "empty"),
			element("span", proposal ? "// Awaiting fallback approval" : "// No fallback available", "comment"));
	} else {
		for (const [label, value] of [
			["Model", effective.model], ["Reasoning effort", effective.reasoning_effort],
			["Service tier", effective.service_tier],
		]) {
			const field = element("div");
			field.append(element("span", label), element("strong", value ?? "omitted", value ? "" : "empty"));
			output.append(field);
		}
	}
	$("#announcement").textContent = [...document.querySelectorAll("#trace .message")]
		.map(node => node.innerText).join(" ") + " " + status + ". " + output.innerText;
}

function render() {
	const result = resolve(state);
	for (const button of buttons) {
		button.setAttribute("aria-pressed", button.dataset.scenario === selected);
	}
	for (const [field, value] of Object.entries(state.inputs)) $("#" + field).value = value;
	$(".receipt-dot").classList.toggle("rejected", state.inputs.receipt === "missing");
	$("#listed").replaceChildren(...Object.keys(result.catalog.advertised).map(model =>
		element("li", model, model === result.requested.model ? "requested" : "")));
	showTrace(result);
	showResult(result);
}

$("#guide").addEventListener("click", () => $("#help").showModal());
$("#inspect").addEventListener("click", () => {
	$("#json").textContent = JSON.stringify(resolve(state), null, 2);
	$("#copy span").textContent = "Copy JSON";
	$("#audit").showModal();
	$("#json").scrollTop = 0;
});
for (const button of document.querySelectorAll("[data-close]")) {
	button.addEventListener("click", () => button.closest("dialog").close());
}
$("#copy").addEventListener("click", async () => {
	try {
		await navigator.clipboard.writeText($("#json").textContent);
		$("#copy span").textContent = "Copied";
	} catch {
		window.getSelection().selectAllChildren($("#json"));
		$("#copy span").textContent = "Text selected";
	}
});

render();

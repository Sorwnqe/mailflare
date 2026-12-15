import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

const mocks = {
	"next/server": "export const NextResponse = Response;",
	"@/lib/auth/cookies": "export const requireUser = () => globalThis.installPolicyUser;",
	"@/lib/cloudflare": "export const getEnv = () => ({});",
	"./generated-app-routes": `const handler = {
		POST: () => new Response(null, {status: 201}),
		DELETE: () => new Response(null, {status: 204}),
		GET: () => new Response(null, {status: 200}),
		PATCH: async request => Response.json(await request.json()),
	};
	export const appRoutes = {"app-email": Object.fromEntries(
		["mailboxes", "mailboxes/[id]", "mailboxes/[id]/aliases"].map(key => [key, handler]))};`,
};
const { outputFiles } = await build({
	entryPoints: ["src/plugins/app-routes.ts"], bundle: true, platform: "node", format: "esm", write: false,
	plugins: [{ name: "installation-policy-fixtures", setup(builder) {
		builder.onResolve({ filter: /.*/ }, ({path}) => Object.hasOwn(mocks, path) ? {path, namespace: "mock"} : undefined);
		builder.onLoad({ filter: /.*/, namespace: "mock" }, ({path}) => ({contents: mocks[path]}));
	} }],
});
const { appRoute } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));

test("only the primary administrator can provision or broaden mailbox addresses", async () => {
	const send = (key, method, body) => appRoute("app-email", key, method)(
		new Request("https://mailflare.example/api/mailboxes", {method, body: body && JSON.stringify(body)}),
		{params: Promise.resolve({id: "mailbox"})},
	);
	for (const role of ["user", "admin"]) {
		globalThis.installPolicyUser = {role, isPrimaryAdmin: false};
		assert.equal((await send("mailboxes", "POST")).status, 403);
		assert.equal((await send("mailboxes/[id]", "PATCH", {useAllDomains: true})).status, 403);
		for (const method of ["POST", "PATCH", "DELETE"]) assert.equal((await send("mailboxes/[id]/aliases", method)).status, 404);
		assert.equal((await send("mailboxes/[id]/aliases", "GET")).status, 200);
		assert.deepEqual(await (await send("mailboxes/[id]", "PATCH", {displayName: "Inbox"})).json(), {displayName: "Inbox"});
	}
	globalThis.installPolicyUser = {role: "admin", isPrimaryAdmin: true};
	assert.equal((await send("mailboxes", "POST")).status, 201);
	assert.equal((await send("mailboxes/[id]/aliases", "DELETE")).status, 204);
	assert.deepEqual(await (await send("mailboxes/[id]", "PATCH", {useAllDomains: true})).json(), {useAllDomains: true});
});

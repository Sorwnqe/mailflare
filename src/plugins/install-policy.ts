import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/cookies";
import { isPrimaryAdmin } from "@/lib/auth/admin";
import { getEnv } from "@/lib/cloudflare";

export async function checkAddressManagement(app: string, route: string, method: string, request: Request) {
	if (app !== "app-email") return;
	const aliases = route === "mailboxes/[id]/aliases" && ["POST", "PATCH", "DELETE"].includes(method);
	const create = route === "mailboxes" && method === "POST";
	const edit = route === "mailboxes/[id]" && method === "PATCH";
	if (!aliases && !create && !edit) return;

	const user = await requireUser(getEnv(), request);
	if (isPrimaryAdmin(user)) return;
	if (edit) {
		const body = await request.clone().json().catch(() => null);
		if (body?.useAllDomains !== true) return;
	}
	return NextResponse.json({ error: "Only the primary administrator can manage addresses" }, { status: aliases ? 404 : 403 });
}

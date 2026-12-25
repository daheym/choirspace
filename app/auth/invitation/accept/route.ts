import { ORGANIZATION_SETTINGS_ID } from "@/lib/organization/constants";
import { NextResponse } from "next/server";
import { createRouteHandlerClient } from "@/lib/supabase/server";
import {
  buildOrganizationRootPath,
} from "@/lib/access/organization-route";
import { isWriteFreezeActive, writeFreezeResponse } from "@/lib/write-freeze";

const invitationIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  if (isWriteFreezeActive()) {
    return writeFreezeResponse(request);
  }

  const { supabase, finalizeResponse } = await createRouteHandlerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user?.email) {
    return finalizeResponse(
      NextResponse.json({ error: "not_authenticated" }, { status: 401 }),
    );
  }

  const body = (await request.json().catch(() => null)) as
    | { invitationId?: unknown }
    | null;
  const invitationId =
    typeof body?.invitationId === "string" ? body.invitationId : "";

  if (!invitationIdPattern.test(invitationId)) {
    return finalizeResponse(
      NextResponse.json({ error: "invitation_invalid" }, { status: 400 }),
    );
  }

  const { data, error } = await supabase.rpc("accept_member_invitation", {
    target_invitation_id: invitationId,
  });

  if (error) {
    const normalizedMessage = error.message.toLowerCase();

    // `accept_member_invitation` looks the invitation up by
    // `auth_user_id = <caller>`, so "was not found" is the same answer for a
    // link that belongs to somebody else and for an id that exists nowhere.
    // Both get the one message that is true either way and tells the recipient
    // what to do -- open the link again as the invited address. Nothing about
    // the invited identity, or about whether any account exists, is disclosed.
    if (normalizedMessage.includes("invitation was not found")) {
      return finalizeResponse(
        NextResponse.json(
          { error: "invitation_wrong_account" },
          { status: 403 },
        ),
      );
    }

    // The RPC folds cancelled, expired, and never-delivered invitations into
    // one ineligibility message. They share an outcome for the recipient: the
    // link is spent and an administrator has to send a new one.
    const expired =
      normalizedMessage.includes("expired") ||
      normalizedMessage.includes("cancelled") ||
      normalizedMessage.includes("not eligible for acceptance");

    return finalizeResponse(
      NextResponse.json(
        { error: expired ? "invitation_expired" : "invitation_invalid" },
        { status: expired ? 410 : 400 },
      ),
    );
  }

  const accepted = data?.[0];
  if (!accepted) {
    return finalizeResponse(
      NextResponse.json({ error: "invitation_invalid" }, { status: 400 }),
    );
  }

  const response = NextResponse.json({
    destination: accepted.requires_password_setup
      ? "/account-setup"
      : buildOrganizationRootPath(ORGANIZATION_SETTINGS_ID),
  });
  return finalizeResponse(response);
}

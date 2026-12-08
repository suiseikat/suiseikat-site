import { driveUser, driveBody, driveJson, driveFailure, driveGrants, driveAccounts, grantDrive } from "@/lib/file-drive";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try { driveUser(request, true); return driveJson({ users: driveGrants(), accounts: driveAccounts() }); }
  catch (error) { return driveFailure(error); }
}
export async function POST(request: Request) {
  try {
    driveUser(request, true);
    const body = await driveBody(request);
    grantDrive(driveUser(request, true), body.id, body.enabled);
    return driveJson({ ok: true });
  } catch (error) { return driveFailure(error); }
}


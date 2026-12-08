import { changeFolders, driveBody, driveFailure, driveJson, driveUser } from "@/lib/file-drive";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    driveUser(request);
    const body = await driveBody(request);
    return driveJson(changeFolders(driveUser(request), body), body.action === "create" ? 201 : 200);
  } catch (error) { return driveFailure(error); }
}

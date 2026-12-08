import { sessionUser } from "@/lib/session";
import { driveAllowed, driveJson, driveUser, driveBody, driveFailure, driveListOptions, listDrive, createUpload } from "@/lib/file-drive";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const viewer = sessionUser(request);
    if (!viewer || viewer.disabled) return driveJson({ error: "请先登录。", allowed: false }, 401);
    if (!driveAllowed(viewer)) return driveJson({ allowed: false, admin: false });
    const { query, page, folder, directoriesOnly } = driveListOptions(request);
    return driveJson({ allowed: true, admin: viewer.role === "admin", canOrganize: true, ...listDrive(viewer, query, page, folder, directoriesOnly) });
  } catch (error) { return driveFailure(error); }
}
export async function POST(request: Request) {
  try {
    driveUser(request);
    const body = await driveBody(request);
    return driveJson(createUpload(driveUser(request), body), 201);
  } catch (error) { return driveFailure(error); }
}


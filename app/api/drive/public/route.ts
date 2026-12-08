import { driveFailure, driveJson, driveListOptions, listPublicDrive } from "@/lib/file-drive";
import { sessionUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { query, page, folder, directoriesOnly } = driveListOptions(request);
    return driveJson(listPublicDrive(query, page, folder, sessionUser(request), directoriesOnly));
  } catch (error) { return driveFailure(error); }
}

import { driveJson, driveFailure, shareInfo } from "@/lib/file-drive";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  try { return driveJson(shareInfo((await context.params).token)); }
  catch (error) { return driveFailure(error); }
}


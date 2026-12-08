import { downloadFile, driveFailure } from "@/lib/file-drive";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ token: string }> };
export async function GET(request: Request, context: Context) {
  try { return downloadFile(request, (await context.params).token, true); }
  catch (error) { return driveFailure(error); }
}
export const HEAD = GET;


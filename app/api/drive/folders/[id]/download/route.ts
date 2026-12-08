import { downloadFolder, driveFailure } from "@/lib/file-drive";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { return await downloadFolder(request, (await params).id); }
  catch (error) { return driveFailure(error); }
}

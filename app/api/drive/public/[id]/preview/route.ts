import { driveFailure, previewFile } from "@/lib/file-drive";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { return await previewFile(request, (await params).id, true); }
  catch (error) { return driveFailure(error); }
}

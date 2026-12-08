import { driveUser, driveBody, driveJson, driveFailure, appendUpload, changeFile, deleteFile } from "@/lib/file-drive";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };
export async function PUT(request: Request, context: Context) {
  try { return await appendUpload(request, (await context.params).id); }
  catch (error) { return driveFailure(error); }
}
export async function PATCH(request: Request, context: Context) {
  try {
    driveUser(request);
    const body = await driveBody(request);
    return driveJson({ file: changeFile(driveUser(request), (await context.params).id, body) });
  } catch (error) { return driveFailure(error); }
}
export async function DELETE(request: Request, context: Context) {
  try { deleteFile(driveUser(request), (await context.params).id); return driveJson({ ok: true }); }
  catch (error) { return driveFailure(error); }
}


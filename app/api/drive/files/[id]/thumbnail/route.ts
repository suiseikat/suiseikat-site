import { thumbnail, driveFailure } from "@/lib/file-drive";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request:Request,context:{params:Promise<{id:string}>}){try{return await thumbnail(request,(await context.params).id);}catch(error){return driveFailure(error);}}

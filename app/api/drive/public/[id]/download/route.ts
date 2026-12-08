import {downloadFile,driveFailure} from "@/lib/file-drive";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(request:Request,context:{params:Promise<{id:string}>}){try{return downloadFile(request,(await context.params).id,false,true);}catch(e){return driveFailure(e);}}
export const HEAD=GET;

import { sessionUser } from "@/lib/session";
import { readingBody, readingHeaders } from "@/lib/reading-request";
import { deleteConfig, getConfig, saveConfig } from "@/lib/companion-ai";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const safe = (owner: string) => { const value = getConfig(owner); return value ? { provider: value.provider, model: value.model, configured: true } : null; };
export async function GET(request: Request) {
  const user = sessionUser(request); if (!user || user.disabled) return Response.json({error:"请先登录。"},{status:401,headers:readingHeaders});
  return Response.json({ personal:safe(`user:${user.id}`), sharedAvailable:!!getConfig("shared"), shared:user.role === "admin" ? safe("shared") : undefined, isAdmin:user.role === "admin" },{headers:readingHeaders});
}
export async function PUT(request: Request) {
  const user=sessionUser(request); if(!user || user.disabled) return Response.json({error:"请先登录。"},{status:401,headers:readingHeaders});
  try { const body=await readingBody(request); if(body.scope !== "personal" && body.scope !== "shared") throw new Error("设置范围不正确。"); if(body.scope === "shared" && user.role !== "admin") return Response.json({error:"只有管理员可以设置共享配置。"},{status:403,headers:readingHeaders});
    saveConfig(body.scope === "shared" ? "shared" : `user:${user.id}`,body.provider,body.model,body.apiKey); return Response.json({ok:true},{headers:readingHeaders});
  } catch(error) {return Response.json({error:error instanceof Error && error.message.includes("有效") ? error.message : "保存失败，请检查输入后重试。"},{status:400,headers:readingHeaders});}
}
export async function DELETE(request: Request) {
  const user=sessionUser(request); if(!user || user.disabled) return Response.json({error:"请先登录。"},{status:401,headers:readingHeaders});
  try { const body=await readingBody(request); if(body.scope !== "personal" && body.scope !== "shared") throw new Error(); if(body.scope === "shared" && user.role !== "admin") return Response.json({error:"权限不足。"},{status:403,headers:readingHeaders}); deleteConfig(body.scope === "shared" ? "shared" : `user:${user.id}`); return Response.json({ok:true},{headers:readingHeaders}); } catch {return Response.json({error:"删除失败。"},{status:400,headers:readingHeaders});}
}

import { readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { listNovels } from "@/lib/community-db";
import { buildCompleteShelfDocument, COMPLETE_SHELF_SOURCE_SHA256 } from "@/lib/complete-shelf-document";

export const runtime = "nodejs";

let sources: Promise<[string, string]> | undefined;
export async function GET() {
  try {
    if (process.env.NODE_ENV === "development") sources = undefined;
    sources ??= Promise.all([
      readFile(path.join(process.cwd(), "public/landing-pages/complete-shelf-v2.html"), "utf8"),
      readFile(path.join(process.cwd(), "public/landing-pages/complete-shelf-library-bridge.js"), "utf8"),
    ]).then(([html, bridge]) => {
      if (createHash("sha256").update(html).digest("hex") !== COMPLETE_SHELF_SOURCE_SHA256) throw new Error("Shelf source integrity check failed");
      return [html, bridge] as [string, string];
    }).catch(error => { sources = undefined; throw error; });
    const [canonical, bridge] = await sources;
    return new Response(buildCompleteShelfDocument(canonical, bridge, listNovels()), {
      headers: {
        "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
        "X-Frame-Options": "SAMEORIGIN", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
      },
    });
  } catch {
    return new Response("书架暂时不可用，请使用下方书库。", { status: 503 });
  }
}

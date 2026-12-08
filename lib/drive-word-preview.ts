import "server-only";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { load } from "cheerio";
import JSZip from "jszip";
import type { WordBlock } from "@/lib/drive-preview-types";

export const WORD_PREVIEW_LIMIT = 12 * 1024 * 1024;
const XML_LIMIT = 4 * 1024 * 1024;

export async function readWordPreview(file: string): Promise<WordBlock[]> {
  const zip = await JSZip.loadAsync(await readFile(file));
  const document = zip.file("word/document.xml");
  if (!document) throw new Error("Missing Word document");
  const stream = new Readable().wrap(document.nodeStream());
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > XML_LIMIT) throw new Error("Document text exceeds preview limit");
    chunks.push(chunk);
  }

  const xml = Buffer.concat(chunks).toString("utf8");
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("Unsupported XML document");
  const $ = load(xml, { xml: true });
  const local = (name: string) => name.split(":").at(-1);
  const body = $("*").filter((_, node) => "name" in node && local(node.name) === "body").first();
  if (!body.length) throw new Error("Missing Word body");
  type Node = (typeof body)[number];

  function children(node: Node, name: string) {
    return $(node).children().filter((_, child) => local(child.name) === name).toArray();
  }
  function paragraphText(node: Node) {
    return $(node).find("*").toArray().map(child => {
      const name = local(child.name);
      if (name === "tab") return "\t";
      if (name === "br" || name === "cr") return "\n";
      if (name !== "t") return "";
      return child.children.map(text => text.type === "text" ? text.data : "").join("");
    }).join("");
  }

  const blocks: WordBlock[] = [];
  for (const node of body.children().toArray()) {
    if (local(node.name) === "p") {
      const text = paragraphText(node);
      const props = children(node, "pPr")[0];
      const style = props && children(props, "pStyle")[0];
      const styleName = style && Object.entries(style.attribs).find(([key]) => local(key) === "val")?.[1];
      const kind = styleName && /^(heading|title|标题)/i.test(styleName) ? "heading" : props && children(props, "numPr").length ? "list" : "paragraph";
      blocks.push({ kind, text });
    } else if (local(node.name) === "tbl") {
      const rows = children(node, "tr").map(row => children(row, "tc").map(cell =>
        children(cell, "p").map(paragraphText).join("\n")
      ));
      blocks.push({ kind: "table", rows });
    }
  }
  return blocks;
}

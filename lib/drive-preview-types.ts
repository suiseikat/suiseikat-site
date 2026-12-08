export type PreviewFormat = "image" | "pdf" | "word";

export function previewFormat(name: string): PreviewFormat | null {
  if (/\.(png|jpe?g|webp|gif|avif)$/i.test(name)) return "image";
  if (/\.pdf$/i.test(name)) return "pdf";
  if (/\.docx$/i.test(name)) return "word";
  return null;
}

export type WordBlock =
  | { kind: "paragraph" | "heading" | "list"; text: string }
  | { kind: "table"; rows: string[][] };

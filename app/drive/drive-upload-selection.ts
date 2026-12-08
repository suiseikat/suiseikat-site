type UploadFile = { file: File; directories: string[] };
export type UploadSelection = { files: UploadFile[]; emptyDirectories: string[][] };

export function pickedFiles(files: FileList | null): UploadSelection {
  return { files: Array.from(files ?? []).map(file => ({ file, directories: file.webkitRelativePath.split("/").slice(0, -1) })), emptyDirectories: [] };
}

export async function droppedFiles(transfer: DataTransfer): Promise<UploadSelection> {
  const fallback = pickedFiles(transfer.files);
  const entries = Array.from(transfer.items).filter(item => item.kind === "file").map(item => item.webkitGetAsEntry?.());
  if (entries.length === 0 || entries.some(entry => !entry)) return fallback;

  const selection: UploadSelection = { files: [], emptyDirectories: [] };
  async function visit(entry: FileSystemEntry, parent: string[]) {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      selection.files.push({ file, directories: parent });
    } else if (entry.isDirectory) {
      const directories = [...parent, entry.name];
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      let count = 0;
      while (true) {
        const children = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
        if (!children.length) break;
        count += children.length;
        for (const child of children) await visit(child, directories);
      }
      if (count === 0) selection.emptyDirectories.push(directories);
    }
  }

  for (const entry of entries) if (entry) await visit(entry, []);
  return selection;
}

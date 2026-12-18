export type DroppedEntry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (resolve: (file: File) => void, reject: (error: unknown) => void) => void;
  createReader?: () => {
    readEntries: (
      resolve: (entries: DroppedEntry[]) => void,
      reject: (error: unknown) => void,
    ) => void;
  };
};

const MAX_FOLDER_FILES = 200;
const MAX_FOLDER_ENTRIES = 2000;

export class FolderReadError extends Error {
  constructor() {
    super('The dropped folder could not be read.');
    this.name = 'FolderReadError';
  }
}

export function folderNotRead(notify: (title: string, options: {description: string}) => void) {
  notify("Couldn't read that folder", {
    description: 'Nothing was imported. Choose the files inside it instead.',
  });
}

// Chrome: lists a dropped folder as a File, whose upload fails like a lost connection.
export async function filesInFolders(folders: readonly DroppedEntry[]): Promise<File[]> {
  const files: File[] = [];
  let seen = 0;
  const visit = async (entry: DroppedEntry): Promise<void> => {
    if (files.length >= MAX_FOLDER_FILES || entry.name.startsWith('.')) return;
    if (entry.isFile && entry.file) {
      files.push(await new Promise<File>((resolve, reject) => entry.file!(resolve, reject)));
    } else if (entry.isDirectory && entry.createReader) {
      const reader = entry.createReader();
      const children: DroppedEntry[] = [];
      // File and Directory Entries API: readEntries hands out entries in batches and ends with an empty one.
      for (;;) {
        const batch = await new Promise<DroppedEntry[]>((resolve, reject) =>
          reader.readEntries(resolve, reject),
        );
        if (batch.length === 0) break;
        seen += batch.length;
        if (seen > MAX_FOLDER_ENTRIES) throw new FolderReadError();
        children.push(...batch);
      }
      children.sort((first, second) => first.name.localeCompare(second.name));
      for (const child of children) await visit(child);
    }
  };
  for (const folder of folders) await visit(folder);
  return files;
}

// https://html.spec.whatwg.org/multipage/dnd.html#the-drag-data-store: a drop's items are readable only while its event
// is handled.
export function droppedFiles(dataTransfer: DataTransfer | null): Promise<File[]> {
  if (!dataTransfer) return Promise.resolve([]);
  const plain: File[] = [];
  const folders: DroppedEntry[] = [];
  const items = Array.from(dataTransfer.items ?? []).filter((item) => item.kind === 'file');
  if (items.length === 0) return Promise.resolve(Array.from(dataTransfer.files));
  for (const item of items) {
    const entry = item.webkitGetAsEntry?.() as DroppedEntry | null | undefined;
    if (entry?.isDirectory) folders.push(entry);
    else {
      const file = item.getAsFile();
      if (file) plain.push(file);
    }
  }
  if (folders.length === 0) return Promise.resolve(plain);
  return filesInFolders(folders).then(
    (inside) => [...plain, ...inside],
    () => {
      throw new FolderReadError();
    },
  );
}

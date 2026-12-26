import {type DragEvent, useEffect, useRef, useState} from 'react';

import {droppedFiles} from '../utils/dropped-files';
import {dragHasFiles} from './drop-files';

export function useFileChoice({
  onFiles,
  onFolderUnread,
}: {
  onFiles: (files: File[]) => void;
  onFolderUnread: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  // https://html.spec.whatwg.org/multipage/dnd.html#dndevents: dragenter and dragleave fire for every child crossed.
  const depth = useRef(0);
  const latestDrop = useRef(0);
  const latest = useRef({onFiles, onFolderUnread});
  useEffect(() => {
    latest.current = {onFiles, onFolderUnread};
  }, [onFiles, onFolderUnread]);
  useEffect(
    () => () => {
      latestDrop.current += 1;
    },
    [],
  );

  // apps/web/docs/file-import.md, "File import screens": the picker accepts any extension.
  const input = (
    <input
      ref={inputRef}
      type='file'
      multiple
      hidden
      data-testid='bank-import-file-input'
      onChange={(event) => {
        const files = Array.from(event.target.files ?? []);
        latestDrop.current += 1;
        // https://html.spec.whatwg.org/multipage/input.html#file-upload-state-(type=file): choosing the same file
        // again fires no change.
        event.target.value = '';
        if (files.length > 0) onFiles(files);
      }}
    />
  );

  const dropTarget = {
    onDragEnter: (event: DragEvent) => {
      if (!dragHasFiles(event)) return;
      event.preventDefault();
      depth.current += 1;
      setOver(true);
    },
    onDragOver: (event: DragEvent) => {
      if (!dragHasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    },
    onDragLeave: () => {
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setOver(false);
    },
    onDrop: (event: DragEvent) => {
      if (!dragHasFiles(event)) return;
      event.preventDefault();
      depth.current = 0;
      setOver(false);
      const drop = ++latestDrop.current;
      droppedFiles(event.dataTransfer).then(
        (files) => {
          if (drop === latestDrop.current && files.length > 0) latest.current.onFiles(files);
        },
        () => {
          if (drop === latestDrop.current) latest.current.onFolderUnread();
        },
      );
    },
  };

  return {input, browse: () => inputRef.current!.click(), over, dropTarget};
}

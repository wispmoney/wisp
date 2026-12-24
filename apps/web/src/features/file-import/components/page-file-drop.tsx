import {FileUp} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';

import {notice} from '@/components/core/notice';

import {droppedFiles, folderNotRead} from '../utils/dropped-files';
import {IMPORT_TILE} from '../utils/import-tile';
import {dragHasFiles, useCanDropFiles} from './drop-files';

export function PageFileDrop({
  enabled,
  onFiles,
}: {
  enabled: boolean;
  onFiles: (files: File[]) => void;
}) {
  const canDrop = useCanDropFiles();
  const active = enabled && canDrop;
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const latestOnFiles = useRef(onFiles);
  useEffect(() => {
    latestOnFiles.current = onFiles;
  }, [onFiles]);

  useEffect(() => {
    let stale = false;
    let latestDrop = 0;
    const reset = () => {
      depth.current = 0;
      setDragging(false);
    };
    const onEnter = (event: DragEvent) => {
      if (!active || !dragHasFiles(event)) return;
      depth.current += 1;
      setDragging(true);
    };
    const onLeave = (event: DragEvent) => {
      if (!active || !dragHasFiles(event)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDragging(false);
    };
    const onOver = (event: DragEvent) => {
      if (!dragHasFiles(event) || event.defaultPrevented) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = active ? 'copy' : 'none';
    };
    const onDrop = (event: DragEvent) => {
      if (!dragHasFiles(event)) return;
      const taken = event.defaultPrevented;
      event.preventDefault();
      reset();
      if (taken) return;
      if (!active) return;
      const drop = ++latestDrop;
      droppedFiles(event.dataTransfer).then(
        (files) => {
          if (!stale && drop === latestDrop && files.length > 0) latestOnFiles.current(files);
        },
        () => {
          if (!stale && drop === latestDrop) folderNotRead(notice.failure);
        },
      );
    };
    if (!active) reset();
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
    return () => {
      stale = true;
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [active]);

  if (!dragging) return null;
  return (
    <div
      data-testid='bank-import-page-drop'
      className='pointer-events-none absolute inset-0 z-30 rounded-lg border-2 border-dashed border-ring bg-background/95'
    >
      <div className='sticky top-1/3 grid justify-items-center gap-3 py-16 text-center'>
        <span aria-hidden='true' className={IMPORT_TILE}>
          <FileUp strokeWidth={2} />
        </span>
        <p className='text-body font-medium'>Drop to import</p>
      </div>
    </div>
  );
}

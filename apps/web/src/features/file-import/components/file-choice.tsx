import {FileUp, Info} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {toast} from 'sonner';

import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {cn} from '@/utils/cn';

import {droppedFiles, folderNotRead} from '../utils/dropped-files';
import {fileNameTail, formatFileSize} from '../utils/import-format';
import {IMPORT_TILE} from '../utils/import-tile';
import {dragHasFiles, useCanDropFiles} from './drop-files';
import {SupportedFiles} from './supported-files';

// apps/web/docs/file-import.md, "File import screens": the picker accepts any extension.
export function FileChoice({
  onFiles,
  disabled,
}: {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const canDrop = useCanDropFiles();
  const [over, setOver] = useState(false);
  // https://html.spec.whatwg.org/multipage/dnd.html#dndevents: dragenter and dragleave fire for every child crossed.
  const depth = useRef(0);
  const latestDrop = useRef(0);
  const latest = useRef({onFiles});
  useEffect(() => {
    latest.current = {onFiles};
    if (disabled) latestDrop.current += 1;
  }, [onFiles, disabled]);
  useEffect(
    () => () => {
      latestDrop.current += 1;
    },
    [],
  );

  const chooseButton = (
    <Button
      type='button'
      variant='outline'
      disabled={disabled}
      onClick={() => input.current?.click()}
      className={cn(!canDrop && 'w-full')}
    >
      {canDrop ? 'Choose files' : 'Choose the file'}
    </Button>
  );

  return (
    <div className='grid grid-cols-1 gap-3'>
      <input
        ref={input}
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
      {canDrop ? (
        <div
          role='group'
          aria-label='Drop statement files here'
          data-testid='bank-import-drop-area'
          data-over={over || undefined}
          onDragEnter={(event) => {
            if (!dragHasFiles(event)) return;
            event.preventDefault();
            depth.current += 1;
            setOver(true);
          }}
          onDragOver={(event) => {
            if (!dragHasFiles(event)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
          }}
          onDragLeave={() => {
            depth.current = Math.max(0, depth.current - 1);
            if (depth.current === 0) setOver(false);
          }}
          onDrop={(event) => {
            if (!dragHasFiles(event)) return;
            event.preventDefault();
            depth.current = 0;
            setOver(false);
            if (disabled) return;
            const drop = ++latestDrop.current;
            droppedFiles(event.dataTransfer).then(
              (files) => {
                if (drop === latestDrop.current && files.length > 0) latest.current.onFiles(files);
              },
              () => {
                if (drop === latestDrop.current) folderNotRead(toast.error);
              },
            );
          }}
          className={cn(
            'grid min-h-40 place-content-center justify-items-center gap-2 rounded-md border border-dashed p-4 text-center transition-colors',
            over && 'border-ring bg-accent',
          )}
        >
          <span aria-hidden='true' className={IMPORT_TILE}>
            <FileUp strokeWidth={2} />
          </span>
          <p className='text-body font-medium'>Drop statement files here</p>
          <p className='text-body-small text-muted-foreground'>or</p>
          {chooseButton}
        </div>
      ) : (
        <>
          <Alert>
            <Info aria-hidden='true' />
            <AlertDescription>
              Banking apps usually can&apos;t export a statement, but your bank&apos;s website can.
              Open it in your browser, download the file, then choose it here.
            </AlertDescription>
          </Alert>
          {chooseButton}
        </>
      )}
      <div className='flex flex-wrap items-center justify-between gap-x-3'>
        <p className='text-body-small text-pretty text-muted-foreground'>
          Statement files from your bank, several at once or in a zip.
        </p>
        <SupportedFiles />
      </div>
    </div>
  );
}

export function FileList({files}: {files: readonly File[]}) {
  return (
    <ul aria-label='Chosen files' className='divide-y rounded-md border'>
      {files.map((file, index) => {
        const {head, tail} = fileNameTail(file.name);
        return (
          <li
            key={`${index}:${file.name}`}
            className='flex min-h-11 items-center justify-between gap-3 px-3 py-2 text-body'
          >
            <span title={file.name} className='flex min-w-0'>
              <span className='truncate'>{head}</span>
              <span className='shrink-0 whitespace-pre'>{tail}</span>
            </span>
            <span className='shrink-0 numeric text-body-small text-muted-foreground'>
              {formatFileSize(file.size)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Firefox: reads a download's blob URL after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

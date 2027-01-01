export type Preview = {
  press: (x: number, y: number) => void;
  focusFirst: () => void;
  leave: () => void;
};

declare global {
  interface Window {
    openPreview?: () => Promise<Preview>;
  }
}

export type Preview = {
  press: (x: number, y: number) => void;
  focusFirst: () => void;
};

declare global {
  interface Window {
    openPreview?: () => Promise<Preview>;
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Silnik PDFium z paczki EmbedPDF (paczka nie publikuje typów głównego modułu). */
declare module '@embedpdf/engine-runtime-wasm32' {
  const start: (opcje?: { locateFile?: (plik: string) => string }) => Promise<any>;
  export default start;
}

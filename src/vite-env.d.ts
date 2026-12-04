/// <reference types="vite/client" />

declare const __IS_SINGLE_FILE_BUILD__: boolean | undefined;

declare module 'pdfjs-dist/build/pdf.worker.min.mjs' {
  export const WorkerMessageHandler: unknown;
}

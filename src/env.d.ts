// Vite asset imports, e.g. `import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url"`.
declare module "*?url" {
  const url: string;
  export default url;
}

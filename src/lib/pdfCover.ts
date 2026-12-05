/**
 * Renderiza únicamente la Página 1 de un archivo PDF en un `<canvas>` oculto
 * usando `pdfjs-dist` (sin OCR) y devuelve una imagen PNG de alta calidad.
 */
export async function renderPdfFirstPageToPngBlob(
  file: File,
  canvas: HTMLCanvasElement
): Promise<Blob | null> {
  try {
    const [pdfjs, workerModule] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]);

    pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;

    const buffer = await file.arrayBuffer();
    const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
    const pdf = await loadingTask.promise;

    try {
      const page = await pdf.getPage(1);
      const baseViewport = page.getViewport({ scale: 1 });
      const targetWidth = 960;
      const scale = Math.max(
        1.2,
        Math.min(2.4, targetWidth / Math.max(1, baseViewport.width))
      );
      const viewport = page.getViewport({ scale });

      const width = Math.max(1, Math.round(viewport.width));
      const height = Math.max(1, Math.round(viewport.height));
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
      }

      await page.render({
        canvas,
        viewport,
        background: 'rgb(255, 255, 255)',
      }).promise;

      return await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((blob) => resolve(blob), 'image/png', 0.92);
      });
    } finally {
      await pdf.cleanup();
      await loadingTask.destroy();
    }
  } catch {
    return null;
  }
}

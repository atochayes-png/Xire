import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { createWorker, OEM, type Worker as TesseractWorker } from 'tesseract.js';

// Configura el worker de PDF.js compatible con Vite (bundle local en cliente)
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface MediaExtractionProgress {
  fileIndex: number;
  totalFiles: number;
  fileName: string;
  fileType: 'pdf' | 'image';
  label: string;
  percent: number;
}

export interface MediaFileExtractionSummary {
  fileName: string;
  fileType: 'pdf' | 'image';
  pagesOrImages: number;
  charCount: number;
  emptyWarning: boolean;
}

export interface MediaExtractionResult {
  combinedText: string;
  summaries: MediaFileExtractionSummary[];
}

interface PdfPositionedItem {
  raw: string;
  trimmed: string;
  x: number;
  endX: number;
  y: number;
  fontSize: number;
}

export function esArchivoPdf(file: File): boolean {
  return (
    file.type === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf')
  );
}

export function esArchivoImagenOcr(file: File): boolean {
  if (
    file.type === 'image/jpeg' ||
    file.type === 'image/png' ||
    file.type === 'image/webp'
  ) {
    return true;
  }
  return /\.(jpe?g|png|webp)$/i.test(file.name);
}

export function esArchivoMediaSoportado(file: File): boolean {
  return esArchivoPdf(file) || esArchivoImagenOcr(file);
}

function reconstruirLineasDeItemsPdf(items: PdfPositionedItem[]): string {
  if (items.length === 0) return '';

  // Ordenar de arriba hacia abajo (en PDF el eje Y crece hacia arriba)
  const sortedByY = [...items].sort((a, b) => b.y - a.y || a.x - b.x);

  const rows: { y: number; avgFont: number; items: PdfPositionedItem[] }[] = [];

  for (const item of sortedByY) {
    let targetRow = rows[rows.length - 1];
    if (targetRow) {
      const tolerance = Math.max(
        3,
        Math.min(targetRow.avgFont, item.fontSize) * 0.45
      );
      if (Math.abs(item.y - targetRow.y) <= tolerance) {
        const count = targetRow.items.length;
        targetRow.y = (targetRow.y * count + item.y) / (count + 1);
        targetRow.avgFont = (targetRow.avgFont * count + item.fontSize) / (count + 1);
        targetRow.items.push(item);
        continue;
      }
    }

    rows.push({
      y: item.y,
      avgFont: item.fontSize,
      items: [item],
    });
  }

  const lines: string[] = [];

  for (const row of rows) {
    const rowItems = [...row.items].sort((a, b) => a.x - b.x);
    let line = '';
    let prev: PdfPositionedItem | null = null;

    for (const curr of rowItems) {
      if (!prev) {
        line = curr.trimmed;
        prev = curr;
        continue;
      }

      const gap = curr.x - prev.endX;
      const avgFont = (prev.fontSize + curr.fontSize) / 2;
      const colGapThreshold = Math.max(12, avgFont * 1.35);
      const wordGapThreshold = Math.max(1.5, avgFont * 0.16);

      if (gap > colGapThreshold) {
        if (!line.endsWith('|')) {
          line += ' | ';
        } else {
          line += ' ';
        }
        line += curr.trimmed;
      } else if (
        gap > wordGapThreshold ||
        /\s$/.test(prev.raw) ||
        /^\s/.test(curr.raw)
      ) {
        line += ` ${curr.trimmed}`;
      } else {
        line += curr.trimmed;
      }

      prev = curr;
    }

    const normalized = line
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\s*\|\s*/g, ' | ')
      .trim();

    if (normalized) {
      lines.push(normalized);
    }
  }

  return lines.join('\n');
}

async function extraerTextoDePdf(
  file: File,
  onPageProgress?: (page: number, totalPages: number) => void
): Promise<{ text: string; numPages: number }> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
  });

  const pdf = await loadingTask.promise;
  try {
    const numPages = pdf.numPages;
    const pageTexts: string[] = [];

    for (let pageNum = 1; pageNum <= numPages; pageNum += 1) {
      onPageProgress?.(pageNum, numPages);
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();

      const positioned: PdfPositionedItem[] = [];
      for (const rawItem of content.items) {
        if (!('str' in rawItem) || typeof rawItem.str !== 'string') continue;
        const raw = rawItem.str.replace(/\u00A0/g, ' ');
        const trimmed = raw.trim();
        if (!trimmed) continue;

        const transform = Array.isArray(rawItem.transform)
          ? rawItem.transform
          : [1, 0, 0, 1, 0, 0];
        const x = Number(transform[4]) || 0;
        const y = Number(transform[5]) || 0;
        const fontSize = Math.max(
          Math.abs(Number(transform[3]) || 0),
          Math.abs(Number(transform[0]) || 0),
          Number(rawItem.height) || 0,
          10
        );
        const width = Math.max(0, Number(rawItem.width) || 0);

        positioned.push({
          raw,
          trimmed,
          x,
          endX: x + width,
          y,
          fontSize,
        });
      }

      const pageText = reconstruirLineasDeItemsPdf(positioned);
      if (pageText) {
        pageTexts.push(pageText);
      }
      page.cleanup();
    }

    return {
      text: pageTexts.join('\n'),
      numPages,
    };
  } finally {
    await pdf.cleanup();
    await loadingTask.destroy();
  }
}

/**
 * Extrae texto de una lista de archivos PDF (con PDF.js) e imágenes JPG/PNG/WEBP (con Tesseract.js en español)
 * 100% en el navegador del cliente, reportando progreso real.
 */
export async function extraerTextoDeArchivosMedia(
  files: File[],
  onProgress?: (progress: MediaExtractionProgress) => void
): Promise<MediaExtractionResult> {
  if (files.length === 0) {
    return { combinedText: '', summaries: [] };
  }

  const totalFiles = files.length;
  const textSections: string[] = [];
  const summaries: MediaFileExtractionSummary[] = [];

  let ocrWorker: TesseractWorker | null = null;
  let activeOcrContext: { fileIndex: number; fileName: string } | null = null;

  try {
    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      const fileIndex = i + 1;

      if (esArchivoPdf(file)) {
        onProgress?.({
          fileIndex,
          totalFiles,
          fileName: file.name,
          fileType: 'pdf',
          label: `Leyendo PDF (${file.name})...`,
          percent: 0,
        });

        const { text, numPages } = await extraerTextoDePdf(
          file,
          (page, totalPages) => {
            const pct =
              totalPages > 0 ? Math.round((page / totalPages) * 100) : 100;
            onProgress?.({
              fileIndex,
              totalFiles,
              fileName: file.name,
              fileType: 'pdf',
              label: `Leyendo PDF pág. ${page} de ${totalPages}... ${pct}%`,
              percent: pct,
            });
          }
        );

        const cleanText = text.trim();
        summaries.push({
          fileName: file.name,
          fileType: 'pdf',
          pagesOrImages: numPages,
          charCount: cleanText.length,
          emptyWarning: cleanText.length === 0,
        });

        if (cleanText) {
          textSections.push(
            totalFiles > 1 ? `### ${file.name}\n${cleanText}` : cleanText
          );
        }
        continue;
      }

      if (esArchivoImagenOcr(file)) {
        activeOcrContext = { fileIndex, fileName: file.name };

        if (!ocrWorker) {
          onProgress?.({
            fileIndex,
            totalFiles,
            fileName: file.name,
            fileType: 'image',
            label: 'Preparando lector OCR en español... 0%',
            percent: 0,
          });

          ocrWorker = await createWorker('spa', OEM.LSTM_ONLY, {
            logger: (msg) => {
              if (!activeOcrContext) return;
              const rawPct = Math.max(
                0,
                Math.min(100, Math.round((msg.progress ?? 0) * 100))
              );
              const isRecognizing = msg.status === 'recognizing text';
              onProgress?.({
                fileIndex: activeOcrContext.fileIndex,
                totalFiles,
                fileName: activeOcrContext.fileName,
                fileType: 'image',
                label: isRecognizing
                  ? `Leyendo imagen... ${rawPct}%`
                  : `Preparando OCR en español... ${rawPct}%`,
                percent: rawPct,
              });
            },
          });
        }

        onProgress?.({
          fileIndex,
          totalFiles,
          fileName: file.name,
          fileType: 'image',
          label: 'Leyendo imagen... 0%',
          percent: 0,
        });

        const result = await ocrWorker.recognize(file);
        const cleanText = (result.data.text ?? '')
          .replace(/\r\n?/g, '\n')
          .trim();

        onProgress?.({
          fileIndex,
          totalFiles,
          fileName: file.name,
          fileType: 'image',
          label: 'Leyendo imagen... 100%',
          percent: 100,
        });

        summaries.push({
          fileName: file.name,
          fileType: 'image',
          pagesOrImages: 1,
          charCount: cleanText.length,
          emptyWarning: cleanText.length === 0,
        });

        if (cleanText) {
          textSections.push(
            totalFiles > 1 ? `### ${file.name}\n${cleanText}` : cleanText
          );
        }

        activeOcrContext = null;
      }
    }
  } finally {
    if (ocrWorker) {
      await ocrWorker.terminate();
    }
  }

  return {
    combinedText: textSections.join('\n\n'),
    summaries,
  };
}

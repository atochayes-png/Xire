import {
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileImage,
  FileSpreadsheet,
  FileText,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  ScanText,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  buildAtributosExtraConVariantes,
  descargarPlantillaCatalogoCSV,
  parsearArchivoCatalogo,
  parsearTextoCatalogo,
  type CatalogoImportDraftRow,
} from '@/lib/catalogo';
import {
  esArchivoMediaSoportado,
  extraerTextoDeArchivosMedia,
  type MediaExtractionProgress,
  type MediaFileExtractionSummary,
} from '@/lib/catalogoMedia';
import { formatearMonedaMXN } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { ProductoVariante } from '@/types/database';

interface ImportarCatalogoModalProps {
  empresaId: string;
  categoriasExistentes: string[];
  onClose: () => void;
  onImported: () => Promise<void>;
}

interface VarianteDraft {
  uid: string;
  etiqueta: string;
  precio: string;
}

const CATEGORIAS_COMUNES = [
  'General',
  'Dama',
  'Caballero',
  'Unisex',
  'Pizzas',
  'Alimentos',
  'Bebidas',
  'Postres',
  'Servicios',
  'Productos',
  'Paquetes',
];

function nuevaVarianteDraft(etiqueta = '', precio = ''): VarianteDraft {
  return {
    uid: `var-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    etiqueta,
    precio,
  };
}

export function ImportarCatalogoModal({
  empresaId,
  categoriasExistentes,
  onClose,
  onImported,
}: ImportarCatalogoModalProps) {
  const [activeTab, setActiveTab] = useState<'texto' | 'archivo' | 'media'>('texto');

  // Entrada Pestaña A (Pegado Inteligente)
  const [textoCrudo, setTextoCrudo] = useState('');
  const [defaultCategoria, setDefaultCategoria] = useState('General');
  const [defaultPrecio, setDefaultPrecio] = useState('');

  // Entrada Pestaña B (Excel / CSV)
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [archivoNombre, setArchivoNombre] = useState<string | null>(null);
  const [parsingFile, setParsingFile] = useState(false);

  // Entrada Pestaña C (PDF o Imagen con OCR)
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const [mediaDragging, setMediaDragging] = useState(false);
  const [parsingMedia, setParsingMedia] = useState(false);
  const [mediaProgress, setMediaProgress] =
    useState<MediaExtractionProgress | null>(null);
  const [mediaSummaries, setMediaSummaries] = useState<
    MediaFileExtractionSummary[]
  >([]);
  const [mediaExtractedText, setMediaExtractedText] = useState('');
  const [mediaTextOpen, setMediaTextOpen] = useState(false);

  // Tabla de revisión editable
  const [draftRows, setDraftRows] = useState<CatalogoImportDraftRow[]>([]);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  // Asignador masivo de variantes (colapsable)
  const [variantesOpen, setVariantesOpen] = useState(false);
  const [variantesDraft, setVariantesDraft] = useState<VarianteDraft[]>([
    nuevaVarianteDraft('30 ml · 33%', '119'),
    nuevaVarianteDraft('60 ml · 42%', '249'),
    nuevaVarianteDraft('100 ml · 50%', '399'),
  ]);

  const categoriasSugeridas = useMemo(() => {
    const set = new Set<string>(CATEGORIAS_COMUNES);
    for (const c of categoriasExistentes) {
      if (c && c !== 'Todas') set.add(c);
    }
    return Array.from(set);
  }, [categoriasExistentes]);

  const variantesValidasPreview = useMemo<ProductoVariante[]>(() => {
    const result: ProductoVariante[] = [];
    for (const v of variantesDraft) {
      const etiqueta = v.etiqueta.trim();
      const precio = Number(v.precio);
      if (etiqueta && Number.isFinite(precio) && precio >= 0) {
        result.push({
          etiqueta,
          precio: Math.round(precio * 100) / 100,
        });
      }
    }
    return result;
  }, [variantesDraft]);

  function handleProcesarTexto() {
    setErrorMsg(null);
    setInfoMsg(null);

    if (!textoCrudo.trim()) {
      setErrorMsg('Pega al menos una línea de productos o menú para procesar.');
      return;
    }

    const precioBaseNum = defaultPrecio.trim() === '' ? 0 : Number(defaultPrecio);
    if (!Number.isFinite(precioBaseNum) || precioBaseNum < 0) {
      setErrorMsg('El precio base por defecto debe ser un número mayor o igual a 0.');
      return;
    }

    const parsed = parsearTextoCatalogo(
      textoCrudo,
      defaultCategoria.trim() || 'General',
      precioBaseNum
    );

    if (parsed.length === 0) {
      setErrorMsg(
        'No se detectaron productos válidos en el texto. Verifica que no sean solo encabezados o números aislados.'
      );
      return;
    }

    setDraftRows(parsed);
    setInfoMsg(
      `Se detectaron ${parsed.length} ${
        parsed.length === 1 ? 'producto listo' : 'productos listos'
      } para revisar.`
    );
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setInfoMsg(null);
    setParsingFile(true);
    setArchivoNombre(file.name);

    try {
      const precioBaseNum = defaultPrecio.trim() === '' ? 0 : Number(defaultPrecio);
      const safePrecio =
        Number.isFinite(precioBaseNum) && precioBaseNum >= 0 ? precioBaseNum : 0;

      const { rows, skipped } = await parsearArchivoCatalogo(
        file,
        defaultCategoria.trim() || 'General',
        safePrecio
      );

      if (rows.length === 0) {
        setErrorMsg(
          'No se encontraron filas con nombre de producto. Asegúrate de usar la columna "nombre" o "producto" (puedes descargar la plantilla CSV).'
        );
      } else {
        setDraftRows(rows);
        setInfoMsg(
          `Archivo "${file.name}" procesado: ${rows.length} ${
            rows.length === 1 ? 'producto detectado' : 'productos detectados'
          }${skipped > 0 ? ` (${skipped} filas vacías omitidas)` : ''}.`
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `No se pudo leer el archivo: ${err.message}`
          : 'No se pudo procesar el archivo Excel/CSV.'
      );
    } finally {
      setParsingFile(false);
    }
  }

  function aplicarTextoExtraidoATabla(
    texto: string,
    origenEtiqueta?: string
  ): number {
    const precioBaseNum = defaultPrecio.trim() === '' ? 0 : Number(defaultPrecio);
    if (!Number.isFinite(precioBaseNum) || precioBaseNum < 0) {
      setErrorMsg(
        'El precio base por defecto debe ser un número mayor o igual a 0.'
      );
      return 0;
    }

    const parsed = parsearTextoCatalogo(
      texto,
      defaultCategoria.trim() || 'General',
      precioBaseNum
    );

    if (parsed.length === 0) {
      setDraftRows([]);
      setErrorMsg(
        'Se extrajo texto, pero no se detectaron productos válidos. Puedes revisar y ajustar el texto extraído en el acordeón de abajo.'
      );
      setMediaTextOpen(true);
      return 0;
    }

    setDraftRows(parsed);
    setInfoMsg(
      `${origenEtiqueta ? `${origenEtiqueta}: ` : ''}Se detectaron ${
        parsed.length
      } ${
        parsed.length === 1 ? 'producto listo' : 'productos listos'
      } para revisar.`
    );
    return parsed.length;
  }

  async function procesarArchivosMedia(fileList: FileList | File[]) {
    const allFiles = Array.from(fileList);
    if (allFiles.length === 0 || parsingMedia) return;

    const validFiles = allFiles.filter(esArchivoMediaSoportado);
    const rejectedCount = allFiles.length - validFiles.length;

    if (validFiles.length === 0) {
      setErrorMsg(
        'Formato no compatible. Sube archivos .pdf, .jpg, .jpeg, .png o .webp.'
      );
      return;
    }

    setErrorMsg(null);
    setInfoMsg(null);
    setParsingMedia(true);
    setMediaProgress(null);
    setMediaSummaries([]);

    try {
      const { combinedText, summaries } = await extraerTextoDeArchivosMedia(
        validFiles,
        (progress) => setMediaProgress(progress)
      );

      setMediaSummaries(summaries);
      setMediaExtractedText(combinedText);

      if (!combinedText.trim()) {
        setDraftRows([]);
        const hasEmptyPdf = summaries.some(
          (s) => s.fileType === 'pdf' && s.emptyWarning
        );
        setErrorMsg(
          hasEmptyPdf
            ? 'No se encontró texto seleccionable en el archivo (si tu PDF es escaneado como imagen, súbelo en JPG/PNG/WEBP para leerlo con OCR).'
            : 'No se pudo reconocer texto legible en los archivos seleccionados.'
        );
        return;
      }

      const resumenArchivos = `${validFiles.length} ${
        validFiles.length === 1 ? 'archivo procesado' : 'archivos procesados'
      }`;
      const detectados = aplicarTextoExtraidoATabla(combinedText, resumenArchivos);

      if (rejectedCount > 0 && detectados > 0) {
        setInfoMsg(
          `${resumenArchivos} (${rejectedCount} archivo(s) con formato no soportado omitidos): se detectaron ${detectados} productos listos para revisar.`
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Error al procesar PDF o imagen: ${err.message}`
          : 'No se pudieron leer los archivos PDF o imagen.'
      );
    } finally {
      setParsingMedia(false);
      setMediaProgress(null);
    }
  }

  async function handleMediaInputChange(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    const picked = Array.from(files);
    event.target.value = '';
    await procesarArchivosMedia(picked);
  }

  function handleMediaDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!parsingMedia) {
      setMediaDragging(true);
    }
  }

  function handleMediaDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setMediaDragging(false);
  }

  async function handleMediaDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setMediaDragging(false);
    if (parsingMedia) return;
    const files = event.dataTransfer?.files;
    if (files && files.length > 0) {
      await procesarArchivosMedia(files);
    }
  }

  function handleReprocesarTextoMedia() {
    setErrorMsg(null);
    setInfoMsg(null);
    if (!mediaExtractedText.trim()) {
      setErrorMsg('El texto extraído está vacío. Agrega al menos una línea de producto.');
      return;
    }
    aplicarTextoExtraidoATabla(mediaExtractedText, 'Texto ajustado');
  }

  function handleUpdateRow(
    uid: string,
    patch: Partial<CatalogoImportDraftRow>
  ) {
    setDraftRows((prev) =>
      prev.map((row) => (row.uid === uid ? { ...row, ...patch } : row))
    );
  }

  function handleRemoveRow(uid: string) {
    setDraftRows((prev) => prev.filter((row) => row.uid !== uid));
  }

  function handleAddEmptyRow() {
    setDraftRows((prev) => [
      ...prev,
      {
        uid: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        nombre: '',
        categoria: defaultCategoria.trim() || 'General',
        precio: Number(defaultPrecio) > 0 ? Number(defaultPrecio) : 0,
        descripcion: '',
        costo_insumo: 0,
        stock_actual: 0,
        controlar_stock: false,
        variantes: [],
      },
    ]);
  }

  function handleAddVarianteDraft() {
    setVariantesDraft((prev) => [...prev, nuevaVarianteDraft('', '')]);
  }

  function handleUpdateVarianteDraft(
    uid: string,
    field: 'etiqueta' | 'precio',
    value: string
  ) {
    setVariantesDraft((prev) =>
      prev.map((v) => (v.uid === uid ? { ...v, [field]: value } : v))
    );
  }

  function handleRemoveVarianteDraft(uid: string) {
    setVariantesDraft((prev) => prev.filter((v) => v.uid !== uid));
  }

  function handleAplicarVariantesATodos() {
    setErrorMsg(null);
    if (draftRows.length === 0) {
      setErrorMsg('Primero procesa o carga productos para aplicarles variantes.');
      return;
    }
    if (variantesValidasPreview.length === 0) {
      setErrorMsg(
        'Agrega al menos una variante válida con etiqueta y precio mayor o igual a 0.'
      );
      return;
    }

    const minPrecio = variantesValidasPreview.reduce(
      (min, v) => (v.precio < min ? v.precio : min),
      variantesValidasPreview[0].precio
    );

    setDraftRows((prev) =>
      prev.map((row) => ({
        ...row,
        precio: minPrecio,
        variantes: variantesValidasPreview.map((v) => ({ ...v })),
      }))
    );

    setInfoMsg(
      `Se aplicaron ${variantesValidasPreview.length} variantes a ${draftRows.length} productos (precio base actualizado a ${formatearMonedaMXN(
        minPrecio
      )}).`
    );
  }

  function handleQuitarVariantesATodos() {
    setDraftRows((prev) =>
      prev.map((row) => ({
        ...row,
        variantes: [],
      }))
    );
    setInfoMsg('Se removieron las variantes de la lista de revisión.');
  }

  async function handleConfirmImport() {
    if (importing || draftRows.length === 0) return;
    setErrorMsg(null);

    const invalidIndex = draftRows.findIndex(
      (row) => !row.nombre.trim() || !Number.isFinite(row.precio) || row.precio < 0
    );
    if (invalidIndex !== -1) {
      setErrorMsg(
        `Revisa el renglón #${invalidIndex + 1}: el nombre es obligatorio y el precio debe ser mayor o igual a 0.`
      );
      return;
    }

    setImporting(true);

    const payload = draftRows.map((row) => {
      const variantes = row.variantes.filter(
        (v) => v.etiqueta.trim() && Number.isFinite(v.precio) && v.precio >= 0
      );
      const precioBase =
        variantes.length > 0
          ? variantes.reduce(
              (min, v) => (v.precio < min ? v.precio : min),
              variantes[0].precio
            )
          : Math.round(Number(row.precio) * 100) / 100;

      return {
        empresa_id: empresaId,
        nombre: row.nombre.trim(),
        descripcion: row.descripcion.trim() || null,
        categoria: row.categoria.trim() || 'General',
        precio: precioBase,
        costo_insumo: Math.max(0, Math.round(Number(row.costo_insumo || 0) * 100) / 100),
        controlar_stock: Boolean(row.controlar_stock),
        stock_actual: row.controlar_stock
          ? Math.max(0, Math.floor(Number(row.stock_actual || 0)))
          : 0,
        atributos_extra: buildAtributosExtraConVariantes(null, variantes),
        activo: true,
      };
    });

    const { error } = await supabase.from('catalogo_items').insert(payload);

    if (error) {
      setErrorMsg(`No se pudo completar la importación: ${error.message}`);
      setImporting(false);
      return;
    }

    await onImported();
    setImporting(false);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/55 p-3 sm:p-5">
      <div className="my-4 flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900">
              Importar Catálogo Masivo
            </h3>
            <p className="text-xs text-slate-500">
              Carga decenas de productos en segundos pegando texto, subiendo Excel/CSV o extrayendo desde PDF e imágenes.
            </p>
          </div>
          <button
            type="button"
            disabled={importing || parsingMedia}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
            aria-label="Cerrar importador"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Pestañas */}
          <div className="flex w-fit max-w-full flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              disabled={parsingMedia}
              onClick={() => setActiveTab('texto')}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition disabled:opacity-60 ${
                activeTab === 'texto'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              Pegado Inteligente (WhatsApp, Word o PDF)
            </button>
            <button
              type="button"
              disabled={parsingMedia}
              onClick={() => setActiveTab('archivo')}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition disabled:opacity-60 ${
                activeTab === 'archivo'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Archivo Excel / CSV (.xlsx, .xls, .csv)
            </button>
            <button
              type="button"
              disabled={parsingMedia}
              onClick={() => setActiveTab('media')}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition disabled:opacity-60 ${
                activeTab === 'media'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ScanText className="h-3.5 w-3.5" />
              Subir PDF o Imagen (.pdf, .jpg, .png, .webp)
            </button>
          </div>

          {/* Valores por defecto opcionales */}
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Categoría por defecto (opcional)
              </label>
              <input
                type="text"
                list="xire-import-categorias-list"
                value={defaultCategoria}
                onChange={(e) => setDefaultCategoria(e.target.value)}
                placeholder="Ej. Dama, Caballero, Pizzas, General"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
              />
              <datalist id="xire-import-categorias-list">
                {categoriasSugeridas.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Precio base por defecto (MXN, si la línea no trae precio)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={defaultPrecio}
                onChange={(e) => setDefaultPrecio(e.target.value)}
                placeholder="Ej. 119 o 0"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
              />
            </div>
          </div>

          {/* Contenido de la pestaña */}
          {activeTab === 'texto' ? (
            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-slate-800">
                    Pega aquí tu menú, catálogo o lista de productos
                  </label>
                  <span className="text-[11px] text-slate-500">
                    1 producto por línea · separa notas con <code className="rounded bg-slate-100 px-1">|</code>, <code className="rounded bg-slate-100 px-1">-</code> o <code className="rounded bg-slate-100 px-1">:</code>
                  </span>
                </div>
                <textarea
                  rows={6}
                  value={textoCrudo}
                  onChange={(e) => setTextoCrudo(e.target.value)}
                  placeholder={`Ejemplo:\nPizza Pepperoni Grande $189\n212 VIP | FLORAL\nCorte de dama - $150\n1. Café Americano - 12 oz $45`}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white p-3.5 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-slate-500">
                  Ignora automáticamente líneas vacías, numeraciones sueltas y encabezados.
                </p>
                <button
                  type="button"
                  onClick={handleProcesarTexto}
                  className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Procesar texto
                </button>
              </div>
            </div>
          ) : activeTab === 'archivo' ? (
            <div className="space-y-3">
              <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-6 text-center">
                <FileSpreadsheet className="h-9 w-9 text-slate-400" />
                <p className="mt-2 text-sm font-semibold text-slate-800">
                  {archivoNombre
                    ? `Archivo seleccionado: ${archivoNombre}`
                    : 'Sube tu archivo Excel (.xlsx, .xls) o CSV (.csv)'}
                </p>
                <p className="mt-1 max-w-lg text-xs text-slate-500">
                  Columnas detectadas automáticamente: <strong>nombre/producto</strong>,{' '}
                  <strong>precio</strong>, <strong>categoria</strong>,{' '}
                  <strong>descripcion</strong>, <strong>costo/costo_insumo</strong> y{' '}
                  <strong>stock/stock_actual</strong>.
                </p>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                  onChange={(e) => void handleFileChange(e)}
                  className="hidden"
                />

                <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={parsingFile}
                    onClick={() => fileInputRef.current?.click()}
                    className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition disabled:opacity-60"
                  >
                    {parsingFile ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Leyendo archivo...
                      </>
                    ) : (
                      <>
                        <Upload className="h-3.5 w-3.5" />
                        Seleccionar archivo Excel / CSV
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={descargarPlantillaCatalogoCSV}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Descargar plantilla CSV
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div
                onDragOver={handleMediaDragOver}
                onDragLeave={handleMediaDragLeave}
                onDrop={(e) => void handleMediaDrop(e)}
                className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition ${
                  mediaDragging
                    ? 'border-sky-500 bg-sky-50/70'
                    : 'border-slate-300 bg-slate-50/70'
                }`}
              >
                <div className="flex items-center gap-2 text-slate-400">
                  <FileText className="h-8 w-8" />
                  <FileImage className="h-8 w-8" />
                </div>
                <p className="mt-2 text-sm font-semibold text-slate-800">
                  Arrastra y suelta aquí tus archivos PDF o imágenes, o selecciónalos
                </p>
                <p className="mt-1 max-w-xl text-xs text-slate-500">
                  Puedes subir <strong>1 o varios archivos a la vez</strong> (`.pdf`, `.jpg`, `.jpeg`, `.png`, `.webp`).
                  Todo se procesa 100% en tu navegador sin enviar archivos a servidores externos.
                </p>

                <input
                  ref={mediaInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleMediaInputChange(e)}
                  className="hidden"
                />

                <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={parsingMedia}
                    onClick={() => mediaInputRef.current?.click()}
                    className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition disabled:opacity-60"
                  >
                    {parsingMedia ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Procesando archivos...
                      </>
                    ) : (
                      <>
                        <Upload className="h-3.5 w-3.5" />
                        Seleccionar PDF o Imágenes
                      </>
                    )}
                  </button>
                </div>

                {/* Barra de progreso real para PDF / OCR */}
                {parsingMedia && mediaProgress && (
                  <div className="mt-4 w-full max-w-md rounded-xl border border-slate-200 bg-white p-3 text-left shadow-xs">
                    <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-800">
                      <span className="truncate">
                        {mediaProgress.totalFiles > 1
                          ? `Archivo ${mediaProgress.fileIndex}/${mediaProgress.totalFiles} · ${mediaProgress.fileName}`
                          : mediaProgress.fileName}
                      </span>
                      <span className="shrink-0 font-mono text-sky-700">
                        {mediaProgress.percent}%
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600">
                      {mediaProgress.label}
                    </p>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-sky-600 transition-all duration-200"
                        style={{ width: `${mediaProgress.percent}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Resumen de archivos procesados */}
                {!parsingMedia && mediaSummaries.length > 0 && (
                  <div className="mt-4 flex w-full max-w-2xl flex-wrap justify-center gap-1.5">
                    {mediaSummaries.map((item, idx) => (
                      <span
                        key={`${item.fileName}-${idx}`}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                          item.emptyWarning
                            ? 'border-amber-200 bg-amber-50 text-amber-800'
                            : 'border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        {item.fileType === 'pdf' ? (
                          <FileText className="h-3 w-3 text-rose-500" />
                        ) : (
                          <FileImage className="h-3 w-3 text-sky-600" />
                        )}
                        <span className="max-w-[180px] truncate">{item.fileName}</span>
                        <span className="text-slate-400">
                          {item.fileType === 'pdf'
                            ? `(${item.pagesOrImages} pág.)`
                            : '(OCR)'}
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Acordeón editable con el texto extraído */}
              {mediaExtractedText && (
                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <button
                    type="button"
                    onClick={() => setMediaTextOpen((prev) => !prev)}
                    className="flex w-full items-center justify-between gap-3 bg-slate-50 px-4 py-2.5 text-left transition hover:bg-slate-100/80"
                  >
                    <div className="flex items-center gap-2">
                      <ScanText className="h-4 w-4 shrink-0 text-sky-600" />
                      <div>
                        <p className="text-xs font-bold text-slate-900">
                          Texto extraído (editable para afinar detalles)
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Revisa o corrige algún carácter del PDF/OCR y vuelve a procesar si lo necesitas.
                        </p>
                      </div>
                    </div>
                    {mediaTextOpen ? (
                      <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                    )}
                  </button>

                  {mediaTextOpen && (
                    <div className="space-y-2.5 border-t border-slate-200 p-3.5">
                      <textarea
                        rows={6}
                        value={mediaExtractedText}
                        onChange={(e) => setMediaExtractedText(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500">
                          Usa <code className="rounded bg-slate-100 px-1">|</code> para separar columnas o notas.
                        </span>
                        <button
                          type="button"
                          onClick={handleReprocesarTextoMedia}
                          className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Reprocesar texto editado
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          {/* Mensajes de estado */}
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{infoMsg}</span>
            </div>
          )}

          {/* Asignador Masivo de Variantes (colapsable) */}
          {draftRows.length > 0 && (
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <button
                type="button"
                onClick={() => setVariantesOpen((prev) => !prev)}
                className="flex w-full items-center justify-between gap-3 bg-slate-50 px-4 py-3 text-left transition hover:bg-slate-100/80"
              >
                <div className="flex items-center gap-2">
                  <Layers className="text-brand-accent h-4 w-4 shrink-0" />
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Aplicar variantes / presentaciones de precio a todos (opcional)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Ideal para tamaños o concentraciones (ej. 30 ml · 33% → $119, 60 ml · 42% → $249).
                    </p>
                  </div>
                </div>
                {variantesOpen ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                )}
              </button>

              {variantesOpen && (
                <div className="space-y-3 border-t border-slate-200 p-4">
                  <div className="space-y-2">
                    {variantesDraft.map((v, idx) => (
                      <div
                        key={v.uid}
                        className="grid grid-cols-12 items-center gap-2"
                      >
                        <div className="col-span-7 sm:col-span-6">
                          <input
                            type="text"
                            value={v.etiqueta}
                            onChange={(e) =>
                              handleUpdateVarianteDraft(
                                v.uid,
                                'etiqueta',
                                e.target.value
                              )
                            }
                            placeholder={`Presentación #${idx + 1} (ej. 30 ml · 33%)`}
                            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500"
                          />
                        </div>
                        <div className="col-span-4 sm:col-span-4">
                          <div className="relative">
                            <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-slate-400">
                              $
                            </span>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={v.precio}
                              onChange={(e) =>
                                handleUpdateVarianteDraft(
                                  v.uid,
                                  'precio',
                                  e.target.value
                                )
                              }
                              placeholder="119"
                              className="w-full rounded-lg border border-slate-300 py-1.5 pr-2.5 pl-6 text-xs text-slate-900 outline-none focus:border-sky-500"
                            />
                          </div>
                        </div>
                        <div className="col-span-1 flex justify-end sm:col-span-2">
                          <button
                            type="button"
                            onClick={() => handleRemoveVarianteDraft(v.uid)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            aria-label="Eliminar variante"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleAddVarianteDraft}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Agregar presentación
                    </button>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleQuitarVariantesATodos}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                      >
                        Quitar variantes
                      </button>
                      <button
                        type="button"
                        onClick={handleAplicarVariantesATodos}
                        className="btn-brand-accent inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition"
                      >
                        <Layers className="h-3.5 w-3.5" />
                        Aplicar a todos ({draftRows.length})
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Tabla de Revisión Editable */}
          {draftRows.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  Revisión editable ({draftRows.length}{' '}
                  {draftRows.length === 1 ? 'producto' : 'productos'})
                </h4>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAddEmptyRow}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-3 w-3" />
                    Agregar renglón
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftRows([]);
                      setInfoMsg(null);
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50"
                  >
                    Limpiar lista
                  </button>
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200">
                <div className="max-h-80 overflow-auto">
                  <table className="w-full min-w-[680px] text-left text-xs">
                    <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="w-10 px-3 py-2.5 text-center">#</th>
                        <th className="px-3 py-2.5">Nombre *</th>
                        <th className="w-36 px-3 py-2.5">Categoría</th>
                        <th className="w-28 px-3 py-2.5">Precio (MXN)</th>
                        <th className="px-3 py-2.5">Descripción / Notas</th>
                        <th className="w-28 px-3 py-2.5">Variantes</th>
                        <th className="w-12 px-3 py-2.5 text-right">Quitar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {draftRows.map((row, idx) => (
                        <tr key={row.uid} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2 text-center font-mono text-[11px] text-slate-400">
                            {idx + 1}
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.nombre}
                              onChange={(e) =>
                                handleUpdateRow(row.uid, {
                                  nombre: e.target.value,
                                })
                              }
                              placeholder="Nombre del producto"
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 outline-none focus:border-sky-500"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              list="xire-import-categorias-list"
                              value={row.categoria}
                              onChange={(e) =>
                                handleUpdateRow(row.uid, {
                                  categoria: e.target.value,
                                })
                              }
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-sky-500"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={row.precio}
                              onChange={(e) =>
                                handleUpdateRow(row.uid, {
                                  precio: Number(e.target.value),
                                })
                              }
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 outline-none focus:border-sky-500"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={row.descripcion}
                              onChange={(e) =>
                                handleUpdateRow(row.uid, {
                                  descripcion: e.target.value,
                                })
                              }
                              placeholder="Opcional..."
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600 outline-none focus:border-sky-500"
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            {row.variantes.length > 0 ? (
                              <span
                                title={row.variantes
                                  .map((v) => `${v.etiqueta}: ${formatearMonedaMXN(v.precio)}`)
                                  .join(' · ')}
                                className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700"
                              >
                                <Layers className="h-3 w-3" />
                                {row.variantes.length} pres.
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                Precio único
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <button
                              type="button"
                              onClick={() => handleRemoveRow(row.uid)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              aria-label="Eliminar renglón"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <p className="text-xs text-slate-500">
            {draftRows.length > 0
              ? `Listo para insertar ${draftRows.length} ${
                  draftRows.length === 1 ? 'registro' : 'registros'
                } en tu catálogo.`
              : 'Procesa un texto o sube un archivo para continuar.'}
          </p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={importing || parsingMedia}
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={importing || parsingMedia || draftRows.length === 0}
              onClick={() => void handleConfirmImport()}
              className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60"
            >
              {importing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Importando...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Importar {draftRows.length}{' '}
                  {draftRows.length === 1 ? 'producto' : 'productos'}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

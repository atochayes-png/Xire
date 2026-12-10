import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Plus,
  RefreshCw,
  Replace,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { GIROS_CONFIG } from '@/config/girosConfig';
import { supabase } from '@/lib/supabase';
import type { GiroMaestro } from '@/types/database';
import {
  buildCatalogoUpsertKey,
  descargarPlantillaCatalogoCSV,
  descargarPlantillaCatalogoXLSX,
  MSG_MULTIPLES_PRECIOS,
  parsearArchivoCatalogoUniversal,
  resumirDraftRows,
  UNIVERSAL_CATALOG_HEADERS,
  type UniversalCatalogDraftRow,
} from '@/utils/plantillaCatalogo';

export type ModoImportacionCatalogo = 'upsert' | 'replace';

interface ImportarCatalogoModalProps {
  empresaId: string;
  giroMaestro: GiroMaestro;
  canDelete: boolean;
  categoriasExistentes: string[];
  initialFile?: File | null;
  onClose: () => void;
  onImported: (resumenMsg: string) => Promise<void>;
}

function isSpreadsheetFile(file: File): boolean {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return ext === 'xlsx' || ext === 'xls' || ext === 'csv';
}

const CATEGORIAS_BASE = [
  'General',
  'Alimentos',
  'Bebidas',
  'Abarrotes',
  'Limpieza',
  'Perfumería',
  'Servicios',
  'Paquetes',
  'Propiedades',
];

export function ImportarCatalogoModal({
  empresaId,
  giroMaestro,
  canDelete,
  categoriasExistentes,
  initialFile = null,
  onClose,
  onImported,
}: ImportarCatalogoModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const initialFileProcessedRef = useRef<File | null>(null);

  const [archivoNombre, setArchivoNombre] = useState<string | null>(null);
  const [hojaLeida, setHojaLeida] = useState<string>('');
  const [dragging, setDragging] = useState(false);
  const [parsingFile, setParsingFile] = useState(false);

  const [draftRows, setDraftRows] = useState<UniversalCatalogDraftRow[]>([]);
  const [soloAdvertencias, setSoloAdvertencias] = useState(false);
  const [modoImportacion, setModoImportacion] =
    useState<ModoImportacionCatalogo>('upsert');

  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const giroConfig = GIROS_CONFIG[giroMaestro];

  const categoriasSugeridas = useMemo(() => {
    const set = new Set<string>(CATEGORIAS_BASE);
    for (const c of categoriasExistentes) {
      if (c && c !== 'Todas') set.add(c);
    }
    for (const r of draftRows) {
      if (r.categoria.trim()) set.add(r.categoria.trim());
    }
    return Array.from(set);
  }, [categoriasExistentes, draftRows]);

  const resumen = useMemo(() => {
    let validCount = 0;
    let warningCount = 0;
    for (const row of draftRows) {
      if (row.esValida) validCount += 1;
      if (!row.esValida || row.advertencias.length > 0) warningCount += 1;
    }
    return { validCount, warningCount };
  }, [draftRows]);

  const rowsVisibles = useMemo(() => {
    if (!soloAdvertencias) return draftRows;
    return draftRows.filter((r) => !r.esValida || r.advertencias.length > 0);
  }, [draftRows, soloAdvertencias]);

  async function processSpreadsheetFile(file: File) {
    if (parsingFile) return;

    if (!isSpreadsheetFile(file)) {
      setErrorMsg(
        'Formato no compatible. Sube un archivo .xlsx, .xls o .csv basado en la Plantilla Universal XIRE.'
      );
      return;
    }

    setErrorMsg(null);
    setInfoMsg(null);
    setParsingFile(true);
    setArchivoNombre(file.name);
    setSoloAdvertencias(false);

    try {
      const result = await parsearArchivoCatalogoUniversal(file);
      setHojaLeida(result.hojaLeida);

      if (result.rows.length === 0) {
        setDraftRows([]);
        setErrorMsg(
          'No se detectaron filas con datos. Descarga la Plantilla Excel (.xlsx) para ver las 12 columnas universales.'
        );
      } else {
        setDraftRows(result.rows);
        setInfoMsg(
          `Archivo "${file.name}" leído (${
            result.hojaLeida || 'Hoja 1'
          }): ${result.validCount} ${
            result.validCount === 1
              ? 'artículo válido listo'
              : 'artículos válidos listos'
          } para importar, ${result.warningCount} ${
            result.warningCount === 1 ? 'fila' : 'filas'
          } con advertencia.`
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

  useEffect(() => {
    if (initialFile && initialFileProcessedRef.current !== initialFile) {
      initialFileProcessedRef.current = initialFile;
      void processSpreadsheetFile(initialFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile]);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    await processSpreadsheetFile(file);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!parsingFile) {
      setDragging(true);
    }
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
  }

  async function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
    if (parsingFile) return;
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      await processSpreadsheetFile(file);
    }
  }

  function handleUpdateRow(
    uid: string,
    patch: Partial<UniversalCatalogDraftRow>
  ) {
    setDraftRows((prev) => {
      const updated = prev.map((row) =>
        row.uid === uid ? { ...row, ...patch } : row
      );
      return resumirDraftRows(updated).rows;
    });
  }

  function handleRemoveRow(uid: string) {
    setDraftRows((prev) =>
      resumirDraftRows(prev.filter((row) => row.uid !== uid)).rows
    );
  }

  function handleAddEmptyRow() {
    setDraftRows((prev) => {
      const nextRow: UniversalCatalogDraftRow = {
        uid: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        filaOrigen: prev.length + 2,
        categoria: 'General',
        subcategoria: '',
        nombre: '',
        codigo_sku: '',
        precio: 0,
        precioRaw: '0',
        tipo: giroMaestro === 'citas' ? 'servicio' : 'producto',
        unidad: giroMaestro === 'citas' ? 'sesión' : 'pieza',
        stock_actual: null,
        stock_minimo: 0,
        duracion_min: giroMaestro === 'citas' ? 30 : 0,
        anticipo_sugerido: 0,
        descripcion_ia: '',
        sugerencia_upsell: '',
        disponible: true,
        imagen_url: '',
        esValida: false,
        advertencias: ['Falta Nombre'],
      };
      return resumirDraftRows([...prev, nextRow]).rows;
    });
  }

  async function handleConfirmImport() {
    if (importing) return;
    setErrorMsg(null);

    const validRows = draftRows.filter((row) => row.esValida);
    if (validRows.length === 0) {
      setErrorMsg(
        'No hay artículos válidos para importar. Corrige las filas marcadas con advertencia (Categoría, Nombre y Precio).'
      );
      return;
    }

    if (modoImportacion === 'replace' && !canDelete) {
      setErrorMsg(
        'Solo el Dueño o Administrador puede reemplazar el catálogo completo.'
      );
      return;
    }

    setImporting(true);

    // Desduplica dentro del archivo por (lower(trim(categoria)), lower(trim(subcategoria)), lower(trim(nombre)))
    const deduplicatedMap = new Map<string, UniversalCatalogDraftRow>();
    for (const row of validRows) {
      const key = buildCatalogoUpsertKey(
        row.categoria,
        row.nombre,
        row.subcategoria
      );
      deduplicatedMap.set(key, row);
    }
    const cleanRows = Array.from(deduplicatedMap.values());

    const buildRecordPayload = (row: UniversalCatalogDraftRow) => {
      const controlsStock = row.stock_actual !== null;
      const cleanCategoria = row.categoria.trim() || 'General';
      const cleanSubcategoria = row.subcategoria.trim() || null;
      const cleanNombre = row.nombre.trim();
      const cleanSku = row.codigo_sku.trim() || null;
      const cleanUnidad = row.unidad.trim() || 'pieza';
      const cleanDesc = row.descripcion_ia.trim();
      const cleanUpsell = row.sugerencia_upsell.trim();
      const cleanImagenUrl = row.imagen_url.trim() || null;

      return {
        empresa_id: empresaId,
        categoria: cleanCategoria,
        subcategoria: cleanSubcategoria,
        nombre: cleanNombre,
        codigo_sku: cleanSku,
        imagen_url: cleanImagenUrl,
        precio: Math.round(Number(row.precio) * 100) / 100,
        tipo: row.tipo,
        unidad: cleanUnidad,
        unidad_medida: cleanUnidad,
        stock_actual: controlsStock
          ? Math.max(0, Math.round(Number(row.stock_actual) * 100) / 100)
          : null,
        stock_minimo: Math.max(
          0,
          Math.round(Number(row.stock_minimo || 0) * 100) / 100
        ),
        controlar_stock: controlsStock,
        controlar_inventario: controlsStock,
        duracion_min: Math.max(0, Math.round(Number(row.duracion_min || 0))),
        anticipo_sugerido: Math.max(
          0,
          Math.round(Number(row.anticipo_sugerido || 0) * 100) / 100
        ),
        descripcion_ia: cleanDesc,
        descripcion: cleanDesc || null,
        sugerencia_upsell: cleanUpsell,
        disponible: Boolean(row.disponible),
        activo: Boolean(row.disponible),
      };
    };

    try {
      const CHUNK_SIZE = 100;

      if (modoImportacion === 'replace') {
        const { error: deleteError } = await supabase
          .from('catalogo_items')
          .delete()
          .eq('empresa_id', empresaId);

        if (deleteError) {
          setErrorMsg(
            `No se pudo limpiar el catálogo anterior: ${deleteError.message}`
          );
          setImporting(false);
          return;
        }

        const insertPayload = cleanRows.map(buildRecordPayload);
        for (let i = 0; i < insertPayload.length; i += CHUNK_SIZE) {
          const chunk = insertPayload.slice(i, i + CHUNK_SIZE);
          const { error: insertError } = await supabase
            .from('catalogo_items')
            .insert(chunk);

          if (insertError) {
            setErrorMsg(
              `Error al guardar el nuevo catálogo: ${insertError.message}`
            );
            setImporting(false);
            return;
          }
        }

        await onImported(
          `Catálogo reemplazado con ${insertPayload.length} ${
            insertPayload.length === 1 ? 'artículo' : 'artículos'
          }.`
        );
        setImporting(false);
        return;
      }

      // Modo 'upsert': Actualizar y agregar (sin duplicar, paginado para >1,000 SKUs)
      const existentes: {
        id: string;
        categoria: string | null;
        subcategoria?: string | null;
        nombre: string;
      }[] = [];
      let offset = 0;
      const PAGE_SIZE = 1000;
      while (true) {
        const { data: pageData, error: fetchError } = await supabase
          .from('catalogo_items')
          .select('id, categoria, subcategoria, nombre')
          .eq('empresa_id', empresaId)
          .range(offset, offset + PAGE_SIZE - 1);

        if (fetchError) {
          setErrorMsg(
            `No se pudo consultar el catálogo existente: ${fetchError.message}`
          );
          setImporting(false);
          return;
        }
        if (!pageData || pageData.length === 0) break;
        existentes.push(...pageData);
        if (pageData.length < PAGE_SIZE) break;
        offset += PAGE_SIZE;
      }

      const existingIdByKey = new Map<string, string>();
      for (const item of existentes) {
        const key = buildCatalogoUpsertKey(
          item.categoria ?? 'General',
          item.nombre,
          item.subcategoria ?? ''
        );
        if (!existingIdByKey.has(key)) {
          existingIdByKey.set(key, item.id);
        }
      }

      const toUpdate: (ReturnType<typeof buildRecordPayload> & { id: string })[] =
        [];
      const toInsert: ReturnType<typeof buildRecordPayload>[] = [];

      for (const row of cleanRows) {
        const key = buildCatalogoUpsertKey(
          row.categoria,
          row.nombre,
          row.subcategoria
        );
        const existingId = existingIdByKey.get(key);
        const record = buildRecordPayload(row);
        if (existingId) {
          toUpdate.push({ id: existingId, ...record });
        } else {
          toInsert.push(record);
        }
      }

      for (let i = 0; i < toUpdate.length; i += CHUNK_SIZE) {
        const chunk = toUpdate.slice(i, i + CHUNK_SIZE);
        const { error: updateError } = await supabase
          .from('catalogo_items')
          .upsert(chunk, { onConflict: 'id' });

        if (updateError) {
          setErrorMsg(
            `Error al actualizar artículos existentes: ${updateError.message}`
          );
          setImporting(false);
          return;
        }
      }

      for (let i = 0; i < toInsert.length; i += CHUNK_SIZE) {
        const chunk = toInsert.slice(i, i + CHUNK_SIZE);
        const { error: insertError } = await supabase
          .from('catalogo_items')
          .insert(chunk);

        if (insertError) {
          setErrorMsg(
            `Error al agregar artículos nuevos: ${insertError.message}`
          );
          setImporting(false);
          return;
        }
      }

      await onImported(
        `Importación completada: ${toUpdate.length} actualizados, ${toInsert.length} agregados sin duplicados.`
      );
      setImporting(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Error inesperado al importar: ${err.message}`
          : 'Ocurrió un error al guardar en Supabase.'
      );
      setImporting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/55 p-3 sm:p-5">
      <div className="my-4 flex max-h-[94vh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold text-slate-900">
                Importador Masivo Universal (12 Columnas)
              </h3>
              <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800">
                Giro: {giroConfig.nombre}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Vista previa editable, validación automática y actualización sin duplicados por Categoría + Subcategoría + Nombre.
            </p>
          </div>
          <button
            type="button"
            disabled={importing || parsingFile}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
            aria-label="Cerrar importador"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Paso 1: Descargar Plantilla Universal */}
          <section className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-1.5">
                <p className="text-xs font-bold uppercase tracking-wide text-sky-900">
                  1. Plantilla Universal XIRE ({giroConfig.nombre})
                </p>
                <p className="text-xs text-slate-600">
                  Solo <strong>Categoria</strong>, <strong>Nombre</strong> y{' '}
                  <strong>Precio</strong> son obligatorias. Incluye 3 ejemplos adaptados a tu giro y hoja de instrucciones.
                </p>
                <div className="flex flex-wrap gap-1">
                  {UNIVERSAL_CATALOG_HEADERS.map((col) => {
                    const required =
                      col === 'Categoria' ||
                      col === 'Nombre' ||
                      col === 'Precio';
                    return (
                      <code
                        key={col}
                        className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          required
                            ? 'border-sky-300 bg-white text-sky-900'
                            : 'border-slate-200 bg-white/80 text-slate-600'
                        }`}
                      >
                        {col}
                        {required ? '*' : ''}
                      </code>
                    );
                  })}
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => descargarPlantillaCatalogoXLSX(giroMaestro)}
                  className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-xs transition"
                >
                  <Download className="h-4 w-4" />
                  Descargar Plantilla Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => descargarPlantillaCatalogoCSV(giroMaestro)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Plantilla (.csv)
                </button>
              </div>
            </div>
          </section>

          {/* Paso 2: Subir Excel / CSV */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={(e) => void handleDrop(e)}
            className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-5 text-center transition ${
              dragging
                ? 'border-sky-500 bg-sky-50/70'
                : 'border-slate-300 bg-slate-50/70'
            }`}
          >
            <FileSpreadsheet className="h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm font-semibold text-slate-800">
              {archivoNombre
                ? `Archivo cargado: ${archivoNombre}${
                    hojaLeida ? ` (Hoja: ${hojaLeida})` : ''
                  }`
                : '2. Arrastra o selecciona tu catálogo Excel (.xlsx, .xls) o CSV (.csv)'}
            </p>
            <p className="mt-1 max-w-xl text-xs text-slate-500">
              Los encabezados se normalizan automáticamente (ignora mayúsculas y acentos) y limpia signos <code>$</code> o comas en precios.
            </p>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />

            <button
              type="button"
              disabled={parsingFile}
              onClick={() => fileInputRef.current?.click()}
              className="btn-brand-primary mt-3 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition disabled:opacity-60"
            >
              {parsingFile ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Analizando archivo...
                </>
              ) : (
                <>
                  <Upload className="h-3.5 w-3.5" />
                  {archivoNombre
                    ? 'Cargar otro archivo'
                    : 'Subir Catálogo Excel o CSV'}
                </>
              )}
            </button>
          </div>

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

          {/* Vista previa editable + resumen */}
          {draftRows.length > 0 && (
            <section className="space-y-3">
              {/* Resumen obligatorio */}
              <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {resumen.validCount}{' '}
                    {resumen.validCount === 1
                      ? 'artículo válido listo'
                      : 'artículos válidos listos'}{' '}
                    para importar
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                      resumen.warningCount > 0
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {resumen.warningCount}{' '}
                    {resumen.warningCount === 1 ? 'fila' : 'filas'} con
                    advertencia
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {resumen.warningCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setSoloAdvertencias((prev) => !prev)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                        soloAdvertencias
                          ? 'border-amber-400 bg-amber-100 text-amber-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {soloAdvertencias
                        ? 'Mostrar todas'
                        : `Ver solo advertencias (${resumen.warningCount})`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleAddEmptyRow}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Plus className="h-3 w-3" />
                    Agregar fila
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftRows([]);
                      setArchivoNombre(null);
                      setHojaLeida('');
                      setInfoMsg(null);
                      setErrorMsg(null);
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50"
                  >
                    Limpiar tabla
                  </button>
                </div>
              </div>

              {/* Modo de guardado: Upsert vs Reemplazar */}
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setModoImportacion('upsert')}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                    modoImportacion === 'upsert'
                      ? 'border-sky-500 bg-sky-50/70 ring-2 ring-sky-500/20'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      modoImportacion === 'upsert'
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <RefreshCw className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900">
                      Actualizar y agregar (sin duplicar)
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      Coincide por Categoría + Subcategoría + Nombre: actualiza precios, stock y notas de los existentes, y agrega los nuevos.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={!canDelete}
                  onClick={() => setModoImportacion('replace')}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition disabled:cursor-not-allowed disabled:opacity-55 ${
                    modoImportacion === 'replace'
                      ? 'border-rose-500 bg-rose-50/70 ring-2 ring-rose-500/20'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      modoImportacion === 'replace'
                        ? 'bg-rose-600 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Replace className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900">
                      Reemplazar catálogo completo
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      {canDelete
                        ? 'Elimina todos los artículos actuales del negocio y carga únicamente los válidos de este archivo.'
                        : 'Solo disponible para Dueño o Administrador.'}
                    </p>
                  </div>
                </button>
              </div>

              {/* Tabla de vista previa de 12 columnas */}
              <div className="overflow-hidden rounded-xl border border-slate-200">
                <div className="max-h-96 overflow-auto">
                  <table className="w-full min-w-[1620px] text-left text-xs">
                    <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="w-10 px-2.5 py-2.5 text-center">#</th>
                        <th className="w-44 px-2.5 py-2.5">Estado</th>
                        <th className="w-36 px-2.5 py-2.5">Categoria *</th>
                        <th className="w-36 px-2.5 py-2.5">Subcategoria</th>
                        <th className="w-48 px-2.5 py-2.5">Nombre *</th>
                        <th className="w-32 px-2.5 py-2.5">Codigo_SKU</th>
                        <th className="w-24 px-2.5 py-2.5">Precio *</th>
                        <th className="w-24 px-2.5 py-2.5">Unidad</th>
                        <th className="w-24 px-2.5 py-2.5">Stock_Actual</th>
                        <th className="w-24 px-2.5 py-2.5">Stock_Minimo</th>
                        <th className="w-56 px-2.5 py-2.5">Descripcion_IA</th>
                        <th className="w-44 px-2.5 py-2.5">Sugerencia_Upsell</th>
                        <th className="w-20 px-2.5 py-2.5 text-center">
                          Disponible
                        </th>
                        <th className="w-44 px-2.5 py-2.5">Imagen_URL</th>
                        <th className="w-10 px-2.5 py-2.5 text-right">Quitar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {rowsVisibles.map((row, idx) => {
                        const hasBlocking = !row.esValida;
                        const hasWarning = row.advertencias.length > 0;
                        return (
                          <tr
                            key={row.uid}
                            className={
                              hasBlocking
                                ? 'bg-rose-50/60'
                                : hasWarning
                                  ? 'bg-amber-50/50'
                                  : 'hover:bg-slate-50/70'
                            }
                          >
                            <td className="px-2.5 py-2 text-center font-mono text-[11px] text-slate-400">
                              {idx + 1}
                            </td>
                            <td className="px-2 py-1.5">
                              {hasBlocking ? (
                                <span
                                  title={row.advertencias.join(' · ')}
                                  className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-800"
                                >
                                  <AlertCircle className="h-3 w-3 shrink-0" />
                                  {row.advertencias[0]}
                                </span>
                              ) : hasWarning ? (
                                <span
                                  title={row.advertencias.join(' · ')}
                                  className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800"
                                >
                                  <AlertTriangle className="h-3 w-3 shrink-0" />
                                  {row.advertencias[0]}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                  <CheckCircle2 className="h-3 w-3 shrink-0" />
                                  Válido
                                </span>
                              )}
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="text"
                                list="xire-universal-cat-list"
                                value={row.categoria}
                                onChange={(e) =>
                                  handleUpdateRow(row.uid, {
                                    categoria: e.target.value,
                                  })
                                }
                                placeholder="Obligatoria"
                                className={`w-full rounded-lg border px-2 py-1 text-xs outline-none focus:border-sky-500 ${
                                  !row.categoria.trim()
                                    ? 'border-rose-400 bg-rose-50'
                                    : 'border-slate-200 bg-white'
                                }`}
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="text"
                                value={row.subcategoria}
                                onChange={(e) =>
                                  handleUpdateRow(row.uid, {
                                    subcategoria: e.target.value,
                                  })
                                }
                                placeholder="Opcional"
                                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs outline-none focus:border-sky-500"
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="text"
                                value={row.nombre}
                                onChange={(e) =>
                                  handleUpdateRow(row.uid, {
                                    nombre: e.target.value,
                                  })
                                }
                                placeholder="Obligatorio"
                                className={`w-full rounded-lg border px-2 py-1 text-xs font-medium outline-none focus:border-sky-500 ${
                                  !row.nombre.trim()
                                    ? 'border-rose-400 bg-rose-50'
                                    : 'border-slate-200 bg-white'
                                }`}
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="text"
                                value={row.codigo_sku}
                                onChange={(e) =>
                                  handleUpdateRow(row.uid, {
                                    codigo_sku: e.target.value,
                                  })
                                }
                                placeholder="Opcional"
                                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-xs outline-none focus:border-sky-500"
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="text"
                                value={row.precioRaw}
                                onChange={(e) =>
                                  handleUpdateRow(row.uid, {
                                    precioRaw: e.target.value,
                                  })
                                }
                                placeholder="0.00"
                                className={`w-full rounded-lg border px-2 py-1 text-xs font-semibold outline-none focus:border-sky-500 ${
                                  row.advertencias.includes(
                                    'Precio inválido o vacío'
                                  ) ||
                                  row.advertencias.includes(
                                    MSG_MULTIPLES_PRECIOS
                                  )
                                    ? 'border-rose-400 bg-rose-50'
                                    : 'border-slate-200 bg-white'
                                }`}
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="text"
                                value={row.unidad}
                                onChange={(e) =>
                                  handleUpdateRow(row.uid, {
                                    unidad: e.target.value,
                                  })
                                }
                                placeholder="pieza"
                                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs outline-none focus:border-sky-500"
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={
                                  row.stock_actual === null
                                    ? ''
                                    : row.stock_actual
                                }
                                placeholder="Sin control"
                                onChange={(e) => {
                                  const raw = e.target.value.trim();
                                  handleUpdateRow(row.uid, {
                                    stock_actual:
                                      raw === ''
                                        ? null
                                        : Math.max(0, Number(raw) || 0),
                                  });
                                }}
                                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs outline-none focus:border-sky-500"
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={row.stock_minimo}
                                onChange={(e) =>
                                  handleUpdateRow(row.uid, {
                                    stock_minimo: Math.max(
                                      0,
                                      Number(e.target.value) || 0
                                    ),
                                  })
                                }
                                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs outline-none focus:border-sky-500"
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="text"
                                value={row.descripcion_ia}
                                onChange={(e) =>
                                  handleUpdateRow(row.uid, {
                                    descripcion_ia: e.target.value,
                                  })
                                }
                                placeholder="Notas para Gemini..."
                                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs outline-none focus:border-sky-500"
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="text"
                                value={row.sugerencia_upsell}
                                onChange={(e) =>
                                  handleUpdateRow(row.uid, {
                                    sugerencia_upsell: e.target.value,
                                  })
                                }
                                placeholder="Complemento..."
                                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs outline-none focus:border-sky-500"
                              />
                            </td>
                            <td className="px-1.5 py-1.5 text-center">
                              <input
                                type="checkbox"
                                checked={row.disponible}
                                onChange={(e) =>
                                  handleUpdateRow(row.uid, {
                                    disponible: e.target.checked,
                                  })
                                }
                                aria-label="Disponible"
                                className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="url"
                                value={row.imagen_url}
                                onChange={(e) =>
                                  handleUpdateRow(row.uid, {
                                    imagen_url: e.target.value,
                                  })
                                }
                                placeholder="https://... (opcional)"
                                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs outline-none focus:border-sky-500"
                              />
                            </td>
                            <td className="px-1.5 py-1.5 text-right">
                              <button
                                type="button"
                                onClick={() => handleRemoveRow(row.uid)}
                                className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                aria-label="Eliminar fila"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <datalist id="xire-universal-cat-list">
                {categoriasSugeridas.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <p className="text-xs text-slate-600">
            {draftRows.length > 0 ? (
              <>
                <strong>{resumen.validCount}</strong>{' '}
                {resumen.validCount === 1
                  ? 'artículo válido listo'
                  : 'artículos válidos listos'}{' '}
                para importar
                {resumen.warningCount > 0 &&
                  ` · ${resumen.warningCount} con advertencia`}
                {resumen.validCount < draftRows.length &&
                  ' (las filas inválidas se omitirán si no las corriges).'}
              </>
            ) : (
              'Descarga la plantilla de tu giro o sube tu archivo Excel / CSV para previsualizar.'
            )}
          </p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={importing || parsingFile}
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={importing || parsingFile || resumen.validCount === 0}
              onClick={() => void handleConfirmImport()}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-60 ${
                modoImportacion === 'replace'
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'btn-brand-primary'
              }`}
            >
              {importing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Guardando en Supabase...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {modoImportacion === 'replace'
                    ? `Reemplazar con ${resumen.validCount} artículos`
                    : `Importar ${resumen.validCount} ${
                        resumen.validCount === 1 ? 'artículo' : 'artículos'
                      }`}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

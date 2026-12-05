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
  Download,
  FileSpreadsheet,
  Loader2,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  descargarPlantillaCatalogoCSV,
  descargarPlantillaCatalogoXLSX,
  parsearArchivoCatalogo,
  PLANTILLA_CATALOGO_COLUMNAS,
  type CatalogoImportDraftRow,
} from '@/lib/catalogo';
import { supabase } from '@/lib/supabase';

interface ImportarCatalogoModalProps {
  empresaId: string;
  categoriasExistentes: string[];
  onClose: () => void;
  onImported: () => Promise<void>;
}

const CATEGORIAS_COMUNES = [
  'General',
  'Abarrotes',
  'Limpieza',
  'Refaccionaria',
  'Alimentos',
  'Bebidas',
  'Productos',
  'Servicios',
];

function isSpreadsheetFile(file: File): boolean {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return ext === 'xlsx' || ext === 'xls' || ext === 'csv';
}

export function ImportarCatalogoModal({
  empresaId,
  categoriasExistentes,
  onClose,
  onImported,
}: ImportarCatalogoModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [defaultCategoria, setDefaultCategoria] = useState('General');
  const [defaultPrecio, setDefaultPrecio] = useState('');
  const [archivoNombre, setArchivoNombre] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [parsingFile, setParsingFile] = useState(false);

  const [draftRows, setDraftRows] = useState<CatalogoImportDraftRow[]>([]);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const categoriasSugeridas = useMemo(() => {
    const set = new Set<string>(CATEGORIAS_COMUNES);
    for (const c of categoriasExistentes) {
      if (c && c !== 'Todas') set.add(c);
    }
    return Array.from(set);
  }, [categoriasExistentes]);

  async function processSpreadsheetFile(file: File) {
    if (parsingFile) return;

    if (!isSpreadsheetFile(file)) {
      setErrorMsg(
        'Formato no compatible. Sube un archivo .xlsx, .xls o .csv basado en la Plantilla Oficial XIRE.'
      );
      return;
    }

    setErrorMsg(null);
    setInfoMsg(null);
    setParsingFile(true);
    setArchivoNombre(file.name);

    try {
      const precioBaseNum =
        defaultPrecio.trim() === '' ? 0 : Number(defaultPrecio);
      const safePrecio =
        Number.isFinite(precioBaseNum) && precioBaseNum >= 0
          ? precioBaseNum
          : 0;

      const { rows, skipped } = await parsearArchivoCatalogo(
        file,
        defaultCategoria.trim() || 'General',
        safePrecio
      );

      if (rows.length === 0) {
        setDraftRows([]);
        setErrorMsg(
          'No se detectaron productos válidos. Verifica que el archivo incluya la columna exacta "nombre" (descarga la Plantilla Oficial XIRE).'
        );
      } else {
        setDraftRows(rows);
        setInfoMsg(
          `Archivo "${file.name}" procesado: ${rows.length} ${
            rows.length === 1 ? 'producto listo' : 'productos listos'
          } para revisar${skipped > 0 ? ` (${skipped} filas sin nombre omitidas)` : ''}.`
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
    const precioDefault = Number(defaultPrecio);
    setDraftRows((prev) => [
      ...prev,
      {
        uid: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        nombre: '',
        categoria: defaultCategoria.trim() || 'General',
        precio:
          Number.isFinite(precioDefault) && precioDefault > 0
            ? precioDefault
            : 0,
        descripcion: '',
        costo_insumo: 0,
        stock_actual: 0,
        controlar_stock: false,
        variantes: [],
      },
    ]);
  }

  async function handleConfirmImport() {
    if (importing || draftRows.length === 0) return;
    setErrorMsg(null);

    const invalidIndex = draftRows.findIndex(
      (row) =>
        !row.nombre.trim() ||
        !Number.isFinite(row.precio) ||
        row.precio < 0 ||
        !Number.isFinite(row.costo_insumo) ||
        row.costo_insumo < 0
    );
    if (invalidIndex !== -1) {
      setErrorMsg(
        `Revisa el renglón #${invalidIndex + 1}: el nombre es obligatorio y el precio/costo deben ser mayores o iguales a 0.`
      );
      return;
    }

    setImporting(true);

    const payload = draftRows.map((row) => ({
      empresa_id: empresaId,
      nombre: row.nombre.trim(),
      categoria: row.categoria.trim() || 'General',
      precio: Math.round(Number(row.precio) * 100) / 100,
      costo_insumo: Math.max(
        0,
        Math.round(Number(row.costo_insumo || 0) * 100) / 100
      ),
      controlar_stock: Boolean(row.controlar_stock),
      controlar_inventario: Boolean(row.controlar_stock),
      stock_actual: row.controlar_stock
        ? Math.max(0, Math.floor(Number(row.stock_actual || 0)))
        : 0,
      stock_minimo: 3,
      unidad_medida: 'piezas',
      descripcion: row.descripcion.trim() || null,
      atributos_extra: null,
      activo: true,
    }));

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
      <div className="my-4 flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900">
              Importar Inventario Estructurado (Excel / CSV)
            </h3>
            <p className="text-xs text-slate-500">
              Carga masiva exacta para abarrotes, limpieza, refaccionarias e inventarios con plantilla oficial XIRE.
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
          {/* Paso 1: Descargar Plantilla Oficial XIRE */}
          <section className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-sky-900">
                  1. Plantilla Oficial XIRE
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  Usa las columnas exactas para garantizar una importación sin errores:
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {PLANTILLA_CATALOGO_COLUMNAS.map((col) => (
                    <code
                      key={col}
                      className="rounded-md border border-sky-200 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-sky-900"
                    >
                      {col}
                    </code>
                  ))}
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={descargarPlantillaCatalogoXLSX}
                  className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-xs transition"
                >
                  <Download className="h-4 w-4" />
                  Descargar Plantilla Oficial XIRE (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={descargarPlantillaCatalogoCSV}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Plantilla (.csv)
                </button>
              </div>
            </div>
          </section>

          {/* Valores por defecto si alguna celda viene vacía */}
          <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Categoría por defecto (si la celda viene vacía)
              </label>
              <input
                type="text"
                list="xire-import-categorias-list"
                value={defaultCategoria}
                onChange={(e) => setDefaultCategoria(e.target.value)}
                placeholder="Ej. Abarrotes, Limpieza, General"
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
                Precio base por defecto (MXN, si la celda viene vacía)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={defaultPrecio}
                onChange={(e) => setDefaultPrecio(e.target.value)}
                placeholder="Ej. 0"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
              />
            </div>
          </div>

          {/* Paso 2: Subir Excel / CSV */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={(e) => void handleDrop(e)}
            className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition ${
              dragging
                ? 'border-sky-500 bg-sky-50/70'
                : 'border-slate-300 bg-slate-50/70'
            }`}
          >
            <FileSpreadsheet className="h-9 w-9 text-slate-400" />
            <p className="mt-2 text-sm font-semibold text-slate-800">
              {archivoNombre
                ? `Archivo seleccionado: ${archivoNombre}`
                : '2. Arrastra o selecciona tu archivo Excel (.xlsx, .xls) o CSV (.csv)'}
            </p>
            <p className="mt-1 max-w-lg text-xs text-slate-500">
              Se leen únicamente las columnas limpias{' '}
              <strong>nombre</strong>, <strong>categoria</strong>,{' '}
              <strong>precio</strong>, <strong>costo_insumo</strong>,{' '}
              <strong>stock_actual</strong> y <strong>descripcion</strong>.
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
              className="btn-brand-primary mt-4 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition disabled:opacity-60"
            >
              {parsingFile ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Leyendo archivo...
                </>
              ) : (
                <>
                  <Upload className="h-3.5 w-3.5" />
                  Subir archivo (.xlsx, .xls, .csv)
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

          {/* Vista previa editable */}
          {draftRows.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  3. Vista previa editable ({draftRows.length}{' '}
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
                      setArchivoNombre(null);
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
                  <table className="w-full min-w-[820px] text-left text-xs">
                    <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="w-10 px-3 py-2.5 text-center">#</th>
                        <th className="px-3 py-2.5">nombre *</th>
                        <th className="w-36 px-3 py-2.5">categoria</th>
                        <th className="w-28 px-3 py-2.5">precio</th>
                        <th className="w-28 px-3 py-2.5">costo_insumo</th>
                        <th className="w-36 px-3 py-2.5">stock_actual</th>
                        <th className="px-3 py-2.5">descripcion</th>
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
                              type="number"
                              min="0"
                              step="0.01"
                              value={row.costo_insumo}
                              onChange={(e) =>
                                handleUpdateRow(row.uid, {
                                  costo_insumo: Number(e.target.value),
                                })
                              }
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-sky-500"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                title="Controlar stock"
                                checked={row.controlar_stock}
                                onChange={(e) =>
                                  handleUpdateRow(row.uid, {
                                    controlar_stock: e.target.checked,
                                  })
                                }
                                className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                              />
                              <input
                                type="number"
                                min="0"
                                step="1"
                                disabled={!row.controlar_stock}
                                value={row.controlar_stock ? row.stock_actual : ''}
                                placeholder="—"
                                onChange={(e) =>
                                  handleUpdateRow(row.uid, {
                                    stock_actual: Math.max(
                                      0,
                                      Math.floor(Number(e.target.value) || 0)
                                    ),
                                  })
                                }
                                className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 disabled:bg-slate-50 disabled:text-slate-400"
                              />
                            </div>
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
                  draftRows.length === 1 ? 'producto' : 'productos'
                } en tu catálogo.`
              : 'Sube tu archivo Excel o CSV para revisar los productos antes de guardar.'}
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
              disabled={importing || parsingFile || draftRows.length === 0}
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
                  Guardar {draftRows.length}{' '}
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

import {
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Edit3,
  ExternalLink,
  FileImage,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Layers,
  Loader2,
  Package,
  Plus,
  Power,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { GIROS_CONFIG, parseGiroMaestro } from '@/config/girosConfig';
import {
  descargarPlantillaCatalogoCSV,
  descargarPlantillaCatalogoXLSX,
} from '@/utils/plantillaCatalogo';
import {
  deleteXireMediaFileByUrl,
  mergeIdentidadVisual,
  parseIdentidadVisual,
  resolveCatalogoVisualFile,
  resolveImageExtension,
  uploadXireMediaCatalogoPortada,
  uploadXireMediaCatalogoVisual,
  uploadXireMediaImage,
} from '@/lib/branding';
import { renderPdfFirstPageToPngBlob } from '@/lib/pdfCover';
import {
  buildAtributosExtraConVariantes,
  getPrecioYVariantesItem,
  getStockMinimoItem,
  getUnidadMedidaItem,
  isControlarInventarioItem,
  parseVariantesCatalogo,
} from '@/lib/catalogo';
import { formatearMonedaMXN } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type {
  CatalogoItem,
  CatalogoVisualItem,
  Empresa,
  Json,
  PerfilUsuario,
  ProductoVariante,
} from '@/types/database';
import { ImportarCatalogoModal } from './ImportarCatalogoModal';

interface CatalogoSectionProps {
  empresaId: string;
  empresa: Empresa | null;
  perfil: PerfilUsuario;
  catalogo: CatalogoItem[];
  onRefreshData: () => Promise<void>;
}

type DeleteConfirmState =
  | { mode: 'single'; item: CatalogoItem }
  | { mode: 'selected'; ids: string[] }
  | { mode: 'all'; total: number }
  | null;

const CATEGORIAS_SUGERIDAS = [
  'Alimentos',
  'Bebidas',
  'Abarrotes',
  'Limpieza',
  'Refaccionaria',
  'Productos',
  'Servicios',
  'Paquetes',
  'General',
];

const TITULOS_VISUALES_SUGERIDOS = [
  'Catálogo Dama',
  'Catálogo Caballero',
  'Tabla de Precios',
  'Menú Pizzas',
  'Promociones',
];

export function CatalogoSection({
  empresaId,
  empresa,
  perfil,
  catalogo,
  onRefreshData,
}: CatalogoSectionProps) {
  const canEdit =
    perfil.rol === 'dueno' ||
    perfil.rol === 'admin' ||
    perfil.rol === 'operativo';
  const canDelete = perfil.rol === 'dueno' || perfil.rol === 'admin';
  const esDueno = perfil.rol === 'dueno';

  const giroMaestro = useMemo(
    () => parseGiroMaestro(empresa?.giro_maestro, empresa?.giro),
    [empresa?.giro, empresa?.giro_maestro]
  );
  const giroConfig = GIROS_CONFIG[giroMaestro];

  // Filtros y estado general
  const [searchTerm, setSearchTerm] = useState('');
  const [estadoFiltro, setEstadoFiltro] = useState<
    'todos' | 'activos' | 'stock_bajo' | 'inactivos'
  >('todos');
  const [categoriaFiltro, setCategoriaFiltro] = useState('Todas');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Selección múltiple y eliminación segura de productos
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleteConfirm, setDeleteConfirm] =
    useState<DeleteConfirmState>(null);
  const [deletingItems, setDeletingItems] = useState(false);
  const [deleteModalError, setDeleteModalError] = useState<string | null>(null);

  // Catálogos Visuales (PDF / Imágenes)
  const [visualesOpen, setVisualesOpen] = useState(true);
  const [visualTitle, setVisualTitle] = useState('');
  const [visualFile, setVisualFile] = useState<File | null>(null);
  const [visualCoverFile, setVisualCoverFile] = useState<File | null>(null);
  const [uploadingVisual, setUploadingVisual] = useState(false);
  const [updatingCoverId, setUpdatingCoverId] = useState<string | null>(null);
  const [coverTargetId, setCoverTargetId] = useState<string | null>(null);
  const [savingVisualOrder, setSavingVisualOrder] = useState(false);
  const [visualError, setVisualError] = useState<string | null>(null);
  const [visualSuccess, setVisualSuccess] = useState<string | null>(null);
  const [visualDeleteTarget, setVisualDeleteTarget] =
    useState<CatalogoVisualItem | null>(null);
  const [deletingVisual, setDeletingVisual] = useState(false);
  const visualInputRef = useRef<HTMLInputElement | null>(null);
  const visualCoverInputRef = useRef<HTMLInputElement | null>(null);
  const editCoverInputRef = useRef<HTMLInputElement | null>(null);
  const pdfCoverCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Modal Crear / Editar producto
  const [modalOpen, setModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);
  const [draggingTopImport, setDraggingTopImport] = useState(false);
  const topImportInputRef = useRef<HTMLInputElement | null>(null);
  const [editingItem, setEditingItem] = useState<CatalogoItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const [nombre, setNombre] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [categoria, setCategoria] = useState('General');
  const [subcategoria, setSubcategoria] = useState('');
  const [codigoSku, setCodigoSku] = useState('');
  const [imagenUrl, setImagenUrl] = useState('');
  const [precio, setPrecio] = useState('');
  const [costoInsumo, setCostoInsumo] = useState('0');
  const [controlarStock, setControlarStock] = useState(false);
  const [stockActual, setStockActual] = useState('0');
  const [stockMinimo, setStockMinimo] = useState('3');
  const [unidadMedida, setUnidadMedida] = useState('piezas');
  const [duracionMin, setDuracionMin] = useState('30');
  const [activo, setActivo] = useState(true);
  const [variantesForm, setVariantesForm] = useState<
    { uid: string; etiqueta: string; precio: string }[]
  >([]);

  const catalogosVisuales = useMemo(
    () => parseIdentidadVisual(empresa?.identidad_visual).catalogos_visuales,
    [empresa?.identidad_visual]
  );

  const categorias = useMemo(() => {
    const set = new Set<string>();
    for (const item of catalogo) {
      if (item.categoria?.trim()) set.add(item.categoria.trim());
    }
    return ['Todas', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [catalogo]);

  const itemsStockBajo = useMemo(
    () =>
      catalogo.filter((item) => {
        if (!item.activo) return false;
        const controla = isControlarInventarioItem(item);
        const hasStock =
          item.stock_actual !== null && item.stock_actual !== undefined;
        if (!controla && !(giroMaestro === 'comercio' && hasStock)) return false;
        return Number(item.stock_actual ?? 0) <= getStockMinimoItem(item);
      }),
    [catalogo, giroMaestro]
  );

  const itemsFiltrados = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return catalogo.filter((item) => {
      if (estadoFiltro === 'activos' && !item.activo) return false;
      if (estadoFiltro === 'inactivos' && item.activo) return false;
      if (estadoFiltro === 'stock_bajo') {
        const controla = isControlarInventarioItem(item);
        const hasStock =
          item.stock_actual !== null && item.stock_actual !== undefined;
        const isBajo =
          item.activo &&
          (controla || (giroMaestro === 'comercio' && hasStock)) &&
          Number(item.stock_actual ?? 0) <= getStockMinimoItem(item);
        if (!isBajo) return false;
      }
      if (
        categoriaFiltro !== 'Todas' &&
        (item.categoria?.trim() || 'General') !== categoriaFiltro
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.nombre.toLowerCase().includes(q) ||
        (item.descripcion?.toLowerCase().includes(q) ?? false) ||
        (item.descripcion_ia?.toLowerCase().includes(q) ?? false) ||
        (item.categoria?.toLowerCase().includes(q) ?? false) ||
        (item.subcategoria?.toLowerCase().includes(q) ?? false) ||
        (item.codigo_sku?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [catalogo, categoriaFiltro, estadoFiltro, giroMaestro, searchTerm]);

  const validSelectedIds = useMemo(() => {
    const validSet = new Set(catalogo.map((item) => item.id));
    return selectedIds.filter((id) => validSet.has(id));
  }, [catalogo, selectedIds]);

  const selectedSet = useMemo(
    () => new Set(validSelectedIds),
    [validSelectedIds]
  );

  const allFilteredSelected = useMemo(
    () =>
      itemsFiltrados.length > 0 &&
      itemsFiltrados.every((item) => selectedSet.has(item.id)),
    [itemsFiltrados, selectedSet]
  );

  function openCreateModal() {
    setEditingItem(null);
    setFormError(null);
    setNombre('');
    setDescripcion('');
    setCategoria('General');
    setSubcategoria('');
    setCodigoSku('');
    setImagenUrl('');
    setPrecio('');
    setCostoInsumo('0');
    setControlarStock(false);
    setStockActual('0');
    setStockMinimo('3');
    setUnidadMedida('piezas');
    setDuracionMin('30');
    setActivo(true);
    setVariantesForm([]);
    setModalOpen(true);
  }

  function openEditModal(item: CatalogoItem) {
    setEditingItem(item);
    setFormError(null);
    setNombre(item.nombre);
    setDescripcion(item.descripcion ?? '');
    setCategoria(item.categoria ?? 'General');
    setSubcategoria(item.subcategoria ?? '');
    setCodigoSku(item.codigo_sku ?? '');
    setImagenUrl(item.imagen_url ?? '');
    setPrecio(String(item.precio));
    setCostoInsumo(String(item.costo_insumo ?? 0));
    setControlarStock(isControlarInventarioItem(item));
    setStockActual(String(item.stock_actual ?? 0));
    setStockMinimo(String(getStockMinimoItem(item)));
    setUnidadMedida(getUnidadMedidaItem(item));
    setDuracionMin(String(item.duracion_min ?? 30));
    setActivo(Boolean(item.activo));
    const existingVars = parseVariantesCatalogo(item.atributos_extra);
    setVariantesForm(
      existingVars.map((v, idx) => ({
        uid: `var-${idx}-${Date.now()}`,
        etiqueta: v.etiqueta,
        precio: String(v.precio),
      }))
    );
    setModalOpen(true);
  }

  function closeModal() {
    if (saving || uploadingImage) return;
    setModalOpen(false);
    setFormError(null);
  }

  async function handleProductImageUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !canEdit) return;

    setFormError(null);
    setUploadingImage(true);

    const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
    const safeExt = ext === 'jpeg' ? 'jpg' : ext;
    const storagePath = `${empresaId}/productos/${Date.now()}.${safeExt}`;

    const { publicUrl, error } = await uploadXireMediaImage(file, storagePath);
    if (error || !publicUrl) {
      setFormError(error ?? 'No se pudo subir la foto del producto.');
      setUploadingImage(false);
      return;
    }

    setImagenUrl(publicUrl);
    setUploadingImage(false);
  }

  async function handleSaveItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit) return;
    setFormError(null);

    const cleanNombre = nombre.trim();
    const cleanCategoria = categoria.trim() || 'General';
    const numPrecio = precio.trim() === '' ? 0 : Number(precio);
    const numCosto = Number(costoInsumo || 0);
    const numStock = Math.max(
      0,
      Math.round(Number(stockActual || 0) * 100) / 100
    );
    const numStockMinimo = Math.max(
      0,
      Math.round(Number(stockMinimo === '' ? 3 : stockMinimo) * 100) / 100
    );
    const cleanUnidad = unidadMedida.trim() || 'piezas';

    if (!cleanNombre) {
      setFormError('El nombre del producto o servicio es obligatorio.');
      return;
    }

    if (
      variantesForm.length === 0 &&
      (precio.trim() === '' || !Number.isFinite(numPrecio) || numPrecio < 0)
    ) {
      setFormError('Ingresa un precio válido mayor o igual a 0.');
      return;
    }

    if (!Number.isFinite(numCosto) || numCosto < 0) {
      setFormError('El costo de insumo debe ser mayor o igual a 0.');
      return;
    }

    setSaving(true);

    const variantesLimpias: ProductoVariante[] = [];
    for (const v of variantesForm) {
      const etq = v.etiqueta.trim();
      const pr = Number(v.precio);
      if (!etq && v.precio.trim() === '') continue;
      if (!etq || !Number.isFinite(pr) || pr < 0) {
        setFormError(
          'Cada variante debe tener una etiqueta y un precio válido mayor o igual a 0.'
        );
        setSaving(false);
        return;
      }
      variantesLimpias.push({
        etiqueta: etq,
        precio: Math.round(pr * 100) / 100,
      });
    }

    const precioFinal =
      variantesLimpias.length > 0
        ? variantesLimpias.reduce(
            (min, v) => (v.precio < min ? v.precio : min),
            variantesLimpias[0].precio
          )
        : numPrecio;

    const payload = {
      nombre: cleanNombre,
      descripcion: descripcion.trim() || null,
      descripcion_ia: descripcion.trim() || '',
      categoria: cleanCategoria,
      subcategoria: subcategoria.trim() || null,
      codigo_sku: codigoSku.trim() || null,
      imagen_url: imagenUrl.trim() || null,
      precio: precioFinal,
      costo_insumo: numCosto,
      controlar_stock: controlarStock,
      controlar_inventario: controlarStock,
      stock_actual: controlarStock ? numStock : null,
      stock_minimo: numStockMinimo,
      unidad_medida: cleanUnidad,
      unidad: cleanUnidad,
      duracion_min: Math.max(15, Math.round(Number(duracionMin) || 30)),
      atributos_extra: buildAtributosExtraConVariantes(
        editingItem?.atributos_extra ?? null,
        variantesLimpias
      ),
      activo,
      disponible: activo,
    };

    if (editingItem) {
      const { error } = await supabase
        .from('catalogo_items')
        .update(payload)
        .eq('id', editingItem.id)
        .eq('empresa_id', empresaId);

      if (error) {
        setFormError(error.message);
        setSaving(false);
        return;
      }
    } else {
      const { error } = await supabase.from('catalogo_items').insert({
        empresa_id: empresaId,
        ...payload,
      });

      if (error) {
        setFormError(error.message);
        setSaving(false);
        return;
      }
    }

    await onRefreshData();
    setSaving(false);
    setModalOpen(false);
  }

  async function handleToggleActivo(item: CatalogoItem) {
    if (!canEdit) return;
    setTogglingId(item.id);
    setErrorMsg(null);
    setSuccessMsg(null);

    const { error } = await supabase
      .from('catalogo_items')
      .update({ activo: !item.activo, disponible: !item.activo })
      .eq('id', item.id)
      .eq('empresa_id', empresaId);

    if (error) {
      setErrorMsg(`No se pudo actualizar "${item.nombre}": ${error.message}`);
    } else {
      await onRefreshData();
    }

    setTogglingId(null);
  }

  function handleToggleSelectRow(itemId: string) {
    setSelectedIds((prev) =>
      prev.includes(itemId)
        ? prev.filter((id) => id !== itemId)
        : [...prev, itemId]
    );
  }

  function handleToggleSelectAllFiltered() {
    const filteredIds = itemsFiltrados.map((item) => item.id);
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredIds);
      setSelectedIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  }

  function openDeleteConfirm(target: DeleteConfirmState) {
    setDeleteModalError(null);
    setDeleteConfirm(target);
  }

  async function handleConfirmDeleteItems() {
    if (!canDelete || !deleteConfirm || deletingItems) return;

    setDeletingItems(true);
    setDeleteModalError(null);
    setErrorMsg(null);
    setSuccessMsg(null);

    let deletedCount = 0;

    if (deleteConfirm.mode === 'single') {
      const { data, error } = await supabase
        .from('catalogo_items')
        .delete()
        .eq('id', deleteConfirm.item.id)
        .eq('empresa_id', empresaId)
        .select('id');

      if (error) {
        setDeleteModalError(`No se pudo eliminar: ${error.message}`);
        setDeletingItems(false);
        return;
      }
      deletedCount = data?.length ?? 0;
    } else if (deleteConfirm.mode === 'selected') {
      const idsToDelete = deleteConfirm.ids;
      const chunkSize = 100;
      for (let i = 0; i < idsToDelete.length; i += chunkSize) {
        const chunk = idsToDelete.slice(i, i + chunkSize);
        const { data, error } = await supabase
          .from('catalogo_items')
          .delete()
          .in('id', chunk)
          .eq('empresa_id', empresaId)
          .select('id');

        if (error) {
          setDeleteModalError(
            `Error al eliminar productos seleccionados: ${error.message}`
          );
          setDeletingItems(false);
          return;
        }
        deletedCount += data?.length ?? 0;
      }
    } else {
      const { data, error } = await supabase
        .from('catalogo_items')
        .delete()
        .eq('empresa_id', empresaId)
        .select('id');

      if (error) {
        setDeleteModalError(`No se pudo vaciar el catálogo: ${error.message}`);
        setDeletingItems(false);
        return;
      }
      deletedCount = data?.length ?? 0;
    }

    if (deletedCount === 0) {
      setDeleteModalError(
        'No se eliminó ningún producto. Verifica tus permisos de administrador o dueño en Supabase.'
      );
      setDeletingItems(false);
      return;
    }

    if (deleteConfirm.mode === 'single') {
      setSelectedIds((prev) =>
        prev.filter((id) => id !== deleteConfirm.item.id)
      );
    } else if (deleteConfirm.mode === 'selected') {
      const deletedSet = new Set(deleteConfirm.ids);
      setSelectedIds((prev) => prev.filter((id) => !deletedSet.has(id)));
    } else {
      setSelectedIds([]);
    }

    await onRefreshData();
    setDeletingItems(false);
    setDeleteConfirm(null);
    setSuccessMsg(
      `Se ${deletedCount === 1 ? 'eliminó 1 producto' : `eliminaron ${deletedCount} productos`} permanentemente del catálogo.`
    );
  }

  // ---- Handlers para Catálogos Visuales PDF / Imagen ----
  function handleVisualFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !esDueno) return;

    setVisualError(null);
    setVisualSuccess(null);

    const resolved = resolveCatalogoVisualFile(file);
    if (!resolved) {
      setVisualFile(null);
      setVisualError(
        'Formato no compatible. Selecciona un archivo .pdf, .jpg, .png o .webp.'
      );
      return;
    }

    setVisualFile(file);
    if (resolved.tipo !== 'pdf') {
      setVisualCoverFile(null);
    }
    if (!visualTitle.trim()) {
      const cleanName = file.name
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();
      if (cleanName) {
        setVisualTitle(cleanName);
      }
    }
  }

  function handleVisualCoverSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !esDueno) return;

    setVisualError(null);
    if (!resolveImageExtension(file)) {
      setVisualError('La portada debe ser una imagen PNG, JPG o WEBP.');
      return;
    }
    setVisualCoverFile(file);
  }

  function handleOpenEditCover(docId: string) {
    if (!esDueno || updatingCoverId) return;
    setCoverTargetId(docId);
    editCoverInputRef.current?.click();
  }

  async function handleExistingPdfCoverChange(
    event: ChangeEvent<HTMLInputElement>
  ) {
    const file = event.target.files?.[0];
    event.target.value = '';
    const targetId = coverTargetId;
    setCoverTargetId(null);

    if (!file || !targetId || !esDueno) return;

    setVisualError(null);
    setVisualSuccess(null);
    if (!resolveImageExtension(file)) {
      setVisualError('La portada debe ser una imagen PNG, JPG o WEBP.');
      return;
    }

    const docActual = catalogosVisuales.find((d) => d.id === targetId);
    if (!docActual) return;

    setUpdatingCoverId(targetId);

    const { publicUrl: nuevaPortadaUrl, error: coverUploadErr } =
      await uploadXireMediaCatalogoPortada(file, empresaId);

    if (coverUploadErr || !nuevaPortadaUrl) {
      setVisualError(coverUploadErr ?? 'No se pudo subir la imagen de portada.');
      setUpdatingCoverId(null);
      return;
    }

    const nextList = catalogosVisuales.map((doc) =>
      doc.id === targetId ? { ...doc, portada_url: nuevaPortadaUrl } : doc
    );
    const dbError = await saveCatalogosVisualesList(nextList);

    if (dbError) {
      await deleteXireMediaFileByUrl(nuevaPortadaUrl, empresaId);
      setVisualError(`No se pudo guardar la portada: ${dbError}`);
      setUpdatingCoverId(null);
      return;
    }

    if (docActual.portada_url) {
      await deleteXireMediaFileByUrl(docActual.portada_url, empresaId);
    }

    setUpdatingCoverId(null);
    setVisualSuccess(`Portada actualizada para "${docActual.titulo}".`);
  }

  async function saveCatalogosVisualesList(
    nextList: CatalogoVisualItem[]
  ): Promise<string | null> {
    const nextIdentidad = mergeIdentidadVisual(empresa?.identidad_visual, {
      catalogos_visuales: nextList as unknown as Json,
    });

    const { error } = await supabase
      .from('empresas')
      .update({ identidad_visual: nextIdentidad })
      .eq('id', empresaId);

    if (error) {
      return error.message;
    }

    await onRefreshData();
    return null;
  }

  async function handleUploadVisualCatalog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!esDueno || uploadingVisual) return;

    setVisualError(null);
    setVisualSuccess(null);

    const tituloLimpio = visualTitle.trim();
    if (!tituloLimpio) {
      setVisualError(
        'Escribe un título para identificar el catálogo (ej. Catálogo Dama, Menú Pizzas).'
      );
      return;
    }

    if (!visualFile) {
      setVisualError(
        'Selecciona un archivo .pdf, .jpg, .png o .webp antes de subir.'
      );
      return;
    }

    setUploadingVisual(true);

    const { publicUrl, tipo, error: uploadError } =
      await uploadXireMediaCatalogoVisual(visualFile, empresaId);

    if (uploadError || !publicUrl || !tipo) {
      setVisualError(uploadError ?? 'No se pudo subir el catálogo visual.');
      setUploadingVisual(false);
      return;
    }

    let portadaUrl: string | undefined;
    if (tipo === 'pdf') {
      if (visualCoverFile) {
        const { publicUrl: manualPortada } =
          await uploadXireMediaCatalogoPortada(visualCoverFile, empresaId);
        if (manualPortada) {
          portadaUrl = manualPortada;
        }
      } else if (pdfCoverCanvasRef.current) {
        const pngBlob = await renderPdfFirstPageToPngBlob(
          visualFile,
          pdfCoverCanvasRef.current
        );
        if (pngBlob) {
          const { publicUrl: autoPortada } =
            await uploadXireMediaCatalogoPortada(pngBlob, empresaId);
          if (autoPortada) {
            portadaUrl = autoPortada;
          }
        }
      }
    }

    const nuevoDoc: CatalogoVisualItem = {
      id: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      titulo: tituloLimpio,
      url: publicUrl,
      tipo,
      ...(portadaUrl ? { portada_url: portadaUrl } : {}),
    };

    const nextList = [...catalogosVisuales, nuevoDoc];
    const dbError = await saveCatalogosVisualesList(nextList);

    if (dbError) {
      await deleteXireMediaFileByUrl(publicUrl, empresaId);
      if (portadaUrl) {
        await deleteXireMediaFileByUrl(portadaUrl, empresaId);
      }
      setVisualError(
        `No se pudo guardar en tu empresa: ${dbError}`
      );
      setUploadingVisual(false);
      return;
    }

    setVisualTitle('');
    setVisualFile(null);
    setVisualCoverFile(null);
    setUploadingVisual(false);
    setVisualSuccess(
      `Catálogo "${tituloLimpio}" publicado correctamente${portadaUrl ? ' con portada visual' : ''} en tu tienda pública.`
    );
  }

  async function handleMoveVisual(index: number, direction: -1 | 1) {
    if (!esDueno || savingVisualOrder) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= catalogosVisuales.length) return;

    setVisualError(null);
    setVisualSuccess(null);
    setSavingVisualOrder(true);

    const nextList = [...catalogosVisuales];
    const [moved] = nextList.splice(index, 1);
    nextList.splice(targetIndex, 0, moved);

    const dbError = await saveCatalogosVisualesList(nextList);
    if (dbError) {
      setVisualError(`No se pudo reordenar: ${dbError}`);
    }
    setSavingVisualOrder(false);
  }

  async function handleConfirmDeleteVisual() {
    if (!esDueno || !visualDeleteTarget || deletingVisual) return;

    setDeletingVisual(true);
    setVisualError(null);
    setVisualSuccess(null);

    const { error: storageError } = await deleteXireMediaFileByUrl(
      visualDeleteTarget.url,
      empresaId
    );
    if (storageError) {
      setVisualError(storageError);
      setDeletingVisual(false);
      return;
    }

    if (visualDeleteTarget.portada_url) {
      await deleteXireMediaFileByUrl(visualDeleteTarget.portada_url, empresaId);
    }

    const nextList = catalogosVisuales.filter(
      (doc) => doc.id !== visualDeleteTarget.id
    );
    const dbError = await saveCatalogosVisualesList(nextList);

    if (dbError) {
      setVisualError(`No se pudo actualizar la empresa: ${dbError}`);
      setDeletingVisual(false);
      return;
    }

    const removedTitle = visualDeleteTarget.titulo;
    setDeletingVisual(false);
    setVisualDeleteTarget(null);
    setVisualSuccess(
      `Catálogo "${removedTitle}" eliminado de Supabase y de xire-media.`
    );
  }

  const margenEstimado =
    (Number(precio) || 0) - (Number(costoInsumo) || 0);

  const deleteConfirmCount =
    deleteConfirm?.mode === 'single'
      ? 1
      : deleteConfirm?.mode === 'selected'
        ? deleteConfirm.ids.length
        : deleteConfirm?.mode === 'all'
          ? deleteConfirm.total
          : 0;

  function handleTopImportFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !canEdit) return;
    setPendingImportFile(file);
    setImportModalOpen(true);
  }

  function handleTopImportDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (canEdit) setDraggingTopImport(true);
  }

  function handleTopImportDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setDraggingTopImport(false);
  }

  function handleTopImportDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setDraggingTopImport(false);
    if (!canEdit) return;
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      setPendingImportFile(file);
      setImportModalOpen(true);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            {giroConfig.etiquetasSidebar.catalogo.label}
          </h2>
          <p className="text-sm text-slate-500">
            Administra tus catálogos visuales (PDF/imagen) y tu catálogo universal de 12 columnas para POS, tienda y asistente IA.
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPendingImportFile(null);
                setImportModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
            >
              <FileSpreadsheet className="h-4 w-4 text-slate-600" />
              Vista Previa Importador
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition"
            >
              <Plus className="h-4 w-4" />
              Nuevo producto / servicio
            </button>
          </div>
        )}
      </div>

      {/* Bloque superior claro: Plantilla Universal 12 Columnas e Importador Masivo */}
      {canEdit && (
        <section
          onDragOver={handleTopImportDragOver}
          onDragLeave={handleTopImportDragLeave}
          onDrop={handleTopImportDrop}
          className={`rounded-2xl border p-4 shadow-xs transition ${
            draggingTopImport
              ? 'border-sky-500 bg-sky-50'
              : 'border-sky-200/80 bg-gradient-to-r from-sky-50/80 via-white to-slate-50'
          }`}
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold text-sky-900">
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Plantilla Universal XIRE (12 columnas)
                </span>
                <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                  Giro activo: {giroConfig.nombre}
                </span>
              </div>
              <p className="text-xs text-slate-600">
                Descarga la plantilla pre-llenada para tu giro o arrastra / sube tu Excel o CSV para actualizar precios, stock y notas IA sin duplicar artículos.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => descargarPlantillaCatalogoXLSX(giroMaestro)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:bg-slate-50"
              >
                <Download className="h-4 w-4 text-sky-600" />
                Descargar Plantilla Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => descargarPlantillaCatalogoCSV(giroMaestro)}
                title="Descargar versión CSV"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </button>

              <input
                ref={topImportInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                onChange={handleTopImportFileSelect}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => topImportInputRef.current?.click()}
                className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-xs transition"
              >
                <Upload className="h-4 w-4" />
                Subir Catálogo Excel o CSV
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Sub-sección: Catálogos, Menús y Listas de Precios (PDF / Imágenes) */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <button
          type="button"
          onClick={() => setVisualesOpen((prev) => !prev)}
          className="flex w-full items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-3.5 text-left transition hover:bg-slate-100/70"
        >
          <div className="flex items-center gap-3">
            <div className="bg-brand-accent-soft text-brand-accent flex h-9 w-9 shrink-0 items-center justify-center rounded-xl">
              <FileText className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  Catálogos, Menús y Listas de Precios (PDF / Imágenes)
                </h3>
                <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                  {catalogosVisuales.length}{' '}
                  {catalogosVisuales.length === 1 ? 'archivo' : 'archivos'}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Catálogos Visuales PDF / Imagen destacados arriba de tu tienda pública para ver o descargar en el celular.
              </p>
            </div>
          </div>
          {visualesOpen ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
          )}
        </button>

        {visualesOpen && (
          <div className="space-y-4 p-5">
            <canvas
              ref={pdfCoverCanvasRef}
              className="hidden"
              aria-hidden="true"
            />
            <input
              ref={editCoverInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void handleExistingPdfCoverChange(e)}
              className="hidden"
            />
            {visualError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{visualError}</span>
              </div>
            )}

            {visualSuccess && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{visualSuccess}</span>
              </div>
            )}

            {esDueno ? (
              <form
                onSubmit={(e) => void handleUploadVisualCatalog(e)}
                className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
              >
                <div className="grid gap-3 md:grid-cols-12 md:items-end">
                  <div className="md:col-span-5">
                    <label className="block text-xs font-semibold text-slate-700">
                      Título del catálogo o lista *
                    </label>
                    <input
                      type="text"
                      value={visualTitle}
                      onChange={(e) => setVisualTitle(e.target.value)}
                      placeholder="Ej. Catálogo Dama, Menú Pizzas, Tabla de Precios"
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                    />
                  </div>

                  <div className="md:col-span-4">
                    <label className="block text-xs font-semibold text-slate-700">
                      Archivo (.pdf, .jpg, .png, .webp) *
                    </label>
                    <input
                      ref={visualInputRef}
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                      onChange={handleVisualFileSelect}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingVisual}
                      onClick={() => visualInputRef.current?.click()}
                      className="mt-1 flex w-full items-center justify-between gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
                    >
                      <span className="truncate">
                        {visualFile
                          ? visualFile.name
                          : 'Seleccionar PDF o Imagen...'}
                      </span>
                      <Upload className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                    </button>
                  </div>

                  <div className="md:col-span-3">
                    <button
                      type="submit"
                      disabled={uploadingVisual}
                      className="btn-brand-primary flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition disabled:opacity-60"
                    >
                      {uploadingVisual ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Subiendo...
                        </>
                      ) : (
                        <>
                          <Upload className="h-3.5 w-3.5" />
                          Subir catálogo
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500">
                      Sugerencias:
                    </span>
                    {TITULOS_VISUALES_SUGERIDOS.map((sug) => (
                      <button
                        key={sug}
                        type="button"
                        onClick={() => setVisualTitle(sug)}
                        className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-100"
                      >
                        {sug}
                      </button>
                    ))}
                  </div>

                  {visualFile && resolveCatalogoVisualFile(visualFile)?.tipo === 'pdf' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={visualCoverInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleVisualCoverSelect}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uploadingVisual}
                        onClick={() => visualCoverInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        <ImageIcon className="h-3 w-3 text-slate-500" />
                        {visualCoverFile
                          ? `Portada: ${visualCoverFile.name}`
                          : 'Portada personalizada (opcional · si no, usa pág. 1)'}
                      </button>
                      {visualCoverFile && (
                        <button
                          type="button"
                          onClick={() => setVisualCoverFile(null)}
                          className="text-[11px] font-semibold text-rose-600 hover:underline"
                        >
                          Usar pág. 1
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </form>
            ) : (
              <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-800">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Solo el dueño de la empresa puede subir, reordenar o eliminar catálogos visuales.
                </span>
              </div>
            )}

            {catalogosVisuales.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-500">
                Aún no has subido catálogos en PDF o imagen. Sube uno arriba para mostrarlo en tu tienda pública.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {catalogosVisuales.map((doc, idx) => (
                  <article
                    key={doc.id}
                    className="flex flex-col justify-between overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs"
                  >
                    <div className="flex items-center gap-3 p-3">
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                        {doc.tipo === 'imagen' ? (
                          <img
                            src={doc.url}
                            alt={doc.titulo}
                            className="h-full w-full object-cover"
                          />
                        ) : doc.portada_url ? (
                          <img
                            src={doc.portada_url}
                            alt={`Portada de ${doc.titulo}`}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <FileText className="h-6 w-6 text-rose-600" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              doc.tipo === 'pdf'
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-sky-50 text-sky-700'
                            }`}
                          >
                            {doc.tipo === 'pdf' ? (
                              <FileText className="h-3 w-3" />
                            ) : (
                              <FileImage className="h-3 w-3" />
                            )}
                            {doc.tipo === 'pdf' ? 'PDF' : 'Imagen'}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            #{idx + 1}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-sm font-bold text-slate-900">
                          {doc.titulo}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-3 py-2">
                      <a
                        href={doc.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Ver
                      </a>

                      {esDueno && (
                        <div className="flex items-center gap-1">
                          {doc.tipo === 'pdf' && (
                            <button
                              type="button"
                              disabled={updatingCoverId === doc.id}
                              onClick={() => handleOpenEditCover(doc.id)}
                              title="Subir o cambiar imagen de portada"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                              {updatingCoverId === doc.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <ImageIcon className="h-3 w-3" />
                              )}
                              {doc.portada_url ? 'Portada' : '+ Portada'}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={idx === 0 || savingVisualOrder}
                            onClick={() => void handleMoveVisual(idx, -1)}
                            title="Mover arriba"
                            aria-label={`Subir ${doc.titulo}`}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={
                              idx === catalogosVisuales.length - 1 ||
                              savingVisualOrder
                            }
                            onClick={() => void handleMoveVisual(idx, 1)}
                            title="Mover abajo"
                            aria-label={`Bajar ${doc.titulo}`}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setVisualDeleteTarget(doc)}
                            title="Eliminar catálogo visual"
                            aria-label={`Eliminar ${doc.titulo}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {itemsStockBajo.length > 0 && (
        <div className="flex flex-col gap-2.5 rounded-2xl border border-amber-300 bg-amber-50/90 p-4 text-xs text-amber-950 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <p className="font-bold">
                Alerta de inventario bajo: {itemsStockBajo.length}{' '}
                {itemsStockBajo.length === 1 ? 'artículo requiere' : 'artículos requieren'} resurtido
              </p>
              <p className="mt-0.5 text-amber-900">
                {itemsStockBajo
                  .slice(0, 4)
                  .map(
                    (it) =>
                      `${it.nombre} (${Number(it.stock_actual ?? 0)} ${getUnidadMedidaItem(it)})`
                  )
                  .join(' · ')}
                {itemsStockBajo.length > 4
                  ? ` y ${itemsStockBajo.length - 4} más`
                  : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              setEstadoFiltro((prev) =>
                prev === 'stock_bajo' ? 'todos' : 'stock_bajo'
              )
            }
            className="shrink-0 rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-950 transition hover:bg-amber-100"
          >
            {estadoFiltro === 'stock_bajo'
              ? 'Ver todo el catálogo'
              : `Filtrar stock bajo (${itemsStockBajo.length})`}
          </button>
        </div>
      )}

      {/* Filtros y acciones masivas de productos */}
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por nombre, categoría o descripción..."
              className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3.5 pl-10 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoriaFiltro}
              onChange={(e) => setCategoriaFiltro(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 outline-none focus:border-sky-500"
            >
              {categorias.map((cat) => (
                <option key={cat} value={cat}>
                  Categoría: {cat}
                </option>
              ))}
            </select>

            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
              {(
                [
                  { id: 'todos', label: 'Todos' },
                  { id: 'activos', label: 'Activos' },
                  ...(itemsStockBajo.length > 0
                    ? [
                        {
                          id: 'stock_bajo' as const,
                          label: `Stock bajo (${itemsStockBajo.length})`,
                        },
                      ]
                    : []),
                  { id: 'inactivos', label: 'Inactivos' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setEstadoFiltro(opt.id)}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                    estadoFiltro === opt.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {canDelete && catalogo.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              {validSelectedIds.length > 0 ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      openDeleteConfirm({
                        mode: 'selected',
                        ids: validSelectedIds,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-rose-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Eliminar seleccionados ({validSelectedIds.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Deseleccionar
                  </button>
                </>
              ) : (
                <p className="text-xs text-slate-500">
                  Marca las casillas para eliminar varios productos a la vez.
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() =>
                openDeleteConfirm({ mode: 'all', total: catalogo.length })
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Vaciar catálogo
            </button>
          </div>
        )}
      </section>

      {/* Lista / Tabla de productos */}
      {itemsFiltrados.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white py-14 text-center shadow-xs">
          <Package className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-3 text-sm font-medium text-slate-700">
            {catalogo.length === 0
              ? 'Tu catálogo de productos aún está vacío'
              : 'No hay productos que coincidan con tu filtro'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Registra tus productos manualmente o usa la Plantilla Oficial XIRE (Excel / CSV).
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  {canDelete && (
                    <th className="w-10 px-4 py-3 text-center">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        onChange={handleToggleSelectAllFiltered}
                        aria-label="Seleccionar todos los productos visibles"
                        className="h-4 w-4 cursor-pointer rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                      />
                    </th>
                  )}
                  <th className="px-5 py-3">Producto / Servicio</th>
                  <th className="px-5 py-3">Categoría</th>
                  <th className="px-5 py-3">Precio</th>
                  <th className="px-5 py-3">Costo insumo</th>
                  <th className="px-5 py-3">Stock</th>
                  <th className="px-5 py-3">Estado</th>
                  {canEdit && <th className="px-5 py-3 text-right">Acciones</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {itemsFiltrados.map((item) => {
                  const { precioBase, tieneVariantes, variantes } =
                    getPrecioYVariantesItem(item);
                  const margen = precioBase - Number(item.costo_insumo ?? 0);
                  const isSelected = selectedSet.has(item.id);
                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-slate-50/70 ${
                        isSelected ? 'bg-rose-50/40' : ''
                      } ${!item.activo ? 'opacity-65' : ''}`}
                    >
                      {canDelete && (
                        <td className="px-4 py-3.5 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectRow(item.id)}
                            aria-label={`Seleccionar ${item.nombre}`}
                            className="h-4 w-4 cursor-pointer rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                          />
                        </td>
                      )}
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          {item.imagen_url ? (
                            <img
                              src={item.imagen_url}
                              alt={item.nombre}
                              className="h-11 w-11 shrink-0 rounded-xl border border-slate-200 object-cover"
                            />
                          ) : (
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-300">
                              <ImageIcon className="h-5 w-5" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="font-semibold text-slate-900">
                                {item.nombre}
                              </p>
                              {item.codigo_sku?.trim() && (
                                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                                  {item.codigo_sku.trim()}
                                </span>
                              )}
                              {item.tipo && item.tipo !== 'producto' && (
                                <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-indigo-700">
                                  {item.tipo}
                                </span>
                              )}
                            </div>
                            {(item.descripcion_ia || item.descripcion) && (
                              <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">
                                {item.descripcion_ia || item.descripcion}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                            {item.categoria || 'General'}
                          </span>
                          {item.subcategoria?.trim() && (
                            <span className="rounded-md bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700">
                              {item.subcategoria.trim()}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 font-bold text-slate-900">
                        {tieneVariantes ? (
                          <div>
                            <p className="text-[11px] font-medium text-slate-500">
                              Desde
                            </p>
                            <p>{formatearMonedaMXN(precioBase)}</p>
                            <span
                              title={variantes
                                .map(
                                  (v) =>
                                    `${v.etiqueta}: ${formatearMonedaMXN(v.precio)}`
                                )
                                .join(' · ')}
                              className="mt-1 inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700"
                            >
                              <Layers className="h-3 w-3" />
                              {variantes.length} variantes
                            </span>
                          </div>
                        ) : (
                          formatearMonedaMXN(item.precio)
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600">
                        <p>{formatearMonedaMXN(item.costo_insumo)}</p>
                        <p className="text-[11px] text-emerald-700">
                          Margen: {formatearMonedaMXN(margen)}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        {isControlarInventarioItem(item) &&
                        item.stock_actual !== null &&
                        item.stock_actual !== undefined ? (
                          (() => {
                            const stockMin = getStockMinimoItem(item);
                            const unidad = getUnidadMedidaItem(item);
                            const stockVal = Number(item.stock_actual ?? 0);
                            return (
                              <div className="space-y-0.5">
                                <span
                                  className={`inline-block rounded-full px-2.5 py-0.5 font-semibold ${
                                    stockVal <= 0
                                      ? 'bg-rose-50 text-rose-700'
                                      : stockVal <= stockMin
                                        ? 'bg-amber-50 text-amber-700'
                                        : 'bg-emerald-50 text-emerald-700'
                                  }`}
                                >
                                  {stockVal} {unidad}
                                </span>
                                <p className="text-[10px] text-slate-400">
                                  Mín: {stockMin} {unidad}
                                </p>
                              </div>
                            );
                          })()
                        ) : (
                          <span className="text-slate-400">Sin control</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        {item.activo ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Activo
                          </span>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                            Inactivo
                          </span>
                        )}
                      </td>
                      {canEdit && (
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              Editar
                            </button>
                            <button
                              type="button"
                              disabled={togglingId === item.id}
                              onClick={() => void handleToggleActivo(item)}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition disabled:opacity-60 ${
                                item.activo
                                  ? 'border-slate-200 text-slate-600 hover:bg-slate-50'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              }`}
                            >
                              <Power className="h-3.5 w-3.5" />
                              {item.activo ? 'Desactivar' : 'Activar'}
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() =>
                                  openDeleteConfirm({ mode: 'single', item })
                                }
                                title="Eliminar producto"
                                aria-label={`Eliminar ${item.nombre}`}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-600 transition hover:bg-rose-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Eliminar
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal de Confirmación de Eliminación de Productos */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-bold text-slate-900">
                  {deleteConfirm.mode === 'single'
                    ? 'Eliminar producto permanentemente'
                    : deleteConfirm.mode === 'selected'
                      ? 'Eliminar productos seleccionados'
                      : 'Vaciar todo el catálogo'}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {deleteConfirm.mode === 'single' ? (
                    <>
                      Se eliminará permanentemente{' '}
                      <strong className="text-slate-900">1 producto</strong> (
                      <span className="font-semibold text-slate-900">
                        {deleteConfirm.item.nombre}
                      </span>
                      ) de Supabase.
                    </>
                  ) : deleteConfirm.mode === 'selected' ? (
                    <>
                      Se eliminarán permanentemente{' '}
                      <strong className="text-rose-700">
                        {deleteConfirmCount}{' '}
                        {deleteConfirmCount === 1 ? 'producto' : 'productos'}
                      </strong>{' '}
                      seleccionados de Supabase.
                    </>
                  ) : (
                    <>
                      Esta acción eliminará permanentemente{' '}
                      <strong className="text-rose-700">
                        todos los {deleteConfirmCount}{' '}
                        {deleteConfirmCount === 1 ? 'producto' : 'productos'}
                      </strong>{' '}
                      de tu catálogo en Supabase.
                    </>
                  )}{' '}
                  Esta acción no se puede deshacer.
                </p>
              </div>
            </div>

            {deleteModalError && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{deleteModalError}</span>
              </div>
            )}

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={deletingItems}
                onClick={() => {
                  setDeleteConfirm(null);
                  setDeleteModalError(null);
                }}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deletingItems}
                onClick={() => void handleConfirmDeleteItems()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-rose-700 disabled:opacity-60"
              >
                {deletingItems ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Eliminando...
                  </>
                ) : (
                  <>
                    <Trash2 className="h-3.5 w-3.5" />
                    Sí, eliminar {deleteConfirmCount}{' '}
                    {deleteConfirmCount === 1 ? 'producto' : 'productos'}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmación de Eliminación de Catálogo Visual */}
      {visualDeleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-bold text-slate-900">
                  Eliminar catálogo visual
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  ¿Estás seguro de eliminar{' '}
                  <strong className="text-slate-900">
                    "{visualDeleteTarget.titulo}"
                  </strong>{' '}
                  ({visualDeleteTarget.tipo === 'pdf' ? 'PDF' : 'Imagen'})? Se quitará de tu tienda pública y se borrará permanentemente el archivo en{' '}
                  <code className="rounded bg-slate-100 px-1">xire-media</code>.
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={deletingVisual}
                onClick={() => setVisualDeleteTarget(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deletingVisual}
                onClick={() => void handleConfirmDeleteVisual()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-rose-700 disabled:opacity-60"
              >
                {deletingVisual ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Eliminando...
                  </>
                ) : (
                  <>
                    <Trash2 className="h-3.5 w-3.5" />
                    Sí, eliminar archivo
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Crear / Editar */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4">
          <div className="my-8 w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {editingItem
                    ? 'Editar producto / servicio'
                    : 'Nuevo producto / servicio'}
                </h3>
                <p className="text-xs text-slate-500">
                  Disponible inmediatamente en el POS cuando esté activo.
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                disabled={saving}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSaveItem} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Nombre *
                </label>
                <input
                  type="text"
                  required
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Ej. Orden de tacos al pastor"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Descripción
                </label>
                <textarea
                  rows={2}
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                  placeholder="Detalles, presentación o ingredientes..."
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Categoría
                  </label>
                  <input
                    type="text"
                    list="xire-categorias-list"
                    value={categoria}
                    onChange={(e) => setCategoria(e.target.value)}
                    placeholder="Ej. Caballero, Pizzas"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                  />
                  <datalist id="xire-categorias-list">
                    {CATEGORIAS_SUGERIDAS.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Subcategoría (opcional)
                  </label>
                  <input
                    type="text"
                    value={subcategoria}
                    onChange={(e) => setSubcategoria(e.target.value)}
                    placeholder="Ej. 100ml · 50%, Grande"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Código SKU (opcional)
                  </label>
                  <input
                    type="text"
                    value={codigoSku}
                    onChange={(e) => setCodigoSku(e.target.value)}
                    placeholder="Ej. CAB-100-50"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
              </div>

              {/* Foto del producto */}
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-800">
                    Foto del producto (opcional)
                  </label>
                  {imagenUrl && (
                    <button
                      type="button"
                      onClick={() => setImagenUrl('')}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 hover:text-rose-700"
                    >
                      <Trash2 className="h-3 w-3" />
                      Quitar foto
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white">
                    {imagenUrl ? (
                      <img
                        src={imagenUrl}
                        alt={nombre || 'Vista previa'}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <ImageIcon className="h-6 w-6 text-slate-300" />
                    )}
                  </div>

                  <div className="flex-1 space-y-2">
                    <div className="flex flex-wrap gap-2">
                      <input
                        ref={imageInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        disabled={uploadingImage}
                        onChange={(e) => void handleProductImageUpload(e)}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uploadingImage}
                        onClick={() => imageInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
                      >
                        {uploadingImage ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Subiendo...
                          </>
                        ) : (
                          <>
                            <Upload className="h-3.5 w-3.5" />
                            Subir foto
                          </>
                        )}
                      </button>
                    </div>
                    <input
                      type="url"
                      value={imagenUrl}
                      onChange={(e) => setImagenUrl(e.target.value)}
                      placeholder="O pega una URL de imagen (https://...)"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                    />
                  </div>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Precio de venta (MXN) {variantesForm.length === 0 ? '*' : ''}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required={variantesForm.length === 0}
                    value={precio}
                    onChange={(e) => setPrecio(e.target.value)}
                    placeholder="0.00"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Costo de insumo (MXN)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={costoInsumo}
                    onChange={(e) => setCostoInsumo(e.target.value)}
                    placeholder="0.00"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
                Utilidad bruta unitaria estimada:{' '}
                <span
                  className={`font-bold ${
                    margenEstimado >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {formatearMonedaMXN(margenEstimado)}
                </span>
              </div>

              {/* Variantes / Presentaciones */}
              <div className="space-y-2.5 rounded-xl border border-slate-200 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      Variantes / presentaciones (opcional)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Si agregas presentaciones, el precio base será el menor de ellas.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setVariantesForm((prev) => [
                        ...prev,
                        {
                          uid: `var-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                          etiqueta: '',
                          precio: '',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-3 w-3" />
                    Agregar
                  </button>
                </div>

                {variantesForm.length > 0 && (
                  <div className="space-y-2">
                    {variantesForm.map((v) => (
                      <div
                        key={v.uid}
                        className="grid grid-cols-12 items-center gap-2"
                      >
                        <input
                          type="text"
                          value={v.etiqueta}
                          onChange={(e) =>
                            setVariantesForm((prev) =>
                              prev.map((row) =>
                                row.uid === v.uid
                                  ? { ...row, etiqueta: e.target.value }
                                  : row
                              )
                            )
                          }
                          placeholder="Ej. 30 ml · 33%"
                          className="col-span-7 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500"
                        />
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={v.precio}
                          onChange={(e) =>
                            setVariantesForm((prev) =>
                              prev.map((row) =>
                                row.uid === v.uid
                                  ? { ...row, precio: e.target.value }
                                  : row
                              )
                            )
                          }
                          placeholder="$"
                          className="col-span-4 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-sky-500"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setVariantesForm((prev) =>
                              prev.filter((row) => row.uid !== v.uid)
                            )
                          }
                          className="col-span-1 flex justify-center rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          aria-label="Eliminar variante"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 p-3.5">
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      Controlar inventario
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Descuenta existencias automáticamente al cerrar ventas y avisa al llegar al stock mínimo.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={controlarStock}
                    onChange={(e) => setControlarStock(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                  />
                </label>

                {controlarStock && (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        Stock actual
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={stockActual}
                        onChange={(e) => setStockActual(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        Stock mínimo (alerta)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={stockMinimo}
                        onChange={(e) => setStockMinimo(e.target.value)}
                        placeholder="3"
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        Unidad
                      </label>
                      <select
                        value={unidadMedida}
                        onChange={(e) => setUnidadMedida(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                      >
                        <option value="piezas">Piezas</option>
                        <option value="litros">Litros</option>
                        <option value="kg">Kilogramos (kg)</option>
                      </select>
                    </div>
                  </div>
                )}

                {(giroMaestro === 'citas' ||
                  giroMaestro === 'talleres' ||
                  giroMaestro === 'captacion') && (
                  <div className="border-t border-slate-100 pt-3">
                    <label className="block text-xs font-semibold text-slate-800">
                      Duración estimada del servicio / cita (minutos)
                    </label>
                    <select
                      value={duracionMin}
                      onChange={(e) => setDuracionMin(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-sky-500"
                    >
                      <option value="15">15 minutos</option>
                      <option value="30">30 minutos</option>
                      <option value="45">45 minutos</option>
                      <option value="60">60 minutos (1 hora)</option>
                      <option value="90">90 minutos (1.5 horas)</option>
                      <option value="120">120 minutos (2 horas)</option>
                    </select>
                  </div>
                )}

                <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-slate-100 pt-3">
                  <span className="text-xs font-semibold text-slate-900">
                    Visible y activo para venta
                  </span>
                  <input
                    type="checkbox"
                    checked={activo}
                    onChange={(e) => setActivo(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                  />
                </label>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={saving}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || uploadingImage}
                  className="btn-brand-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition disabled:opacity-60"
                >
                  {saving ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Guardando...
                    </>
                  ) : editingItem ? (
                    'Guardar cambios'
                  ) : (
                    'Crear producto'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Importar Excel / CSV */}
      {importModalOpen && (
        <ImportarCatalogoModal
          empresaId={empresaId}
          giroMaestro={giroMaestro}
          canDelete={canDelete}
          categoriasExistentes={categorias}
          initialFile={pendingImportFile}
          onClose={() => {
            setImportModalOpen(false);
            setPendingImportFile(null);
          }}
          onImported={async (resumenMsg) => {
            await onRefreshData();
            setImportModalOpen(false);
            setPendingImportFile(null);
            setErrorMsg(null);
            setSuccessMsg(resumenMsg);
          }}
        />
      )}
    </div>
  );
}

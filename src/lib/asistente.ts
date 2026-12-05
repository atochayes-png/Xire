import {
  buildLocationMapsHref,
  DEFAULT_ASISTENTE_NOMBRE,
  type DatosCobroParsed,
  type IdentidadVisualParsed,
} from '@/lib/branding';
import { getPrecioYVariantesItem } from '@/lib/catalogo';
import { formatearMonedaMXN } from '@/lib/format';
import type {
  CatalogoItem,
  CatalogoVisualItem,
  TonoAsistente,
} from '@/types/database';

export type AsistenteChipId =
  | 'horarios'
  | 'envios'
  | 'ubicacion'
  | 'pagos'
  | 'catalogos';

export interface AsistenteQuickChip {
  id: AsistenteChipId;
  label: string;
  query: string;
}

export const ASISTENTE_QUICK_CHIPS: AsistenteQuickChip[] = [
  { id: 'horarios', label: '🕒 Horarios', query: '🕒 Horarios' },
  { id: 'envios', label: '🚚 Envíos y entrega', query: '🚚 Envíos y entrega' },
  { id: 'ubicacion', label: '📍 Ubicación y Maps', query: '📍 Ubicación y Maps' },
  { id: 'pagos', label: '💳 Métodos de pago', query: '💳 Métodos de pago' },
  {
    id: 'catalogos',
    label: '📋 Ver catálogos / precios',
    query: '📋 Ver catálogos / precios',
  },
];

export interface AsistenteProductoMatch {
  id: string;
  nombre: string;
  descripcion: string;
  categoria: string;
  precioTexto: string;
  variantesTexto?: string;
  agotado: boolean;
}

export interface AsistenteReply {
  text: string;
  mapsLink?: { url: string; label: string };
  catalogos?: CatalogoVisualItem[];
  productos?: AsistenteProductoMatch[];
  datosCobro?: DatosCobroParsed;
  suggestWhatsApp?: boolean;
  whatsappContextHint?: string;
}

export interface AsistenteContext {
  empresaNombre: string;
  identidad: IdentidadVisualParsed;
  datosCobro: DatosCobroParsed;
  catalogo: CatalogoItem[];
}

const STOP_WORDS = new Set([
  'hola',
  'buenos',
  'buenas',
  'dias',
  'tardes',
  'noches',
  'por',
  'favor',
  'disculpa',
  'disculpe',
  'oye',
  'oiga',
  'que',
  'cual',
  'cuales',
  'como',
  'donde',
  'cuando',
  'cuanto',
  'cuanta',
  'cuantos',
  'cuantas',
  'vale',
  'valen',
  'cuesta',
  'cuestan',
  'precio',
  'precios',
  'tienen',
  'tienes',
  'tiene',
  'manejan',
  'maneja',
  'venden',
  'vende',
  'hay',
  'busco',
  'quiero',
  'necesito',
  'info',
  'informacion',
  'sobre',
  'acerca',
  'del',
  'de',
  'la',
  'el',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'con',
  'sin',
  'para',
  'me',
  'nos',
  'puedes',
  'puede',
  'dar',
  'decir',
  'saber',
  'ver',
  'producto',
  'productos',
  'servicio',
  'servicios',
  'cotizar',
]);

export function normalizarTextoAsistente(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizar(input: string): string[] {
  const norm = normalizarTextoAsistente(input);
  if (!norm) return [];
  return norm.split(' ').filter((t) => t.length > 0);
}

function contieneFraseOToken(
  normalizedQuery: string,
  tokens: string[],
  keywords: string[]
): boolean {
  for (const kw of keywords) {
    if (kw.includes(' ')) {
      if (normalizedQuery.includes(kw)) return true;
    } else if (tokens.includes(kw)) {
      return true;
    }
  }
  return false;
}

function hasCustomTextOverlap(
  queryTokens: string[],
  targetText: string
): boolean {
  if (!targetText.trim()) return false;
  const meaningfulQuery = queryTokens.filter(
    (t) => t.length >= 4 && !STOP_WORDS.has(t)
  );
  if (meaningfulQuery.length === 0) return false;

  const targetTokens = new Set(
    tokenizar(targetText).filter((t) => t.length >= 4 && !STOP_WORDS.has(t))
  );
  for (const qt of meaningfulQuery) {
    if (targetTokens.has(qt)) return true;
    for (const tt of targetTokens) {
      if (
        (qt.length >= 5 && tt.startsWith(qt.slice(0, 5))) ||
        (tt.length >= 5 && qt.startsWith(tt.slice(0, 5)))
      ) {
        return true;
      }
    }
  }
  return false;
}

function buscarProductosEnCatalogo(
  query: string,
  catalogo: CatalogoItem[]
): AsistenteProductoMatch[] {
  const cleanTokens = tokenizar(query).filter(
    (t) => t.length >= 2 && !STOP_WORDS.has(t)
  );
  if (cleanTokens.length === 0 || catalogo.length === 0) {
    return [];
  }

  const phrase = cleanTokens.join(' ');
  const scored: { item: CatalogoItem; score: number }[] = [];

  for (const item of catalogo) {
    const nombreNorm = normalizarTextoAsistente(item.nombre);
    const descNorm = normalizarTextoAsistente(item.descripcion ?? '');
    const catNorm = normalizarTextoAsistente(item.categoria ?? '');
    const { variantes } = getPrecioYVariantesItem(item);
    const variantesNorm = normalizarTextoAsistente(
      variantes.map((v) => v.etiqueta).join(' ')
    );

    const combined = `${nombreNorm} ${catNorm} ${descNorm} ${variantesNorm}`.trim();
    const combinedTokens = combined.split(' ').filter(Boolean);

    let score = 0;

    if (nombreNorm === phrase) {
      score += 120;
    } else if (phrase.length >= 3 && nombreNorm.includes(phrase)) {
      score += 80;
    } else if (phrase.length >= 3 && combined.includes(phrase)) {
      score += 45;
    }

    let matchedTokenCount = 0;
    for (const qt of cleanTokens) {
      if (nombreNorm.split(' ').includes(qt)) {
        score += 35;
        matchedTokenCount += 1;
      } else if (nombreNorm.includes(qt) && qt.length >= 3) {
        score += 24;
        matchedTokenCount += 1;
      } else if (
        combinedTokens.some(
          (ct) =>
            ct === qt ||
            (qt.length >= 4 && (ct.startsWith(qt) || qt.startsWith(ct)))
        )
      ) {
        score += 16;
        matchedTokenCount += 1;
      } else if (qt.length >= 4 && combined.includes(qt)) {
        score += 12;
        matchedTokenCount += 1;
      }
    }

    if (matchedTokenCount === cleanTokens.length && cleanTokens.length > 1) {
      score += 25;
    }

    if (score >= 16) {
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, 5).map(({ item }) => {
    const { precioBase, tieneVariantes, variantes } =
      getPrecioYVariantesItem(item);
    const agotado = item.controlar_stock && item.stock_actual <= 0;
    return {
      id: item.id,
      nombre: item.nombre,
      descripcion: item.descripcion?.trim() ?? '',
      categoria: item.categoria?.trim() || 'General',
      precioTexto: tieneVariantes
        ? `Desde ${formatearMonedaMXN(precioBase)}`
        : formatearMonedaMXN(Number(item.precio) || 0),
      variantesTexto: tieneVariantes
        ? variantes
            .map((v) => `${v.etiqueta}: ${formatearMonedaMXN(v.precio)}`)
            .join(' · ')
        : undefined,
      agotado,
    };
  });
}

export function buildSaludoInicialAsistente(
  empresaNombre: string,
  nombreAsistente: string,
  tono: TonoAsistente
): string {
  const nombre = nombreAsistente.trim() || DEFAULT_ASISTENTE_NOMBRE;

  switch (tono) {
    case 'elegante':
      return `Bienvenido a ${empresaNombre}. Soy ${nombre}, su asistente virtual. Será un gusto brindarle información sobre nuestros horarios, envíos, ubicación, métodos de pago o catálogo de productos. ¿En qué puedo asistirle hoy?`;
    case 'directo':
      return `Hola, soy ${nombre} (${empresaNombre}). Elige una opción rápida o escribe el producto o duda que quieres consultar.`;
    case 'amigable':
    default:
      return `¡Hola! Soy ${nombre}, el asistente de ${empresaNombre} 😊 Estoy para ayudarte con horarios, envíos, ubicación, pagos o precios de cualquier producto. ¿Qué te gustaría saber?`;
  }
}

function tonoText(
  tono: TonoAsistente,
  variants: { elegante: string; amigable: string; directo: string }
): string {
  return variants[tono] ?? variants.amigable;
}

function buildHorariosReply(ctx: AsistenteContext): AsistenteReply {
  const { horarios, tono } = ctx.identidad.entrenamiento_asistente;
  if (horarios) {
    return {
      text: `${tonoText(tono, {
        elegante: 'Con mucho gusto le comparto nuestros horarios de atención:',
        amigable: '¡Claro! Estos son nuestros horarios de atención:',
        directo: 'Horarios de atención:',
      })}\n\n🕒 ${horarios}`,
    };
  }

  return {
    text: tonoText(tono, {
      elegante:
        'Por el momento no tenemos un horario publicado en esta sección. Le invitamos a confirmarlo directamente por WhatsApp.',
      amigable:
        'Aún no tenemos publicados nuestros horarios aquí, pero con gusto te los confirmamos al instante por WhatsApp.',
      directo:
        'Horarios no especificados aquí. Confírmalos directo por WhatsApp.',
    }),
    suggestWhatsApp: true,
    whatsappContextHint: 'Consultar horarios de atención',
  };
}

function buildEnviosReply(ctx: AsistenteContext): AsistenteReply {
  const { tiene_envio, detalles_envio, tono } =
    ctx.identidad.entrenamiento_asistente;

  if (tiene_envio) {
    const detalle = detalles_envio
      ? `\n\n🚚 ${detalles_envio}`
      : '\n\nContáctanos por WhatsApp para confirmar tu zona de cobertura, costo y tiempo estimado de entrega.';
    return {
      text: `${tonoText(tono, {
        elegante: 'Sí contamos con servicio de envío a domicilio.',
        amigable: '¡Sí! Contamos con servicio de envío y entrega a domicilio.',
        directo: 'Sí tenemos envíos a domicilio.',
      })}${detalle}`,
      suggestWhatsApp: !detalles_envio,
    };
  }

  const extra = detalles_envio ? `\n\nℹ️ ${detalles_envio}` : '';
  return {
    text: `${tonoText(tono, {
      elegante:
        'Por el momento no contamos con servicio de envío a domicilio habilitado; puede realizar su pedido y recogerlo directamente.',
      amigable:
        'Por ahora no tenemos servicio a domicilio activado, pero puedes hacer tu pedido aquí y pasar a recogerlo.',
      directo: 'Por ahora solo entregas en sucursal (sin envío a domicilio).',
    })}${extra}`,
    suggestWhatsApp: true,
    whatsappContextHint: 'Consultar opciones de entrega o recolección',
  };
}

function buildUbicacionReply(ctx: AsistenteContext): AsistenteReply {
  const { ubicacion, maps_url, entrenamiento_asistente } = ctx.identidad;
  const { tono } = entrenamiento_asistente;
  const mapsHref = buildLocationMapsHref(ubicacion, maps_url);

  if (ubicacion || mapsHref) {
    const direccionTexto =
      ubicacion && !/^https?:\/\//i.test(ubicacion)
        ? `\n\n📍 ${ubicacion}`
        : '';
    return {
      text: `${tonoText(tono, {
        elegante: 'Con mucho gusto le comparto nuestra ubicación:',
        amigable: '¡Aquí nos encuentras! Te dejo nuestra ubicación:',
        directo: 'Ubicación del negocio:',
      })}${direccionTexto}`,
      mapsLink: mapsHref
        ? { url: mapsHref, label: 'Abrir en Google Maps' }
        : undefined,
    };
  }

  return {
    text: tonoText(tono, {
      elegante:
        'Aún no contamos con una dirección publicada. Puede solicitar la ubicación exacta por WhatsApp.',
      amigable:
        'Todavía no tenemos la dirección cargada aquí, ¡escríbenos por WhatsApp y te mandamos el pin al momento!',
      directo: 'Ubicación no registrada aquí. Solicítala por WhatsApp.',
    }),
    suggestWhatsApp: true,
    whatsappContextHint: 'Solicitar ubicación del negocio',
  };
}

function buildPagosReply(ctx: AsistenteContext): AsistenteReply {
  const { tono } = ctx.identidad.entrenamiento_asistente;
  const { banco, clabe, titular } = ctx.datosCobro;
  const hasBank = Boolean(banco || clabe || titular);

  const intro = tonoText(tono, {
    elegante:
      'Para su comodidad, en nuestra tienda en línea aceptamos pago en Efectivo y Transferencia bancaria (SPEI).',
    amigable:
      '¡Aceptamos pagos en Efectivo y por Transferencia SPEI al hacer tu pedido en línea!',
    directo: 'Métodos de pago activos en tienda: Efectivo y Transferencia SPEI.',
  });

  if (hasBank) {
    return {
      text: `${intro}\n\nSi eliges transferencia SPEI, estos son nuestros datos de cobro:`,
      datosCobro: ctx.datosCobro,
    };
  }

  return {
    text: `${intro}\n\nSi eliges transferencia, te compartiremos la cuenta al confirmar tu pedido o por WhatsApp.`,
  };
}

function buildCatalogosReply(ctx: AsistenteContext): AsistenteReply {
  const { tono } = ctx.identidad.entrenamiento_asistente;
  const { catalogos_visuales } = ctx.identidad;
  const totalProductos = ctx.catalogo.length;

  const categorias = Array.from(
    new Set(ctx.catalogo.map((i) => i.categoria?.trim() || 'General'))
  ).sort((a, b) => a.localeCompare(b));

  const partes: string[] = [];

  if (catalogos_visuales.length > 0) {
    partes.push(
      tonoText(tono, {
        elegante:
          'Ponemos a su disposición nuestros catálogos y listas de precios descargables:',
        amigable:
          '¡Aquí tienes nuestros catálogos y listas de precios para ver o descargar!',
        directo: 'Catálogos y listas de precios disponibles:',
      })
    );
  } else if (totalProductos > 0) {
    partes.push(
      tonoText(tono, {
        elegante: `Contamos con ${totalProductos} productos disponibles en nuestro catálogo digital.`,
        amigable: `Tenemos ${totalProductos} productos publicados aquí en la tienda.`,
        directo: `${totalProductos} productos disponibles en el catálogo.`,
      })
    );
  } else {
    return {
      text: tonoText(tono, {
        elegante:
          'Por el momento no hay catálogos ni productos publicados. Con gusto le cotizamos directamente por WhatsApp.',
        amigable:
          'Aún no hay productos o archivos publicados aquí, pero mándanos un WhatsApp y te cotizamos al momento.',
        directo: 'Sin catálogo publicado aún. Cotiza directo por WhatsApp.',
      }),
      suggestWhatsApp: true,
      whatsappContextHint: 'Solicitar catálogo y precios',
    };
  }

  if (totalProductos > 0) {
    const catText =
      categorias.length > 0
        ? ` Categorías: ${categorias.slice(0, 6).join(', ')}${categorias.length > 6 ? '…' : ''}.`
        : '';
    partes.push(
      `También puedes escribirme el nombre de cualquier producto (ej. "${ctx.catalogo[0].nombre}") para decirte su precio exacto.${catText}`
    );
  }

  return {
    text: partes.join('\n\n'),
    catalogos:
      catalogos_visuales.length > 0 ? catalogos_visuales : undefined,
  };
}

function buildReglasReply(ctx: AsistenteContext): AsistenteReply {
  const { reglas_negocio, tono } = ctx.identidad.entrenamiento_asistente;
  if (reglas_negocio) {
    return {
      text: `${tonoText(tono, {
        elegante:
          'Con gusto le comparto nuestras políticas y condiciones de servicio:',
        amigable: 'Te comparto nuestras condiciones y preguntas frecuentes:',
        directo: 'Reglas y condiciones del negocio:',
      })}\n\n📌 ${reglas_negocio}`,
    };
  }

  return {
    text: tonoText(tono, {
      elegante:
        'No contamos con condiciones especiales adicionales registradas. Si tiene alguna solicitud particular, con gusto la atendemos por WhatsApp.',
      amigable:
        'No tenemos restricciones especiales publicadas. Si tienes una petición o duda específica, escríbenos por WhatsApp y lo revisamos contigo.',
      directo:
        'Sin reglas adicionales registradas. Confirma casos especiales por WhatsApp.',
    }),
    suggestWhatsApp: true,
    whatsappContextHint: 'Consultar condiciones especiales del negocio',
  };
}

export function generarRespuestaAsistente(
  rawQuery: string,
  ctx: AsistenteContext,
  chipId?: AsistenteChipId
): AsistenteReply {
  const { entrenamiento_asistente } = ctx.identidad;
  const { tono, nombre_asistente } = entrenamiento_asistente;

  if (chipId === 'horarios') return buildHorariosReply(ctx);
  if (chipId === 'envios') return buildEnviosReply(ctx);
  if (chipId === 'ubicacion') return buildUbicacionReply(ctx);
  if (chipId === 'pagos') return buildPagosReply(ctx);
  if (chipId === 'catalogos') return buildCatalogosReply(ctx);

  const normalized = normalizarTextoAsistente(rawQuery);
  const tokens = tokenizar(rawQuery);

  if (!normalized) {
    return {
      text: buildSaludoInicialAsistente(
        ctx.empresaNombre,
        nombre_asistente,
        tono
      ),
    };
  }

  const matchesHorarios = contieneFraseOToken(normalized, tokens, [
    'horario',
    'horarios',
    'hora',
    'horas',
    'abren',
    'abre',
    'abierto',
    'abierta',
    'cierran',
    'cierra',
    'cerrado',
    'atencion',
    'lunes',
    'martes',
    'miercoles',
    'jueves',
    'viernes',
    'sabado',
    'domingo',
    'cuando abren',
    'hasta que hora',
  ]);
  if (matchesHorarios) return buildHorariosReply(ctx);

  const matchesEnvios = contieneFraseOToken(normalized, tokens, [
    'envio',
    'envios',
    'domicilio',
    'reparto',
    'entrega',
    'entregas',
    'llevan',
    'mandan',
    'envian',
    'enviar',
    'envio gratis',
    'costo de envio',
    'zona',
    'zonas',
    'cobertura',
    'recoger',
    'tarda',
    'tardan',
  ]);
  if (matchesEnvios) return buildEnviosReply(ctx);

  const matchesUbicacion = contieneFraseOToken(normalized, tokens, [
    'ubicacion',
    'direccion',
    'donde estan',
    'donde quedan',
    'donde se encuentran',
    'donde es',
    'como llegar',
    'mapa',
    'maps',
    'google maps',
    'sucursal',
    'local',
    'tienda fisica',
  ]);
  if (matchesUbicacion) return buildUbicacionReply(ctx);

  const matchesPagos = contieneFraseOToken(normalized, tokens, [
    'pago',
    'pagos',
    'pagar',
    'metodo',
    'metodos',
    'transferencia',
    'transferencias',
    'spei',
    'clabe',
    'cuenta',
    'banco',
    'bancarios',
    'tarjeta',
    'tarjetas',
    'efectivo',
    'deposito',
    'cobran',
  ]);
  if (matchesPagos) return buildPagosReply(ctx);

  const matchesReglas = contieneFraseOToken(normalized, tokens, [
    'regla',
    'reglas',
    'condicion',
    'condiciones',
    'politica',
    'politicas',
    'garantia',
    'garantias',
    'relleno',
    'rellenos',
    'envase',
    'envases',
    'cambio',
    'cambios',
    'devolucion',
    'devoluciones',
    'anticipo',
    'urgente',
    'urgentes',
    'mayoreo',
    'factura',
    'facturacion',
    'requisito',
    'requisitos',
    'faq',
  ]);
  if (matchesReglas) return buildReglasReply(ctx);

  const isGenericCatalogQuery = contieneFraseOToken(normalized, tokens, [
    'catalogo',
    'catalogos',
    'menu',
    'lista de precios',
    'ver catalogos',
    'ver precios',
    'pdf',
    'que venden',
    'que tienen',
  ]);
  if (isGenericCatalogQuery && tokens.length <= 5) {
    return buildCatalogosReply(ctx);
  }

  // Búsqueda inteligente en catálogo_items
  const productos = buscarProductosEnCatalogo(rawQuery, ctx.catalogo);
  if (productos.length > 0) {
    const singular = productos.length === 1;
    const intro = tonoText(tono, {
      elegante: singular
        ? 'Encontré este artículo en nuestro catálogo:'
        : `Encontré ${productos.length} opciones relacionadas en nuestro catálogo:`,
      amigable: singular
        ? '¡Sí! Esto es lo que encontré en nuestro catálogo:'
        : `¡Encontré ${productos.length} opciones para ti en nuestro catálogo!`,
      directo: singular
        ? 'Coincidencia en catálogo:'
        : `${productos.length} coincidencias en catálogo:`,
    });

    return {
      text: intro,
      productos,
    };
  }

  // Coincidencia semántica con textos libres entrenados por el dueño
  if (hasCustomTextOverlap(tokens, entrenamiento_asistente.reglas_negocio)) {
    return buildReglasReply(ctx);
  }
  if (hasCustomTextOverlap(tokens, entrenamiento_asistente.detalles_envio)) {
    return buildEnviosReply(ctx);
  }
  if (hasCustomTextOverlap(tokens, entrenamiento_asistente.horarios)) {
    return buildHorariosReply(ctx);
  }

  // Saludos y agradecimientos cortos
  if (
    tokens.length <= 4 &&
    contieneFraseOToken(normalized, tokens, [
      'hola',
      'buenos dias',
      'buenas tardes',
      'buenas noches',
      'que tal',
      'hey',
      'saludos',
    ])
  ) {
    return {
      text: buildSaludoInicialAsistente(
        ctx.empresaNombre,
        nombre_asistente,
        tono
      ),
    };
  }

  if (
    tokens.length <= 4 &&
    contieneFraseOToken(normalized, tokens, [
      'gracias',
      'muchas gracias',
      'perfecto',
      'excelente',
      'listo',
      'ok',
      'vale',
      'de acuerdo',
      'genial',
    ])
  ) {
    return {
      text: tonoText(tono, {
        elegante:
          'Con todo gusto. Si requiere algo más, quedo a su entera disposición.',
        amigable:
          '¡Para servirte! 😊 Si necesitas algo más, aquí sigo o puedes escribirnos directo por WhatsApp.',
        directo: 'Con gusto. Aquí sigo si necesitas otro dato.',
      }),
    };
  }

  // Si parece pregunta de producto/precio sin coincidencia
  const isProductIntent = contieneFraseOToken(normalized, tokens, [
    'cuanto vale',
    'cuanto cuesta',
    'precio',
    'tienen',
    'tienes',
    'manejan',
    'venden',
    'hay',
    'busco',
    'cotizar',
  ]);

  if (isProductIntent) {
    return {
      text: tonoText(tono, {
        elegante: `No encontré una coincidencia exacta para "${rawQuery.trim()}" en nuestro catálogo en línea. Le invito a consultar directamente por WhatsApp para verificar existencias o cotizarle.`,
        amigable: `No encontré una coincidencia exacta para "${rawQuery.trim()}" en el catálogo en línea, pero mándanos un WhatsApp y con gusto te confirmamos precio y disponibilidad.`,
        directo: `Sin coincidencias para "${rawQuery.trim()}" en el catálogo. Confirma disponibilidad y precio por WhatsApp.`,
      }),
      catalogos:
        ctx.identidad.catalogos_visuales.length > 0
          ? ctx.identidad.catalogos_visuales
          : undefined,
      suggestWhatsApp: true,
      whatsappContextHint: rawQuery.trim(),
    };
  }

  return {
    text: tonoText(tono, {
      elegante: `No cuento con una respuesta específica para "${rawQuery.trim()}". Puede usar los botones rápidos para consultar horarios, envíos, ubicación, pagos o catálogos, o bien escribirnos directamente por WhatsApp.`,
      amigable: `Mmm, no estoy seguro de cómo responder a "${rawQuery.trim()}" 😅 Puedes tocar alguno de los botones de abajo (horarios, envíos, ubicación, pagos o precios) o escribirnos directo por WhatsApp.`,
      directo: `No encontré información sobre "${rawQuery.trim()}". Usa las opciones rápidas o contáctanos directo por WhatsApp.`,
    }),
    suggestWhatsApp: true,
    whatsappContextHint: rawQuery.trim(),
  };
}

export function buildAsistenteWhatsAppUrl(
  empresaNombre: string,
  nombreAsistente: string,
  whatsapp: string,
  userQueries: string[]
): string {
  const cleanName = nombreAsistente.trim() || DEFAULT_ASISTENTE_NOMBRE;
  const recentQueries = userQueries
    .map((q) => q.trim())
    .filter(Boolean)
    .slice(-3);

  const lines: string[] = [
    `¡Hola *${empresaNombre}*! Estuve platicando con ${cleanName} en su tienda digital.`,
  ];

  if (recentQueries.length > 0) {
    lines.push('');
    lines.push('*Consulta:*');
    for (const q of recentQueries) {
      lines.push(`• ${q}`);
    }
  }

  lines.push('');
  lines.push('¿Me podrían apoyar para continuar con mi pedido o duda?');

  const base = whatsapp ? `https://wa.me/52${whatsapp}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(lines.join('\n'))}`;
}

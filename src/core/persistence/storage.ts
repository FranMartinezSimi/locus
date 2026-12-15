import type {
  BoardDocument,
  BoardEdge,
  BoardNode,
  InkStroke,
  ThemeId,
} from '../../domain/types';

export const DB_NAME = 'locus-db';
export const STORE_NAME = 'documents';
export const CURRENT_DOC_KEY = 'current';
export const LOCUS_FILE_EXT = '.locus';
const DB_VERSION = 1;

const VALID_THEMES: ReadonlySet<string> = new Set<ThemeId>(['white', 'cream', 'dark']);
const VALID_NODE_TYPES: ReadonlySet<string> = new Set([
  'dataset',
  'transform',
  'math',
  'plot',
  'note',
  'shape',
]);
const VALID_INK_MODES: ReadonlySet<string> = new Set(['smooth', 'autoshape', 'highlighter']);
const VALID_POINTER_TYPES: ReadonlySet<string> = new Set(['mouse', 'pen', 'touch']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function assertValidNode(item: unknown, index: number): asserts item is BoardNode {
  if (!isRecord(item)) {
    throw new Error(`Nodo inválido en índice ${index}: se esperaba un objeto.`);
  }
  if (typeof item.id !== 'string' || item.id.length === 0) {
    throw new Error(`Nodo inválido en índice ${index}: falta "id".`);
  }
  if (typeof item.title !== 'string') {
    throw new Error(`Nodo "${item.id}" inválido: falta "title".`);
  }
  if (typeof item.type !== 'string' || !VALID_NODE_TYPES.has(item.type)) {
    throw new Error(`Nodo "${item.id}" inválido: tipo "${String(item.type)}" no soportado.`);
  }
  if (!isFiniteNumber(item.x) || !isFiniteNumber(item.y) || !isFiniteNumber(item.width)) {
    throw new Error(`Nodo "${item.id}" inválido: geometría (x, y, width) debe ser numérica.`);
  }
}

function assertValidEdge(item: unknown, index: number): asserts item is BoardEdge {
  if (!isRecord(item)) {
    throw new Error(`Conexión inválida en índice ${index}: se esperaba un objeto.`);
  }
  if (
    typeof item.id !== 'string' ||
    typeof item.source !== 'string' ||
    typeof item.target !== 'string'
  ) {
    throw new Error(`Conexión inválida en índice ${index}: requiere id, source y target.`);
  }
}

function assertValidStroke(item: unknown, index: number): asserts item is InkStroke {
  if (!isRecord(item)) {
    throw new Error(`Trazo inválido en índice ${index}: se esperaba un objeto.`);
  }
  if (typeof item.id !== 'string' || item.id.length === 0) {
    throw new Error(`Trazo inválido en índice ${index}: falta "id".`);
  }
  if (typeof item.mode !== 'string' || !VALID_INK_MODES.has(item.mode)) {
    throw new Error(`Trazo "${item.id}" inválido: modo "${String(item.mode)}" no soportado.`);
  }
  if (typeof item.pointerType !== 'string' || !VALID_POINTER_TYPES.has(item.pointerType)) {
    throw new Error(
      `Trazo "${item.id}" inválido: pointerType "${String(item.pointerType)}" no soportado.`,
    );
  }
  if (!Array.isArray(item.points)) {
    throw new Error(`Trazo "${item.id}" inválido: "points" debe ser un arreglo.`);
  }
}

function validateBoardDocument(raw: unknown): BoardDocument {
  if (!isRecord(raw)) {
    throw new Error('Documento .pizarra.json inválido: se esperaba un objeto raíz.');
  }
  if (raw.version !== 1) {
    throw new Error(
      `Versión de documento no soportada (${String(raw.version)}). Se esperaba versión 1.`,
    );
  }
  if (typeof raw.title !== 'string') {
    throw new Error('Documento inválido: falta el campo "title".');
  }
  if (typeof raw.theme !== 'string' || !VALID_THEMES.has(raw.theme)) {
    throw new Error(`Documento inválido: tema "${String(raw.theme)}" no reconocido.`);
  }
  if (!Array.isArray(raw.nodes)) {
    throw new Error('Documento inválido: "nodes" debe ser un arreglo.');
  }
  if (!Array.isArray(raw.edges)) {
    throw new Error('Documento inválido: "edges" debe ser un arreglo.');
  }
  if (!Array.isArray(raw.strokes)) {
    throw new Error('Documento inválido: "strokes" debe ser un arreglo.');
  }

  raw.nodes.forEach((node, index) => assertValidNode(node, index));
  raw.edges.forEach((edge, index) => assertValidEdge(edge, index));
  raw.strokes.forEach((stroke, index) => assertValidStroke(stroke, index));

  return {
    schema: 'locus/1',
    version: 1,
    title: raw.title,
    theme: raw.theme as ThemeId,
    nodes: raw.nodes as readonly BoardNode[],
    edges: raw.edges as readonly BoardEdge[],
    strokes: raw.strokes as readonly InkStroke[],
  };
}

/**
 * Serializes a `BoardDocument` into formatted JSON for `.locus` export.
 */
export function serializeBoard(doc: BoardDocument): string {
  const normalized: BoardDocument = {
    schema: 'locus/1',
    ...doc,
    version: 1,
  };
  return JSON.stringify(normalized, null, 2);
}

/**
 * Parses and validates a `.locus` (or legacy `.pizarra.json`) string at the persistence boundary.
 * Throws a descriptive `Error` if the JSON syntax, schema version, or structure is invalid.
 */
export function deserializeBoard(json: string): BoardDocument {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'sintaxis desconocida';
    throw new Error(`Archivo .locus malformado: ${detail}`);
  }
  return validateBoardDocument(parsed);
}

function openBoardDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('No se pudo abrir IndexedDB para Pizarra Viva.'));
  });
}

/**
 * Saves the active `BoardDocument` to IndexedDB (`pizarra-viva-db` / `documents` / `current`).
 * Safely no-ops when `indexedDB` is unavailable (e.g., Node test environments).
 */
export async function saveBoardToIndexedDB(doc: BoardDocument): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    return;
  }

  const db = await openBoardDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(doc, CURRENT_DOC_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error('Error guardando la pizarra en IndexedDB.'));
      tx.onabort = () =>
        reject(tx.error ?? new Error('Transacción abortada al guardar en IndexedDB.'));
    });
  } finally {
    db.close();
  }
}

/**
 * Loads the persisted `BoardDocument` from IndexedDB, validating it at the boundary.
 * Returns `null` when `indexedDB` is unavailable, empty, or corrupted.
 */
export async function loadBoardFromIndexedDB(): Promise<BoardDocument | null> {
  if (typeof indexedDB === 'undefined') {
    return null;
  }

  const db = await openBoardDatabase();
  try {
    const raw = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(CURRENT_DOC_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () =>
        reject(req.error ?? new Error('Error leyendo la pizarra desde IndexedDB.'));
    });

    if (raw === undefined || raw === null) {
      return null;
    }

    return validateBoardDocument(raw);
  } catch {
    return null;
  } finally {
    db.close();
  }
}

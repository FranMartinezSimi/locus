import { invoke } from '@tauri-apps/api/core';
import type { BoardDocument } from '../../domain/types';
import { CURRENT_DOC_KEY, deserializeBoard, serializeBoard } from './storage';

export interface BoardMeta {
  readonly id: string;
  readonly title: string;
  readonly updated_at: number;
}

/**
 * Returns true when running inside a Tauri v2 desktop webview.
 */
export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function isValidBoardMeta(value: unknown): value is BoardMeta {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    record.id.length > 0 &&
    typeof record.title === 'string' &&
    typeof record.updated_at === 'number' &&
    Number.isFinite(record.updated_at)
  );
}

/**
 * Persists a `BoardDocument` to the desktop SQLite database via Tauri IPC.
 * Returns `false` safely when not running on Tauri desktop or if IPC fails.
 */
export async function saveBoardToSqlite(
  doc: BoardDocument,
  id: string = CURRENT_DOC_KEY,
): Promise<boolean> {
  if (!isTauriDesktop()) {
    return false;
  }

  const boardId = id.trim();
  if (boardId.length === 0) {
    return false;
  }

  try {
    await invoke<void>('save_board_sqlite', {
      id: boardId,
      title: doc.title,
      documentJson: serializeBoard(doc),
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads and validates a `BoardDocument` from the desktop SQLite database via Tauri IPC.
 * Returns `null` safely when not running on Tauri desktop, not found, or invalid.
 */
export async function loadBoardFromSqlite(
  id: string = CURRENT_DOC_KEY,
): Promise<BoardDocument | null> {
  if (!isTauriDesktop()) {
    return null;
  }

  const boardId = id.trim();
  if (boardId.length === 0) {
    return null;
  }

  try {
    const raw = await invoke<string | null>('load_board_sqlite', { id: boardId });
    if (typeof raw !== 'string' || raw.trim().length === 0) {
      return null;
    }
    return deserializeBoard(raw);
  } catch {
    return null;
  }
}

/**
 * Lists saved board metadata entries from the desktop SQLite database.
 * Returns an empty list safely when not running on Tauri desktop or if IPC fails.
 */
export async function listBoardsFromSqlite(): Promise<readonly BoardMeta[]> {
  if (!isTauriDesktop()) {
    return [];
  }

  try {
    const raw = await invoke<unknown>('list_boards_sqlite');
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw.filter(isValidBoardMeta);
  } catch {
    return [];
  }
}

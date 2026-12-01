use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

const CREATE_BOARDS_TABLE_SQL: &str = "
CREATE TABLE IF NOT EXISTS boards (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    document_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);";

const UPSERT_BOARD_SQL: &str = "
INSERT INTO boards (id, title, document_json, updated_at)
VALUES (?1, ?2, ?3, ?4)
ON CONFLICT(id) DO UPDATE SET
    title = excluded.title,
    document_json = excluded.document_json,
    updated_at = excluded.updated_at;";

const SELECT_BOARD_SQL: &str = "SELECT document_json FROM boards WHERE id = ?1;";

const LIST_BOARDS_SQL: &str = "
SELECT id, title, updated_at
FROM boards
ORDER BY updated_at DESC, id ASC;";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BoardMeta {
    pub id: String,
    pub title: String,
    pub updated_at: i64,
}

pub struct BoardDb {
    conn: Connection,
}

fn current_unix_timestamp() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs() as i64)
        .unwrap_or(0)
}

fn validate_board_id(id: &str) -> Result<&str, String> {
    let trimmed = id.trim();
    if trimmed.is_empty() {
        return Err("Board id must not be empty".to_string());
    }
    Ok(trimmed)
}

impl BoardDb {
    pub fn init_at(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent).map_err(|err| {
                    format!(
                        "Failed to create database parent directory '{}': {err}",
                        parent.display()
                    )
                })?;
            }
        }

        let conn = Connection::open(path)
            .map_err(|err| format!("Failed to open SQLite database '{}': {err}", path.display()))?;

        conn.execute_batch(CREATE_BOARDS_TABLE_SQL)
            .map_err(|err| format!("Failed to initialize boards table: {err}"))?;

        Ok(Self { conn })
    }

    pub fn save_board(&self, id: &str, title: &str, document_json: &str) -> Result<(), String> {
        let valid_id = validate_board_id(id)?;
        if document_json.trim().is_empty() {
            return Err("Document JSON must not be empty".to_string());
        }

        let updated_at = current_unix_timestamp();
        self.conn
            .execute(UPSERT_BOARD_SQL, params![valid_id, title, document_json, updated_at])
            .map_err(|err| format!("Failed to save board '{valid_id}': {err}"))?;

        Ok(())
    }

    pub fn load_board(&self, id: &str) -> Result<Option<String>, String> {
        let valid_id = validate_board_id(id)?;

        self.conn
            .query_row(SELECT_BOARD_SQL, params![valid_id], |row| row.get::<_, String>(0))
            .optional()
            .map_err(|err| format!("Failed to load board '{valid_id}': {err}"))
    }

    pub fn list_boards(&self) -> Result<Vec<BoardMeta>, String> {
        let mut stmt = self
            .conn
            .prepare(LIST_BOARDS_SQL)
            .map_err(|err| format!("Failed to prepare board list query: {err}"))?;

        let rows = stmt
            .query_map([], |row| {
                Ok(BoardMeta {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    updated_at: row.get(2)?,
                })
            })
            .map_err(|err| format!("Failed to query boards list: {err}"))?;

        let mut boards = Vec::new();
        for row in rows {
            boards.push(row.map_err(|err| format!("Failed to decode board metadata row: {err}"))?);
        }

        Ok(boards)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_COUNTER: AtomicU64 = AtomicU64::new(0);

    struct TempDbPath {
        path: PathBuf,
    }

    impl TempDbPath {
        fn new(name: &str) -> Self {
            let unique = TEST_COUNTER.fetch_add(1, Ordering::Relaxed);
            let pid = std::process::id();
            let path = std::env::temp_dir().join(format!("pizarra_viva_{name}_{pid}_{unique}.db"));
            let _ = fs::remove_file(&path);
            Self { path }
        }
    }

    impl Drop for TempDbPath {
        fn drop(&mut self) {
            let _ = fs::remove_file(&self.path);
        }
    }

    #[test]
    fn init_and_load_missing_returns_none() {
        let temp = TempDbPath::new("init");
        let db = BoardDb::init_at(&temp.path).expect("db should initialize");

        let loaded = db.load_board("missing").expect("load should succeed");
        assert_eq!(loaded, None);

        let listed = db.list_boards().expect("list should succeed");
        assert!(listed.is_empty());
    }

    #[test]
    fn save_and_load_roundtrip() {
        let temp = TempDbPath::new("save_load");
        let db = BoardDb::init_at(&temp.path).expect("db should initialize");

        let payload = r#"{"version":1,"title":"Demo","theme":"white","nodes":[],"edges":[],"strokes":[]}"#;
        db.save_board("current", "Demo", payload)
            .expect("save should succeed");

        let loaded = db.load_board("current").expect("load should succeed");
        assert_eq!(loaded.as_deref(), Some(payload));
    }

    #[test]
    fn save_overwrites_existing_board_idempotently() {
        let temp = TempDbPath::new("upsert");
        let db = BoardDb::init_at(&temp.path).expect("db should initialize");

        let first = r#"{"version":1,"title":"V1","theme":"white","nodes":[],"edges":[],"strokes":[]}"#;
        let second = r#"{"version":1,"title":"V2","theme":"dark","nodes":[],"edges":[],"strokes":[]}"#;

        db.save_board("board-1", "V1", first)
            .expect("initial save should succeed");
        db.save_board("board-1", "V2", second)
            .expect("upsert should succeed");

        let loaded = db.load_board("board-1").expect("load should succeed");
        assert_eq!(loaded.as_deref(), Some(second));

        let listed = db.list_boards().expect("list should succeed");
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, "board-1");
        assert_eq!(listed[0].title, "V2");
        assert!(listed[0].updated_at > 0);
    }

    #[test]
    fn list_boards_returns_all_saved_boards() {
        let temp = TempDbPath::new("list");
        let db = BoardDb::init_at(&temp.path).expect("db should initialize");

        db.save_board("alpha", "Alpha Board", r#"{"version":1}"#)
            .expect("save alpha should succeed");
        db.save_board("beta", "Beta Board", r#"{"version":1}"#)
            .expect("save beta should succeed");

        let listed = db.list_boards().expect("list should succeed");
        assert_eq!(listed.len(), 2);

        let ids: Vec<&str> = listed.iter().map(|b| b.id.as_str()).collect();
        assert!(ids.contains(&"alpha"));
        assert!(ids.contains(&"beta"));
    }

    #[test]
    fn rejects_empty_id_and_empty_document_without_panicking() {
        let temp = TempDbPath::new("validation");
        let db = BoardDb::init_at(&temp.path).expect("db should initialize");

        assert!(db.save_board("   ", "Title", r#"{"version":1}"#).is_err());
        assert!(db.save_board("valid", "Title", "   ").is_err());
        assert!(db.load_board("").is_err());
    }
}

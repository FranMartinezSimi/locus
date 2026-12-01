mod db;

use std::fs;
use std::sync::Mutex;

use db::{BoardDb, BoardMeta};
use tauri::{Manager, State};

#[tauri::command]
fn save_board_sqlite(
    state: State<'_, Mutex<BoardDb>>,
    id: String,
    title: String,
    document_json: String,
) -> Result<(), String> {
    let db = state
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db.save_board(&id, &title, &document_json)
}

#[tauri::command]
fn load_board_sqlite(
    state: State<'_, Mutex<BoardDb>>,
    id: String,
) -> Result<Option<String>, String> {
    let db = state
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db.load_board(&id)
}

#[tauri::command]
fn list_boards_sqlite(state: State<'_, Mutex<BoardDb>>) -> Result<Vec<BoardMeta>, String> {
    let db = state
        .lock()
        .map_err(|_| "Database lock poisoned".to_string())?;
    db.list_boards()
}

fn build_app() -> tauri::Builder<tauri::Wry> {
    tauri::Builder::default()
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|err| format!("Failed to resolve app data directory: {err}"))?;
            fs::create_dir_all(&app_data_dir)
                .map_err(|err| format!("Failed to create app data directory: {err}"))?;

            let db_path = app_data_dir.join("pizarra.db");
            let board_db = BoardDb::init_at(&db_path)?;
            app.manage(Mutex::new(board_db));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            save_board_sqlite,
            load_board_sqlite,
            list_boards_sqlite,
        ])
}

#[cfg(not(test))]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    build_app()
        .run(tauri::generate_context!())
        .expect("error while running Pizarra Viva");
}

#[cfg(test)]
mod tests {
    use super::build_app;

    #[test]
    fn builds_tauri_app_with_sqlite_commands() {
        let _builder = build_app();
    }
}

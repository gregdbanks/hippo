use crate::util::overrides::{read, set_folder, set_skill, MapOverrides};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|_| "App data folder not found.".to_string())
}

#[tauri::command(async)]
pub fn get_map_overrides(app: AppHandle) -> Result<MapOverrides, String> {
    Ok(read(&data_dir(&app)?))
}

#[tauri::command(async)]
pub fn set_folder_override(app: AppHandle, path: String, icon: Option<String>, label: Option<String>) -> Result<MapOverrides, String> {
    set_folder(&data_dir(&app)?, &path, icon, label)
}

#[tauri::command(async)]
pub fn set_skill_category(app: AppHandle, name: String, category: Option<String>) -> Result<MapOverrides, String> {
    set_skill(&data_dir(&app)?, &name, category)
}

use crate::util::paths::home_dir;
use crate::util::skill_usage::{refresh, UsageEvent};
use tauri::{AppHandle, Manager};

#[tauri::command(async)]
pub fn skill_usage(app: AppHandle) -> Result<Vec<UsageEvent>, String> {
    let dir = app.path().app_data_dir().map_err(|_| "App data folder not found.".to_string())?;
    Ok(refresh(&home_dir(), &dir)?.events)
}

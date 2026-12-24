use crate::util::voice::{is_installed, Voice};
use tauri::{ipc::Response, AppHandle, Manager, State};

fn data_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn voice_installed(app: AppHandle) -> Result<bool, String> {
    Ok(is_installed(&data_dir(&app)?))
}

#[tauri::command(async)]
pub fn speak(app: AppHandle, voice: State<'_, Voice>, text: String) -> Result<Response, String> {
    voice.speak(&data_dir(&app)?, &text).map(Response::new)
}

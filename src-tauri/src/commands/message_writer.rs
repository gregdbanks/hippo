use crate::util::message_writer::{app_path, status, MessageWriterStatus};
use crate::util::paths::home_dir;
use std::process::Command;
use tauri::{AppHandle, Manager};

fn data_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn message_writer_status(app: AppHandle) -> Result<MessageWriterStatus, String> {
    Ok(status(&data_dir(&app)?, &home_dir()))
}

#[tauri::command(async)]
pub fn open_message_writer(app: AppHandle) -> Result<(), String> {
    let path = app_path(&data_dir(&app)?, &home_dir())?;
    Command::new("/usr/bin/open").arg(path).spawn().map(|_| ()).map_err(|e| format!("Couldn't open the rules app: {}", e))
}

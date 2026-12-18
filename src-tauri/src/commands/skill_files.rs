use crate::util::paths::home_dir;
use crate::util::skill_files::list;
use std::path::Path;

#[tauri::command(async)]
pub fn skill_files(skill_path: String) -> Vec<String> {
    list(&home_dir(), Path::new(&skill_path))
}

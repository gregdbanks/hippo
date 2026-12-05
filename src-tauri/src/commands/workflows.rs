use crate::util::paths::projects_dir;
use crate::util::workflow_runs::{get, list, RunDetail, RunSummary};

#[tauri::command(async)]
pub fn list_workflow_runs() -> Result<Vec<RunSummary>, String> {
    Ok(list(&projects_dir()))
}

#[tauri::command(async)]
pub fn get_workflow_run(run_id: String) -> Result<RunDetail, String> {
    get(&projects_dir(), &run_id)
}

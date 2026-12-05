use crate::util::paths::{home_dir, projects_dir};
use crate::util::workflow_launch::{self, LaunchInfo, LaunchStatus, Profile, StartArgs};
use crate::util::workflow_runs::{get, list, session_of, valid_run_id, RunDetail, RunSummary};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|_| "App data folder not found.".to_string())
}

fn launch(data: &Path, prompt: &str, session: Option<&str>, profile: Option<&str>) -> Result<LaunchInfo, String> {
    let env = workflow_launch::profile_env(data, profile)?;
    let claude = workflow_launch::resolve_claude()?;
    workflow_launch::spawn(&claude.path, Some(&claude.shell_path), prompt, session, &env, &home_dir(), &workflow_launch::new_log_path(data))
}

#[tauri::command(async)]
pub fn list_workflow_runs() -> Result<Vec<RunSummary>, String> {
    Ok(list(&projects_dir()))
}

#[tauri::command(async)]
pub fn get_workflow_run(run_id: String) -> Result<RunDetail, String> {
    get(&projects_dir(), &run_id)
}

#[tauri::command(async)]
pub fn get_chain_profiles(app: AppHandle) -> Result<Vec<Profile>, String> {
    Ok(workflow_launch::profiles(&data_dir(&app)?))
}

#[tauri::command(async)]
pub fn start_workflow_run(app: AppHandle, args: StartArgs, profile: Option<String>) -> Result<LaunchInfo, String> {
    let json = workflow_launch::start_args_json(&args, &home_dir())?;
    launch(&data_dir(&app)?, &workflow_launch::start_prompt(&json), None, profile.as_deref())
}

#[tauri::command(async)]
pub fn resume_workflow_run(app: AppHandle, run_id: String, gate: String, answer: String, profile: Option<String>) -> Result<LaunchInfo, String> {
    if !valid_run_id(&run_id) {
        return Err("Unknown run.".to_string());
    }
    let original = get(&projects_dir(), &run_id)?.args;
    let json = workflow_launch::resume_args_json(&original, &gate, &answer)?;
    let session = session_of(&projects_dir(), &run_id).ok_or("Can't find the session that started this run.")?;
    launch(&data_dir(&app)?, &workflow_launch::resume_prompt(&run_id, &json), Some(&session), profile.as_deref())
}

#[tauri::command(async)]
pub fn launch_status(app: AppHandle, pid: u32, log_path: String) -> Result<LaunchStatus, String> {
    let runs = data_dir(&app)?.join("runs");
    let log = PathBuf::from(&log_path);
    if !log.starts_with(&runs) || log.extension().and_then(|e| e.to_str()) != Some("log") {
        return Err("Unknown log file.".to_string());
    }
    Ok(workflow_launch::status(pid, &log))
}

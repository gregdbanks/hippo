use crate::util::workflow_runs::valid_run_id;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub const WORKFLOW: &str = "execute-ticket";
const PROFILES_FILE: &str = "chain-profiles.json";
const DEFAULT_PROFILE: &str = "Default";
const MAX_TICKET_CHARS: usize = 20_000;
const MAX_ANSWER_CHARS: usize = 20_000;
const MAX_FIELD_CHARS: usize = 1_000;
const LOG_TAIL_BYTES: u64 = 4_000;

#[derive(Deserialize, Default, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct StartArgs {
    pub ticket: String,
    pub repo: Option<String>,
    pub dev_url: Option<String>,
    pub dev_command: Option<String>,
    pub no_design: Option<bool>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub name: String,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct ProfilesFile {
    profiles: Vec<Profile>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LaunchInfo {
    pub pid: u32,
    pub log_path: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LaunchStatus {
    pub running: bool,
    pub log_tail: String,
}

pub struct ClaudeBinary {
    pub path: PathBuf,
    pub shell_path: String,
}

pub fn profiles(data_dir: &Path) -> Vec<Profile> {
    let file: ProfilesFile = fs::read_to_string(data_dir.join(PROFILES_FILE)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    let mut out = vec![Profile { name: DEFAULT_PROFILE.to_string(), env: BTreeMap::new() }];
    out.extend(file.profiles.into_iter().filter(|p| !p.name.trim().is_empty() && p.name != DEFAULT_PROFILE));
    out
}

pub fn profile_env(data_dir: &Path, name: Option<&str>) -> Result<BTreeMap<String, String>, String> {
    let wanted = name.filter(|n| !n.trim().is_empty()).unwrap_or(DEFAULT_PROFILE);
    profiles(data_dir).into_iter().find(|p| p.name == wanted).map(|p| p.env).ok_or_else(|| format!("Unknown profile: {wanted}."))
}

fn short(value: &str, what: &str, max: usize) -> Result<String, String> {
    let trimmed = value.trim();
    if trimmed.chars().count() > max {
        return Err(format!("{what} is too long ({max} characters max)."));
    }
    Ok(trimmed.to_string())
}

fn repo_under_home(repo: &str, home: &Path) -> Result<String, String> {
    let repo = short(repo, "Repo path", MAX_FIELD_CHARS)?;
    let path = fs::canonicalize(&repo).map_err(|_| "Repo path must be an existing folder.".to_string())?;
    if !path.is_dir() {
        return Err("Repo path must be an existing folder.".to_string());
    }
    let home = fs::canonicalize(home).unwrap_or_else(|_| home.to_path_buf());
    if !path.starts_with(&home) || path == home {
        return Err("Repo path must be a folder inside your home folder.".to_string());
    }
    Ok(path.to_string_lossy().to_string())
}

pub fn start_args_json(args: &StartArgs, home: &Path) -> Result<Value, String> {
    let ticket = short(&args.ticket, "Ticket", MAX_TICKET_CHARS)?;
    if ticket.is_empty() {
        return Err("Ticket is required.".to_string());
    }
    let mut out = json!({ "ticket": ticket });
    if let Some(repo) = args.repo.as_deref().filter(|r| !r.trim().is_empty()) {
        out["repo"] = Value::String(repo_under_home(repo, home)?);
    }
    if let Some(url) = args.dev_url.as_deref().filter(|u| !u.trim().is_empty()) {
        let url = short(url, "Dev server URL", MAX_FIELD_CHARS)?;
        if !(url.starts_with("http://") || url.starts_with("https://")) {
            return Err("Dev server URL must start with http:// or https://.".to_string());
        }
        out["devUrl"] = Value::String(url);
    }
    if let Some(cmd) = args.dev_command.as_deref().filter(|c| !c.trim().is_empty()) {
        out["devCommand"] = Value::String(short(cmd, "Dev command", MAX_FIELD_CHARS)?);
    }
    if args.no_design == Some(true) {
        out["noDesign"] = Value::Bool(true);
    }
    Ok(out)
}

pub fn start_prompt(args_json: &Value) -> String {
    format!("Run the saved workflow {WORKFLOW} with the Workflow tool, name '{WORKFLOW}', args {args_json}. Wait for it to finish. Do nothing else.")
}

pub fn resume_args_json(original: &Value, gate: &str, answer: &str) -> Result<Value, String> {
    if !valid_run_id(gate) {
        return Err("Gate name is not valid.".to_string());
    }
    let answer = short(answer, "Answer", MAX_ANSWER_CHARS)?;
    if answer.is_empty() {
        return Err("Answer is required.".to_string());
    }
    let mut args = match original {
        Value::Object(_) => original.clone(),
        _ => return Err("That run has no saved args to resume with.".to_string()),
    };
    let mut answers: Vec<Value> = match args.get("resume") {
        Some(Value::Array(list)) => list.clone(),
        Some(Value::Object(_)) => vec![args["resume"].clone()],
        _ => Vec::new(),
    };
    answers.push(json!({ "gate": gate, "answer": answer }));
    args["resume"] = Value::Array(answers);
    Ok(args)
}

pub fn resume_prompt(run_id: &str, args_json: &Value) -> String {
    format!("Resume the saved workflow {WORKFLOW} with the Workflow tool: resumeFromRunId '{run_id}', name '{WORKFLOW}', args {args_json} (the run's original args plus the resume list). Wait for it to finish. Do nothing else.")
}

pub fn claude_args(prompt: &str, session: Option<&str>) -> Vec<String> {
    let mut args: Vec<String> = vec!["-p".into()];
    if let Some(id) = session {
        args.push("--resume".into());
        args.push(id.into());
    }
    args.extend(["--chrome".into(), "--permission-mode".into(), "auto".into(), prompt.to_string()]);
    args
}

pub fn resolve_claude() -> Result<ClaudeBinary, String> {
    let out = Command::new("/bin/zsh")
        .args(["-lc", "print -r -- \"$(command -v claude)\"; print -r -- \"$PATH\""])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("Could not run the login shell: {e}"))?;
    let text = String::from_utf8_lossy(&out.stdout);
    let mut lines = text.lines().rev().filter(|l| !l.trim().is_empty());
    let shell_path = lines.next().unwrap_or("").trim().to_string();
    let path = lines.next().unwrap_or("").trim().to_string();
    if path.is_empty() || !Path::new(&path).is_file() {
        return Err("The claude command was not found on your shell PATH.".to_string());
    }
    Ok(ClaudeBinary { path: PathBuf::from(path), shell_path })
}

pub fn new_log_path(data_dir: &Path) -> PathBuf {
    data_dir.join("runs").join(format!("{}.log", chrono::Local::now().format("%Y%m%d-%H%M%S-%3f")))
}

pub fn spawn(binary: &Path, shell_path: Option<&str>, prompt: &str, session: Option<&str>, env: &BTreeMap<String, String>, cwd: &Path, log_path: &Path) -> Result<LaunchInfo, String> {
    if let Some(dir) = log_path.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("Could not create the log folder: {e}"))?;
    }
    let mut log = fs::File::create(log_path).map_err(|e| format!("Could not create the log file: {e}"))?;
    let args = claude_args(prompt, session);
    let _ = writeln!(log, "{} {}", binary.display(), args.iter().map(|a| format!("{a:?}")).collect::<Vec<_>>().join(" "));
    let err_log = log.try_clone().map_err(|e| e.to_string())?;
    let mut cmd = Command::new(binary);
    cmd.args(&args).current_dir(cwd).stdin(Stdio::null()).stdout(Stdio::from(log)).stderr(Stdio::from(err_log));
    if let Some(p) = shell_path.filter(|p| !p.is_empty()) {
        cmd.env("PATH", p);
    }
    for (k, v) in env {
        cmd.env(k, v);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    let mut child = cmd.spawn().map_err(|e| format!("Could not start claude: {e}"))?;
    let pid = child.id();
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(LaunchInfo { pid, log_path: log_path.to_string_lossy().to_string() })
}

pub fn log_tail(log_path: &Path) -> String {
    let Ok(mut file) = fs::File::open(log_path) else { return String::new() };
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let start = len.saturating_sub(LOG_TAIL_BYTES);
    if file.seek(SeekFrom::Start(start)).is_err() {
        return String::new();
    }
    let mut bytes = Vec::new();
    let _ = file.read_to_end(&mut bytes);
    String::from_utf8_lossy(&bytes).to_string()
}

pub fn status(pid: u32, log_path: &Path) -> LaunchStatus {
    let running = pid > 0
        && Command::new("/bin/kill")
            .args(["-0", &pid.to_string()])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
    LaunchStatus { running, log_tail: log_tail(log_path) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_profile_comes_first_and_the_file_adds_the_rest() {
        let tmp = tempfile::tempdir().unwrap();
        assert_eq!(profiles(tmp.path()), vec![Profile { name: "Default".into(), env: BTreeMap::new() }]);
        fs::write(
            tmp.path().join(PROFILES_FILE),
            r#"{"profiles":[{"name":"Work","env":{"TOOL_CONFIG_DIR":"/home/me/.tool-work","TOOL_REGION":"eu-west-1"}},{"name":"","env":{}},{"name":"Default","env":{"X":"1"}}]}"#,
        )
        .unwrap();
        let got = profiles(tmp.path());
        assert_eq!(got.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), vec!["Default", "Work"]);
        assert!(got[0].env.is_empty());
        assert_eq!(profile_env(tmp.path(), Some("Work")).unwrap()["TOOL_REGION"], "eu-west-1");
        assert!(profile_env(tmp.path(), None).unwrap().is_empty());
        assert!(profile_env(tmp.path(), Some("")).unwrap().is_empty());
        assert!(profile_env(tmp.path(), Some("Nope")).is_err());
        fs::write(tmp.path().join(PROFILES_FILE), "not json").unwrap();
        assert_eq!(profiles(tmp.path()).len(), 1);
    }

    #[test]
    fn start_args_are_validated_and_only_filled_fields_are_sent() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path().join("home");
        fs::create_dir_all(home.join("code/storefront")).unwrap();
        fs::create_dir_all(tmp.path().join("elsewhere")).unwrap();
        let ok = start_args_json(&StartArgs { ticket: " my in-progress ".into(), ..Default::default() }, &home).unwrap();
        assert_eq!(ok, json!({ "ticket": "my in-progress" }));
        let full = StartArgs {
            ticket: "https://tracker.example.net/browse/NW-42".into(),
            repo: Some(home.join("code/storefront").to_string_lossy().to_string()),
            dev_url: Some("http://localhost:3000".into()),
            dev_command: Some(" npm run dev ".into()),
            no_design: Some(true),
        };
        let got = start_args_json(&full, &home).unwrap();
        assert_eq!(got["devUrl"], "http://localhost:3000");
        assert_eq!(got["devCommand"], "npm run dev");
        assert_eq!(got["noDesign"], true);
        assert!(got["repo"].as_str().unwrap().ends_with("code/storefront"));
        assert!(start_args_json(&StartArgs { ticket: "  ".into(), ..Default::default() }, &home).is_err());
        assert!(start_args_json(&StartArgs { ticket: "x".repeat(MAX_TICKET_CHARS + 1), ..Default::default() }, &home).is_err());
        assert!(start_args_json(&StartArgs { ticket: "t".into(), repo: Some(home.join("missing").to_string_lossy().to_string()), ..Default::default() }, &home).is_err());
        assert!(start_args_json(&StartArgs { ticket: "t".into(), repo: Some(tmp.path().join("elsewhere").to_string_lossy().to_string()), ..Default::default() }, &home).is_err());
        assert!(start_args_json(&StartArgs { ticket: "t".into(), repo: Some(home.to_string_lossy().to_string()), ..Default::default() }, &home).is_err());
        assert!(start_args_json(&StartArgs { ticket: "t".into(), dev_url: Some("localhost:3000".into()), ..Default::default() }, &home).is_err());
        assert!(start_args_json(&StartArgs { ticket: "t".into(), no_design: Some(false), ..Default::default() }, &home).unwrap().get("noDesign").is_none());
    }

    #[test]
    fn prompts_are_fixed_text_around_the_json_args() {
        let args = json!({ "ticket": "my in-progress", "repo": "/home/me/code/storefront" });
        assert_eq!(
            start_prompt(&args),
            r#"Run the saved workflow execute-ticket with the Workflow tool, name 'execute-ticket', args {"repo":"/home/me/code/storefront","ticket":"my in-progress"}. Wait for it to finish. Do nothing else."#
        );
        let resumed = resume_args_json(&args, "ticket-questions", "Group by day").unwrap();
        assert_eq!(
            resume_prompt("wf_abc123", &resumed),
            r#"Resume the saved workflow execute-ticket with the Workflow tool: resumeFromRunId 'wf_abc123', name 'execute-ticket', args {"repo":"/home/me/code/storefront","resume":[{"answer":"Group by day","gate":"ticket-questions"}],"ticket":"my in-progress"} (the run's original args plus the resume list). Wait for it to finish. Do nothing else."#
        );
        let prompt = start_prompt(&json!({ "ticket": "\"; rm -rf ~; echo \"" }));
        assert_eq!(claude_args(&prompt, None), vec!["-p", "--chrome", "--permission-mode", "auto", prompt.as_str()]);
        assert_eq!(claude_args(&prompt, Some("aaaa-1111")), vec!["-p", "--resume", "aaaa-1111", "--chrome", "--permission-mode", "auto", prompt.as_str()]);
    }

    #[test]
    fn resume_keeps_earlier_answers_and_validates_the_new_one() {
        let one = json!({ "ticket": "t", "resume": { "gate": "pick-repo", "answer": "/home/me/code/storefront" } });
        let got = resume_args_json(&one, "ticket-questions", "Group by day").unwrap();
        assert_eq!(got["resume"], json!([{ "gate": "pick-repo", "answer": "/home/me/code/storefront" }, { "answer": "Group by day", "gate": "ticket-questions" }]));
        let list = json!({ "ticket": "t", "resume": [{ "gate": "a", "answer": "1" }] });
        assert_eq!(resume_args_json(&list, "b", "2").unwrap()["resume"].as_array().unwrap().len(), 2);
        assert!(resume_args_json(&list, "bad gate!", "2").is_err());
        assert!(resume_args_json(&list, "b", "   ").is_err());
        assert!(resume_args_json(&list, "b", &"x".repeat(MAX_ANSWER_CHARS + 1)).is_err());
        assert!(resume_args_json(&Value::Null, "b", "2").is_err());
    }

    #[test]
    fn spawn_logs_the_command_and_output_and_status_sees_it_finish() {
        let tmp = tempfile::tempdir().unwrap();
        let log = tmp.path().join("data/runs/test.log");
        let mut env = BTreeMap::new();
        env.insert("HIPPO_TEST_VAR".to_string(), "set".to_string());
        let info = spawn(Path::new("/bin/echo"), Some("/usr/bin:/bin"), "hello 'quoted' prompt", None, &env, tmp.path(), &log).unwrap();
        assert!(info.pid > 0);
        assert_eq!(info.log_path, log.to_string_lossy());
        let mut tries = 0;
        while status(info.pid, &log).running && tries < 50 {
            std::thread::sleep(std::time::Duration::from_millis(40));
            tries += 1;
        }
        let st = status(info.pid, &log);
        assert!(!st.running);
        assert!(st.log_tail.starts_with("/bin/echo \"-p\" \"--chrome\" \"--permission-mode\" \"auto\" \"hello 'quoted' prompt\"\n"));
        assert!(st.log_tail.contains("-p --chrome --permission-mode auto hello 'quoted' prompt"));
        assert_eq!(status(0, &tmp.path().join("missing.log")), LaunchStatus { running: false, log_tail: String::new() });
        assert!(spawn(Path::new("/nonexistent/claude"), None, "x", None, &env, tmp.path(), &log).is_err());
    }

    #[test]
    fn log_tail_keeps_only_the_end_of_a_long_log() {
        let tmp = tempfile::tempdir().unwrap();
        let log = tmp.path().join("big.log");
        fs::write(&log, format!("{}END", "a".repeat(10_000))).unwrap();
        let tail = log_tail(&log);
        assert_eq!(tail.len() as u64, LOG_TAIL_BYTES);
        assert!(tail.ends_with("END"));
        assert!(new_log_path(tmp.path()).to_string_lossy().contains("/runs/"));
    }
}

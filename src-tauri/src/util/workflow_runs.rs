use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

const MAX_SUMMARY_BYTES: u64 = 8 * 1024 * 1024;
const MAX_JOURNAL_BYTES: u64 = 4 * 1024 * 1024;
const MAX_META_BYTES: u64 = 64 * 1024;
const ORPHAN_JOURNAL_SECS: i64 = 6 * 3600;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RunSummary {
    pub run_id: String,
    pub project: String,
    pub workflow_name: String,
    pub status: String,
    pub start_time: i64,
    pub duration_ms: Option<u64>,
    pub ticket: Option<String>,
    pub result_status: Option<String>,
    pub gate: Option<String>,
    pub total_tokens: Option<u64>,
    pub live: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AgentMeta {
    pub agent_id: String,
    pub description: String,
    pub phase: String,
    pub started_at: i64,
    pub updated_at: i64,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RunDetail {
    pub summary: RunSummary,
    pub args: Value,
    pub result: Value,
    pub phases: Vec<String>,
    pub graph_events: Vec<Value>,
    pub logs: Vec<String>,
    pub journal: Vec<Value>,
    pub agents: Vec<AgentMeta>,
}

pub fn valid_run_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 80 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

struct RunFiles {
    run_id: String,
    project: String,
    summary: Option<PathBuf>,
    journal_dir: Option<PathBuf>,
}

fn read_capped(path: &Path, max: u64) -> Option<String> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > max {
        return None;
    }
    fs::read_to_string(path).ok()
}

fn mtime_ms(path: &Path) -> i64 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn created_ms(path: &Path) -> i64 {
    fs::metadata(path)
        .and_then(|m| m.created())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or_else(|| mtime_ms(path))
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn subdirs(dir: &Path) -> Vec<PathBuf> {
    fs::read_dir(dir)
        .map(|rd| rd.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect())
        .unwrap_or_default()
}

fn scan(projects: &Path) -> Vec<RunFiles> {
    let mut runs: Vec<RunFiles> = Vec::new();
    let mut upsert = |run_id: String, project: String, summary: Option<PathBuf>, journal_dir: Option<PathBuf>| {
        if let Some(existing) = runs.iter_mut().find(|r| r.run_id == run_id) {
            if summary.is_some() {
                existing.summary = summary;
            }
            if journal_dir.is_some() {
                existing.journal_dir = journal_dir;
            }
        } else {
            runs.push(RunFiles { run_id, project, summary, journal_dir });
        }
    };
    for project in subdirs(projects) {
        let slug = project.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
        for session in subdirs(&project) {
            let entries = fs::read_dir(session.join("workflows")).map(|rd| rd.flatten().map(|e| e.path()).collect::<Vec<_>>()).unwrap_or_default();
            for file in entries {
                if file.extension().and_then(|e| e.to_str()) != Some("json") || !file.is_file() {
                    continue;
                }
                let Some(stem) = file.file_stem().and_then(|s| s.to_str()) else { continue };
                if valid_run_id(stem) {
                    upsert(stem.to_string(), slug.clone(), Some(file.clone()), None);
                }
            }
            for dir in subdirs(&session.join("subagents/workflows")) {
                let Some(name) = dir.file_name().and_then(|n| n.to_str()) else { continue };
                if valid_run_id(name) && dir.join("journal.jsonl").is_file() {
                    upsert(name.to_string(), slug.clone(), None, Some(dir.clone()));
                }
            }
        }
    }
    runs
}

pub fn session_of(projects: &Path, run_id: &str) -> Option<String> {
    let files = scan(projects).into_iter().find(|r| r.run_id == run_id)?;
    let session = match (&files.summary, &files.journal_dir) {
        (Some(summary), _) => summary.parent()?.parent()?,
        (None, Some(dir)) => dir.parent()?.parent()?.parent()?,
        _ => return None,
    };
    let name = session.file_name()?.to_str()?;
    name.chars().all(|c| c.is_ascii_hexdigit() || c == '-').then(|| name.to_string())
}

fn status_from_result(summary: &Value) -> String {
    if summary["status"].as_str() == Some("running") {
        return "running".to_string();
    }
    match summary["result"]["status"].as_str() {
        Some("waiting") => "waiting",
        Some("done") => "done",
        Some("error") | Some("step-limit") => "error",
        _ => match summary["status"].as_str() {
            Some("completed") => "done",
            _ => "error",
        },
    }
    .to_string()
}

fn journal_lines(dir: &Path) -> Vec<Value> {
    read_capped(&dir.join("journal.jsonl"), MAX_JOURNAL_BYTES)
        .unwrap_or_default()
        .lines()
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .collect()
}

fn summarize(files: &RunFiles) -> Option<(RunSummary, Option<Value>)> {
    let summary = files.summary.as_ref().and_then(|p| read_capped(p, MAX_SUMMARY_BYTES)).and_then(|t| serde_json::from_str::<Value>(&t).ok());
    match (&summary, &files.journal_dir) {
        (Some(s), _) => {
            let status = status_from_result(s);
            let live = status == "running";
            Some((
                RunSummary {
                    run_id: files.run_id.clone(),
                    project: files.project.clone(),
                    workflow_name: s["workflowName"].as_str().unwrap_or("workflow").to_string(),
                    status,
                    start_time: s["startTime"].as_i64().unwrap_or(0),
                    duration_ms: s["durationMs"].as_u64(),
                    ticket: s["args"]["ticket"].as_str().map(|t| t.to_string()),
                    result_status: s["result"]["status"].as_str().map(|t| t.to_string()),
                    gate: s["result"]["gate"].as_str().map(|t| t.to_string()),
                    total_tokens: s["totalTokens"].as_u64(),
                    live,
                },
                summary,
            ))
        }
        (None, Some(dir)) => {
            let journal = dir.join("journal.jsonl");
            let updated = mtime_ms(&journal);
            let orphan = now_ms() - updated > ORPHAN_JOURNAL_SECS * 1000;
            Some((
                RunSummary {
                    run_id: files.run_id.clone(),
                    project: files.project.clone(),
                    workflow_name: "workflow".to_string(),
                    status: if orphan { "error" } else { "running" }.to_string(),
                    start_time: created_ms(dir),
                    duration_ms: None,
                    ticket: None,
                    result_status: if orphan { Some("no summary written".to_string()) } else { None },
                    gate: None,
                    total_tokens: None,
                    live: !orphan,
                },
                None,
            ))
        }
        (None, None) => None,
    }
}

pub fn list(projects: &Path) -> Vec<RunSummary> {
    let mut out: Vec<RunSummary> = scan(projects).iter().filter_map(|f| summarize(f).map(|(s, _)| s)).collect();
    out.sort_by(|a, b| b.start_time.cmp(&a.start_time).then_with(|| a.run_id.cmp(&b.run_id)));
    out
}

fn agents_in(dir: &Path) -> Vec<AgentMeta> {
    let mut out: Vec<AgentMeta> = fs::read_dir(dir)
        .map(|rd| rd.flatten().map(|e| e.path()).collect::<Vec<_>>())
        .unwrap_or_default()
        .into_iter()
        .filter_map(|file| {
            let name = file.file_name()?.to_str()?.to_string();
            let agent_id = name.strip_prefix("agent-")?.strip_suffix(".meta.json")?.to_string();
            let meta: Value = serde_json::from_str(&read_capped(&file, MAX_META_BYTES)?).ok()?;
            let transcript = dir.join(format!("agent-{agent_id}.jsonl"));
            let started_at = mtime_ms(&file);
            Some(AgentMeta {
                agent_id,
                description: meta["description"].as_str().unwrap_or("").to_string(),
                phase: meta["workflowPhase"].as_str().unwrap_or("").to_string(),
                started_at,
                updated_at: if transcript.is_file() { mtime_ms(&transcript).max(started_at) } else { started_at },
            })
        })
        .collect();
    out.sort_by_key(|a| a.started_at);
    out
}

pub fn get(projects: &Path, run_id: &str) -> Result<RunDetail, String> {
    if !valid_run_id(run_id) {
        return Err("Unknown run.".to_string());
    }
    let files = scan(projects).into_iter().find(|r| r.run_id == run_id).ok_or("That run doesn't exist.")?;
    let (summary, json) = summarize(&files).ok_or("That run can't be read.")?;
    let logs_raw: Vec<String> = json
        .as_ref()
        .and_then(|j| j["logs"].as_array())
        .map(|a| a.iter().filter_map(|l| l.as_str().map(|s| s.to_string())).collect())
        .unwrap_or_default();
    let graph_events: Vec<Value> = logs_raw.iter().filter_map(|l| l.strip_prefix("GRAPH ")).filter_map(|j| serde_json::from_str(j).ok()).collect();
    let logs: Vec<String> = logs_raw.iter().filter(|l| !l.starts_with("GRAPH ")).cloned().collect();
    let journal = files.journal_dir.as_ref().map(|d| journal_lines(d)).unwrap_or_default();
    let agents = files.journal_dir.as_ref().map(|d| agents_in(d)).unwrap_or_default();
    let mut phases: Vec<String> = json
        .as_ref()
        .and_then(|j| j["phases"].as_array())
        .map(|a| a.iter().filter_map(|p| p["title"].as_str().map(|s| s.to_string())).collect())
        .unwrap_or_default();
    if phases.is_empty() {
        for entry in &journal {
            if let Some(p) = entry["phase"].as_str() {
                if !phases.iter().any(|x| x == p) {
                    phases.push(p.to_string());
                }
            }
        }
    }
    Ok(RunDetail {
        summary,
        args: json.as_ref().map(|j| j["args"].clone()).unwrap_or(Value::Null),
        result: json.as_ref().map(|j| j["result"].clone()).unwrap_or(Value::Null),
        phases,
        graph_events,
        logs,
        journal,
        agents,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn summary_json(run_id: &str, result: &str, status: &str, start_time: u64) -> String {
        format!(
            r#"{{"runId":"{run_id}","timestamp":"2026-11-02T10:00:00.000Z","taskId":"t1","script":"// script","scriptPath":"/home/me/.claude/workflows/ship-order.js","args":{{"ticket":"https://issues.example/NW-42","repo":"/home/me/code/storefront"}},"result":{result},"agentCount":2,"logs":["GRAPH {{\"kind\":\"graph\",\"langgraph\":\"compiled StateGraph\",\"steps\":[\"fetch\",\"review\"],\"connections\":[[\"__start__\",\"fetch\"],[\"fetch\",\"review\"],[\"review\",\"__end__\"]],\"routes\":[],\"gates\":[],\"stepLimit\":30}}","plain log line","GRAPH {{\"kind\":\"step-start\",\"langgraph\":\"node start\",\"step\":\"fetch\",\"count\":1}}"],"durationMs":29874,"summary":"Ship an order","workflowName":"ship-order","status":"{status}","startTime":{start_time},"phases":[{{"title":"Fetch","detail":"read"}},{{"title":"Review","detail":"check"}}],"defaultModel":"m","workflowProgress":[],"totalTokens":81250,"totalToolCalls":4}}"#
        )
    }

    fn home() -> (tempfile::TempDir, PathBuf) {
        let tmp = tempfile::tempdir().unwrap();
        let projects = tmp.path().join(".claude/projects");
        let session = projects.join("-home-me-code/aaaa-1111");
        fs::create_dir_all(session.join("workflows")).unwrap();
        fs::write(
            session.join("workflows/wf_done1.json"),
            summary_json("wf_done1", r#"{"status":"done","key":"NW-42"}"#, "completed", 1793664000000),
        )
        .unwrap();
        fs::write(
            session.join("workflows/wf_wait2.json"),
            summary_json("wf_wait2", r#"{"status":"waiting","gate":"ticket-questions","question":"Which grouping?"}"#, "completed", 1793660000000),
        )
        .unwrap();
        fs::write(session.join("workflows/notes.txt"), "ignored").unwrap();
        fs::write(session.join("workflows/wf_broken.json"), "{not json").unwrap();
        let run_dir = session.join("subagents/workflows/wf_wait2");
        fs::create_dir_all(&run_dir).unwrap();
        fs::write(
            run_dir.join("journal.jsonl"),
            "{\"type\":\"launched\"}\n{\"type\":\"started\",\"key\":\"k1\",\"agentId\":\"a1\",\"label\":\"fetch (github)\",\"phase\":\"Fetch\"}\n{\"type\":\"result\",\"key\":\"k1\",\"agentId\":\"a1\",\"result\":{\"key\":\"NW-42\"}}\nnot json\n",
        )
        .unwrap();
        fs::write(run_dir.join("agent-a1.meta.json"), r#"{"agentType":"workflow-subagent","description":"fetch (github)","workflowPhase":"Fetch"}"#).unwrap();
        fs::write(run_dir.join("agent-a1.jsonl"), "{\"type\":\"user\"}\n").unwrap();
        let live_dir = session.join("subagents/workflows/wf_live3");
        fs::create_dir_all(&live_dir).unwrap();
        fs::write(live_dir.join("journal.jsonl"), "{\"type\":\"launched\"}\n{\"type\":\"started\",\"key\":\"k2\",\"agentId\":\"a2\",\"label\":\"kickoff\",\"phase\":\"Kickoff\"}\n").unwrap();
        fs::write(live_dir.join("agent-a2.meta.json"), r#"{"agentType":"workflow-subagent","description":"kickoff","workflowPhase":"Kickoff"}"#).unwrap();
        (tmp, projects)
    }

    #[test]
    fn lists_runs_newest_first_with_status_from_result() {
        let (_tmp, projects) = home();
        let runs = list(&projects);
        let ids: Vec<&str> = runs.iter().map(|r| r.run_id.as_str()).collect();
        assert_eq!(ids, vec!["wf_live3", "wf_done1", "wf_wait2"]);
        let done = runs.iter().find(|r| r.run_id == "wf_done1").unwrap();
        assert_eq!(done.status, "done");
        assert_eq!(done.workflow_name, "ship-order");
        assert_eq!(done.ticket.as_deref(), Some("https://issues.example/NW-42"));
        assert_eq!(done.duration_ms, Some(29874));
        assert_eq!(done.total_tokens, Some(81250));
        assert_eq!(done.start_time, 1793664000000);
        assert!(!done.live);
        let waiting = runs.iter().find(|r| r.run_id == "wf_wait2").unwrap();
        assert_eq!(waiting.status, "waiting");
        assert_eq!(waiting.gate.as_deref(), Some("ticket-questions"));
        assert!(!waiting.live);
    }

    #[test]
    fn a_journal_without_a_summary_is_a_running_run() {
        let (_tmp, projects) = home();
        let runs = list(&projects);
        let live = runs.iter().find(|r| r.run_id == "wf_live3").unwrap();
        assert_eq!(live.status, "running");
        assert!(live.live);
        assert_eq!(live.ticket, None);
        assert!(live.start_time > 0);
    }

    #[test]
    fn get_returns_graph_events_journal_and_agents() {
        let (_tmp, projects) = home();
        let run = get(&projects, "wf_wait2").unwrap();
        assert_eq!(run.summary.status, "waiting");
        assert_eq!(run.graph_events.len(), 2);
        assert_eq!(run.graph_events[0]["kind"], "graph");
        assert_eq!(run.graph_events[1]["step"], "fetch");
        assert_eq!(run.logs, vec!["plain log line"]);
        assert_eq!(run.journal.len(), 3);
        assert_eq!(run.journal[1]["label"], "fetch (github)");
        assert_eq!(run.agents.len(), 1);
        assert_eq!(run.agents[0].agent_id, "a1");
        assert_eq!(run.agents[0].phase, "Fetch");
        assert!(run.agents[0].started_at > 0 && run.agents[0].updated_at >= run.agents[0].started_at);
        assert_eq!(run.phases, vec!["Fetch", "Review"]);
        assert_eq!(run.args["ticket"], "https://issues.example/NW-42");
        assert_eq!(run.result["gate"], "ticket-questions");
    }

    #[test]
    fn get_works_for_a_live_run_without_a_summary() {
        let (_tmp, projects) = home();
        let run = get(&projects, "wf_live3").unwrap();
        assert_eq!(run.summary.status, "running");
        assert!(run.graph_events.is_empty());
        assert_eq!(run.journal.len(), 2);
        assert_eq!(run.agents[0].description, "kickoff");
        assert_eq!(run.phases, vec!["Kickoff"]);
    }

    #[test]
    fn refuses_run_ids_that_are_not_plain_names() {
        let (_tmp, projects) = home();
        assert!(get(&projects, "../../etc/passwd").is_err());
        assert!(get(&projects, "wf_wait2/../wf_done1").is_err());
        assert!(get(&projects, "").is_err());
        assert!(get(&projects, "wf_missing").is_err());
    }

    #[test]
    fn skips_files_over_the_size_cap() {
        let (_tmp, projects) = home();
        let session = projects.join("-home-me-code/aaaa-1111");
        let big = fs::File::create(session.join("workflows/wf_big9.json")).unwrap();
        big.set_len(MAX_SUMMARY_BYTES + 1).unwrap();
        assert!(list(&projects).iter().all(|r| r.run_id != "wf_big9"));
        assert!(get(&projects, "wf_big9").is_err());
    }

    #[test]
    fn a_run_knows_the_session_that_started_it() {
        let (_tmp, projects) = home();
        assert_eq!(session_of(&projects, "wf_done1").as_deref(), Some("aaaa-1111"));
        assert_eq!(session_of(&projects, "wf_wait2").as_deref(), Some("aaaa-1111"));
        assert_eq!(session_of(&projects, "wf_nope9"), None);
    }

}

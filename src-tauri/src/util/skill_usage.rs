use crate::util::config_paths::is_profile_dir;
use crate::util::safe_write::atomic_write;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::io::BufRead;
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "camelCase")]
pub enum UsageKind {
    Loaded,
    Typed,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UsageEvent {
    pub id: String,
    pub skill: String,
    pub kind: UsageKind,
    pub at: String,
    pub session: String,
    pub project: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct FileRecord {
    pub size: u64,
    pub mtime: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct UsageStore {
    pub files: BTreeMap<String, FileRecord>,
    pub events: Vec<UsageEvent>,
}

const FILE: &str = "skill-usage.json";
const LOADED_MARK: &str = "\"name\":\"Skill\"";
const TYPED_MARK: &str = "<command-name>";
const ASSISTANT_MARK: &str = "\"type\":\"assistant\"";
const USER_MARK: &str = "\"type\":\"user\"";

pub struct Transcript {
    pub path: PathBuf,
    pub project: String,
    pub session: String,
}

pub fn transcript_roots(home: &Path) -> Vec<PathBuf> {
    let mut roots = vec![home.join(".claude/projects")];
    let extra = fs::read_dir(home)
        .map(|rd| rd.flatten().map(|e| e.path()).collect::<Vec<_>>())
        .unwrap_or_default()
        .into_iter()
        .filter(|p| p.file_name().and_then(|n| n.to_str()).map(is_profile_dir).unwrap_or(false))
        .map(|p| p.join("projects"));
    roots.extend(extra);
    roots.into_iter().filter(|p| p.is_dir()).collect()
}

fn jsonl_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let entries = fs::read_dir(dir).map(|rd| rd.flatten().map(|e| e.path()).collect::<Vec<_>>()).unwrap_or_default();
    for path in entries {
        if path.is_dir() {
            jsonl_files(&path, out);
        } else if path.extension().and_then(|e| e.to_str()) == Some("jsonl") {
            out.push(path);
        }
    }
}

pub fn transcripts(roots: &[PathBuf]) -> Vec<Transcript> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for root in roots {
        let projects = fs::read_dir(root).map(|rd| rd.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect::<Vec<_>>()).unwrap_or_default();
        for project_dir in projects {
            let project = project_dir.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
            let mut files = Vec::new();
            jsonl_files(&project_dir, &mut files);
            for path in files {
                let canonical = fs::canonicalize(&path).unwrap_or_else(|_| path.clone());
                if !seen.insert(canonical) {
                    continue;
                }
                let session = path
                    .strip_prefix(&project_dir)
                    .ok()
                    .and_then(|rel| rel.components().next())
                    .and_then(|c| c.as_os_str().to_str())
                    .map(|s| s.trim_end_matches(".jsonl").to_string())
                    .unwrap_or_default();
                out.push(Transcript { path, project: project.clone(), session });
            }
        }
    }
    out
}

fn text_of(content: &Value) -> Vec<&str> {
    match content {
        Value::String(s) => vec![s.as_str()],
        Value::Array(items) => items.iter().filter(|i| i.get("type").and_then(Value::as_str) == Some("text")).filter_map(|i| i.get("text").and_then(Value::as_str)).collect(),
        _ => Vec::new(),
    }
}

fn typed_name(text: &str) -> Option<String> {
    let start = text.find("<command-name>")? + "<command-name>".len();
    let end = text[start..].find("</command-name>")? + start;
    let name = text[start..end].trim().trim_start_matches('/').trim();
    if name.is_empty() || name.contains(['<', '"', '\n']) {
        return None;
    }
    Some(name.to_string())
}

fn events_in_line(line: &[u8], t: &Transcript, offset: u64, out: &mut Vec<UsageEvent>) {
    let Ok(text) = std::str::from_utf8(line) else { return };
    let loaded = text.contains(LOADED_MARK) && text.contains(ASSISTANT_MARK);
    let typed = text.contains(TYPED_MARK) && text.contains(USER_MARK);
    if !loaded && !typed {
        return;
    }
    let Ok(v) = serde_json::from_str::<Value>(text) else { return };
    let Some(at) = v.get("timestamp").and_then(Value::as_str) else { return };
    let kind = v.get("type").and_then(Value::as_str);
    let Some(content) = v.get("message").and_then(|m| m.get("content")) else { return };
    let make = |id: String, skill: String, kind: UsageKind| UsageEvent { id, skill, kind, at: at.to_string(), session: t.session.clone(), project: t.project.clone() };
    if loaded && kind == Some("assistant") {
        for item in content.as_array().into_iter().flatten() {
            if item.get("type").and_then(Value::as_str) != Some("tool_use") || item.get("name").and_then(Value::as_str) != Some("Skill") {
                continue;
            }
            let Some(skill) = item.get("input").and_then(|i| i.get("skill")).and_then(Value::as_str) else { continue };
            let id = item.get("id").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| format!("@{}", offset));
            out.push(make(id, skill.to_string(), UsageKind::Loaded));
        }
    }
    if typed && kind == Some("user") {
        if let Some(name) = text_of(content).into_iter().find_map(typed_name) {
            let id = v.get("uuid").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| format!("@{}", offset));
            out.push(make(id, name, UsageKind::Typed));
        }
    }
}

pub fn scan_file(t: &Transcript, out: &mut Vec<UsageEvent>) {
    let Ok(file) = fs::File::open(&t.path) else { return };
    let mut reader = std::io::BufReader::new(file);
    let mut line = Vec::new();
    let mut offset: u64 = 0;
    loop {
        line.clear();
        let Ok(n) = reader.read_until(b'\n', &mut line) else { return };
        if n == 0 {
            return;
        }
        events_in_line(&line, t, offset, out);
        offset += n as u64;
    }
}

fn record_of(path: &Path) -> Option<FileRecord> {
    let meta = fs::metadata(path).ok()?;
    let mtime = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as i64;
    Some(FileRecord { size: meta.len(), mtime })
}

fn run_key(e: &UsageEvent) -> (String, String) {
    let session = if e.id.starts_with('@') { e.session.clone() } else { String::new() };
    (session, e.id.clone())
}

pub fn update(store: &mut UsageStore, roots: &[PathBuf]) -> bool {
    let mut known: HashSet<(String, String)> = HashSet::new();
    let before = store.events.len();
    store.events.retain(|e| known.insert(run_key(e)));
    let mut changed = store.events.len() != before;
    for t in transcripts(roots) {
        let key = t.path.to_string_lossy().to_string();
        let Some(record) = record_of(&t.path) else { continue };
        if store.files.get(&key) == Some(&record) {
            continue;
        }
        let mut found = Vec::new();
        scan_file(&t, &mut found);
        for e in found {
            if known.insert(run_key(&e)) {
                store.events.push(e);
            }
        }
        store.files.insert(key, record);
        changed = true;
    }
    changed
}

pub fn scan_all(home: &Path) -> Vec<UsageEvent> {
    let mut store = UsageStore::default();
    update(&mut store, &transcript_roots(home));
    store.events
}

pub fn read(dir: &Path) -> UsageStore {
    fs::read_to_string(dir.join(FILE)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

pub fn write(dir: &Path, store: &UsageStore) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| format!("Failed to create folder: {}", e))?;
    let text = serde_json::to_string(store).map_err(|e| e.to_string())?;
    atomic_write(&dir.join(FILE), &format!("{}\n", text))
}

pub fn refresh(home: &Path, dir: &Path) -> Result<UsageStore, String> {
    let mut store = read(dir);
    if update(&mut store, &transcript_roots(home)) {
        write(dir, &store)?;
    }
    Ok(store)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write_file(path: &Path, text: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    fn loaded_line(id: &str, skill: &str, at: &str) -> String {
        format!(
            r#"{{"type":"assistant","timestamp":"{at}","sessionId":"s1","message":{{"role":"assistant","content":[{{"type":"text","text":"ok"}},{{"type":"tool_use","id":"{id}","name":"Skill","input":{{"skill":"{skill}","args":""}}}}]}}}}"#
        )
    }

    fn typed_line(uuid: &str, name: &str, at: &str) -> String {
        format!(
            r#"{{"type":"user","uuid":"{uuid}","timestamp":"{at}","message":{{"role":"user","content":"<command-message>{name}</command-message>\n<command-name>/{name}</command-name>\n<command-args></command-args>"}}}}"#
        )
    }

    fn counts(events: &[UsageEvent]) -> BTreeMap<(String, UsageKind), usize> {
        let mut out = BTreeMap::new();
        for e in events {
            *out.entry((e.skill.clone(), e.kind)).or_insert(0) += 1;
        }
        out
    }

    fn count(events: &[UsageEvent], skill: &str, kind: UsageKind) -> usize {
        counts(events).get(&(skill.to_string(), kind)).copied().unwrap_or(0)
    }

    fn demo_home() -> (tempfile::TempDir, PathBuf) {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path().to_path_buf();
        let session = home.join(".claude/projects/-home-dev-shop/11111111-aaaa-bbbb-cccc-000000000001.jsonl");
        write_file(
            &session,
            &[
                loaded_line("toolu_1", "browser-testing", "2026-11-20T10:00:00.000Z"),
                typed_line("u1", "writing-prs", "2026-11-20T10:05:00.000Z"),
                loaded_line("toolu_2", "northwind-tools:story-writer", "2026-11-21T09:00:00.000Z"),
                r#"{"type":"user","uuid":"u2","timestamp":"2026-11-21T09:01:00.000Z","message":{"role":"user","content":[{"type":"text","text":"  <command-name>release-notes</command-name>\n<command-args></command-args>"}]}}"#.to_string(),
            ]
            .join("\n"),
        );
        write_file(
            &home.join(".claude/projects/-home-dev-shop/11111111-aaaa-bbbb-cccc-000000000001/subagents/agent-a1.jsonl"),
            &loaded_line("toolu_sub", "browser-testing", "2026-11-20T10:30:00.000Z"),
        );
        fs::create_dir_all(home.join(".claude-review")).unwrap();
        write_file(
            &home.join(".claude-review/projects/-home-dev-api/22222222-aaaa-bbbb-cccc-000000000002.jsonl"),
            &loaded_line("toolu_3", "route-tests", "2026-11-22T08:00:00.000Z"),
        );
        (tmp, home)
    }

    #[test]
    fn parses_loaded_and_typed_events_with_session_and_project() {
        let (_tmp, home) = demo_home();
        let events = scan_all(&home);
        assert_eq!(count(&events, "browser-testing", UsageKind::Loaded), 2);
        assert_eq!(count(&events, "writing-prs", UsageKind::Typed), 1);
        assert_eq!(count(&events, "release-notes", UsageKind::Typed), 1);
        assert_eq!(count(&events, "northwind-tools:story-writer", UsageKind::Loaded), 1);
        assert_eq!(count(&events, "route-tests", UsageKind::Loaded), 1);
        let first = events.iter().find(|e| e.id == "toolu_1").unwrap();
        assert_eq!(first.session, "11111111-aaaa-bbbb-cccc-000000000001");
        assert_eq!(first.project, "-home-dev-shop");
        assert_eq!(first.at, "2026-11-20T10:00:00.000Z");
        let sub = events.iter().find(|e| e.id == "toolu_sub").unwrap();
        assert_eq!(sub.session, "11111111-aaaa-bbbb-cccc-000000000001");
        let typed = events.iter().find(|e| e.id == "u1").unwrap();
        assert_eq!(typed.skill, "writing-prs");
        let profile = events.iter().find(|e| e.id == "toolu_3").unwrap();
        assert_eq!(profile.project, "-home-dev-api");
    }

    #[test]
    fn rescans_only_changed_files_and_never_double_counts() {
        let (_tmp, home) = demo_home();
        let roots = transcript_roots(&home);
        let mut store = UsageStore::default();
        assert!(update(&mut store, &roots));
        let before = store.events.len();
        assert!(!update(&mut store, &roots));
        assert_eq!(store.events.len(), before);

        let session = home.join(".claude/projects/-home-dev-shop/11111111-aaaa-bbbb-cccc-000000000001.jsonl");
        let mut text = fs::read_to_string(&session).unwrap();
        text.push('\n');
        text.push_str(&loaded_line("toolu_9", "browser-testing", "2026-11-23T10:00:00.000Z"));
        fs::write(&session, text).unwrap();
        assert!(update(&mut store, &roots));
        assert_eq!(store.events.len(), before + 1);
        assert_eq!(count(&store.events, "browser-testing", UsageKind::Loaded), 3);
    }

    #[test]
    fn deleted_transcripts_keep_their_events() {
        let (_tmp, home) = demo_home();
        let data = home.join("app-data");
        let first = refresh(&home, &data).unwrap();
        assert_eq!(count(&first.events, "route-tests", UsageKind::Loaded), 1);
        fs::remove_dir_all(home.join(".claude-review/projects")).unwrap();
        let again = refresh(&home, &data).unwrap();
        assert_eq!(count(&again.events, "route-tests", UsageKind::Loaded), 1);
        assert_eq!(again.events.len(), first.events.len());
        assert_eq!(read(&data), again);
    }

    #[test]
    fn ignores_malformed_lines_and_quoted_command_tags() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path().to_path_buf();
        write_file(
            &home.join(".claude/projects/-home-dev-shop/33333333-aaaa-bbbb-cccc-000000000003.jsonl"),
            &[
                "not json at all \"name\":\"Skill\"".to_string(),
                r#"{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t","name":"Skill","input":{"skill":"browser-testing"}}]}}"#.to_string(),
                r#"{"type":"user","uuid":"u","timestamp":"2026-11-20T10:00:00.000Z","message":{"content":[{"type":"tool_result","tool_use_id":"x","content":"<command-name>/writing-prs</command-name>"}]}}"#.to_string(),
                r#"{"type":"assistant","timestamp":"2026-11-20T10:00:00.000Z","message":{"content":[{"type":"text","text":"the user typed <command-name>/writing-prs</command-name>"}]}}"#.to_string(),
                "{\"type\":\"user\",\"timestamp\":\"2026-11-20T10:00:00.000Z\",\"message\":{\"content\":\"<command-name>".to_string(),
                loaded_line("toolu_ok", "browser-testing", "2026-11-20T10:00:00.000Z"),
                String::new(),
            ]
            .join("\n"),
        );
        let events = scan_all(&home);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].id, "toolu_ok");
    }

    #[test]
    fn store_round_trips_through_disk() {
        let tmp = tempfile::tempdir().unwrap();
        let store = UsageStore {
            files: BTreeMap::from([("/x/a.jsonl".to_string(), FileRecord { size: 3, mtime: 4 })]),
            events: vec![UsageEvent { id: "t1".into(), skill: "browser-testing".into(), kind: UsageKind::Typed, at: "2026-11-20T10:00:00.000Z".into(), session: "s".into(), project: "p".into() }],
        };
        write(tmp.path(), &store).unwrap();
        assert_eq!(read(tmp.path()), store);
        let text = fs::read_to_string(tmp.path().join(FILE)).unwrap();
        assert!(text.contains("\"kind\":\"typed\""));
    }

    #[test]
    fn counts_a_run_once_when_its_session_was_copied() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("projects");
        let line = loaded_line("toolu_1", "release-notes", "2026-11-20T10:00:00.000Z");
        write_file(&root.join("-shop/s1.jsonl"), &line);
        write_file(&root.join("-shop/s2.jsonl"), &line);
        let mut store = UsageStore::default();
        update(&mut store, &[root.clone()]);
        assert_eq!(store.events.len(), 1);

        let copy = UsageEvent { session: "s3".to_string(), ..store.events[0].clone() };
        store.events.push(copy);
        assert!(update(&mut store, &[root.clone()]));
        assert_eq!(store.events.len(), 1);
        assert!(!update(&mut store, &[root]));
    }
}

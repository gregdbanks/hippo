use crate::util::config_paths::{classify, is_profile_dir, Kind};
use serde::Serialize;
use std::path::Path;

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct McpServer {
    pub name: String,
    pub source: String,
    pub project: Option<String>,
}

fn read_json(path: &Path) -> Option<serde_json::Value> {
    std::fs::read_to_string(path).ok().and_then(|t| serde_json::from_str(&t).ok())
}

fn server_names(value: Option<&serde_json::Value>) -> Vec<String> {
    let mut names: Vec<String> = value.and_then(|v| v.as_object()).map(|o| o.keys().cloned().collect()).unwrap_or_default();
    names.sort();
    names
}

fn from_user_config(path: &Path, out: &mut Vec<McpServer>) {
    let Some(json) = read_json(path) else { return };
    let source = path.to_string_lossy().to_string();
    for name in server_names(json.get("mcpServers")) {
        out.push(McpServer { name, source: source.clone(), project: None });
    }
    let Some(projects) = json.get("projects").and_then(|p| p.as_object()) else { return };
    for (project, settings) in projects {
        for name in server_names(settings.get("mcpServers")) {
            out.push(McpServer { name, source: source.clone(), project: Some(project.clone()) });
        }
    }
}

fn is_home_profile(home: &Path, root: &Path) -> bool {
    root.parent() == Some(home) && root.file_name().and_then(|n| n.to_str()).map(is_profile_dir).unwrap_or(false)
}

pub fn list(home: &Path, profile_roots: &[String], mcp_files: &[String]) -> Vec<McpServer> {
    let mut out = Vec::new();
    from_user_config(&home.join(".claude.json"), &mut out);
    for root in profile_roots.iter().map(Path::new).filter(|r| is_home_profile(home, r)) {
        from_user_config(&root.join(".claude.json"), &mut out);
    }
    for file in mcp_files.iter().map(Path::new).filter(|f| classify(home, f) == Some(Kind::Mcp)) {
        let Some(json) = read_json(file) else { continue };
        let project = file.parent().map(|p| p.to_string_lossy().to_string());
        for name in server_names(json.get("mcpServers")) {
            out.push(McpServer { name, source: file.to_string_lossy().to_string(), project: project.clone() });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn write(root: &Path, rel: &str, text: &str) {
        let path = root.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    fn names(servers: &[McpServer]) -> Vec<(&str, Option<&str>)> {
        servers.iter().map(|s| (s.name.as_str(), s.project.as_deref())).collect()
    }

    #[test]
    fn lists_user_and_project_server_names_without_their_settings() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        write(home, ".claude.json", r#"{"oauthAccount":{"token":"secret"},"mcpServers":{"zeta":{"env":{"KEY":"secret"}},"alpha":{}},"projects":{"/code/app":{"mcpServers":{"local":{}}}}}"#);
        let servers = list(home, &[], &[]);
        assert_eq!(names(&servers), vec![("alpha", None), ("zeta", None), ("local", Some("/code/app"))]);
        assert!(!serde_json::to_string(&servers).unwrap().contains("secret"));
    }

    #[test]
    fn reads_profile_configs_only_for_profile_folders_in_home() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        write(home, ".claude-work/.claude.json", r#"{"mcpServers":{"work-db":{}}}"#);
        write(home, "elsewhere/.claude.json", r#"{"mcpServers":{"nope":{}}}"#);
        let roots = vec![home.join(".claude-work").to_string_lossy().to_string(), home.join("elsewhere").to_string_lossy().to_string()];
        assert_eq!(names(&list(home, &roots, &[])), vec![("work-db", None)]);
    }

    #[test]
    fn reads_project_mcp_files_and_skips_anything_else() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        write(home, "code/app/.mcp.json", r#"{"mcpServers":{"db":{"command":"npx"}}}"#);
        write(home, "code/app/notes.json", r#"{"mcpServers":{"nope":{}}}"#);
        let files = vec![home.join("code/app/.mcp.json").to_string_lossy().to_string(), home.join("code/app/notes.json").to_string_lossy().to_string()];
        let app = home.join("code/app").to_string_lossy().to_string();
        assert_eq!(names(&list(home, &[], &files)), vec![("db", Some(app.as_str()))]);
    }

    #[test]
    fn missing_or_broken_files_list_nothing() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), ".claude.json", "not json");
        assert!(list(dir.path(), &[], &[]).is_empty());
    }
}

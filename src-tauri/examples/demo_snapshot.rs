use std::path::PathBuf;

fn main() {
    let home = PathBuf::from(std::env::args().nth(1).expect("demo home path")).canonicalize().expect("demo home exists");
    let inventory = app_lib::util::inventory::build(&home);
    let files = inventory
        .claude_global
        .iter()
        .chain(inventory.projects.iter().flat_map(|p| p.files.iter()))
        .chain(inventory.profiles.iter().flat_map(|p| p.files.iter()));
    let contents: serde_json::Map<String, serde_json::Value> = files
        .filter_map(|f| app_lib::util::config_paths::resolve(&home, std::path::Path::new(&f.path)).map(|t| (f.path.clone(), t)))
        .filter_map(|(path, target)| std::fs::read_to_string(target).ok().map(|c| (path, serde_json::Value::String(c))))
        .collect();
    let alerts = app_lib::util::alerts::current_alerts(&inventory);
    let projects = home.join(".claude/projects");
    let runs = app_lib::util::workflow_runs::list(&projects);
    let run_details: Vec<_> = runs.iter().filter_map(|r| app_lib::util::workflow_runs::get(&projects, &r.run_id).ok()).collect();
    let skill_usage = app_lib::util::skill_usage::scan_all(&home);
    let profile_roots: Vec<String> = inventory.profiles.iter().map(|p| p.root.clone()).collect();
    let mcp_files: Vec<String> = inventory.claude_global.iter().chain(inventory.projects.iter().flat_map(|p| p.files.iter())).filter(|f| f.path.ends_with("/.mcp.json")).map(|f| f.path.clone()).collect();
    let mcp_servers = app_lib::util::mcp_servers::list(&home, &profile_roots, &mcp_files);
    let mut contents = contents;
    let mut skill_files = serde_json::Map::new();
    for skill in inventory.claude_global.iter().chain(inventory.projects.iter().flat_map(|p| p.files.iter())).chain(inventory.profiles.iter().flat_map(|p| p.files.iter())).filter(|f| f.path.ends_with("/SKILL.md")) {
        let files = app_lib::util::skill_files::list(&home, std::path::Path::new(&skill.path));
        for f in &files {
            if let Ok(text) = std::fs::read_to_string(f) { contents.insert(f.clone(), serde_json::Value::String(text)); }
        }
        if !files.is_empty() { skill_files.insert(skill.path.clone(), serde_json::json!(files)); }
    }
    let snapshot = serde_json::json!({ "inventory": inventory, "contents": contents, "alerts": alerts, "workflowRuns": runs, "workflowRunDetails": run_details, "skillUsage": skill_usage, "mcpServers": mcp_servers, "skillFiles": skill_files });
    println!("{}", serde_json::to_string(&snapshot).expect("json"));
}

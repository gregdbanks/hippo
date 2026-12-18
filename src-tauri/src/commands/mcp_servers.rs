use crate::util::mcp_servers::{list, McpServer};
use crate::util::paths::home_dir;

#[tauri::command(async)]
pub fn mcp_servers(profile_roots: Vec<String>, mcp_files: Vec<String>) -> Vec<McpServer> {
    list(&home_dir(), &profile_roots, &mcp_files)
}

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Config {
    rules_file: String,
    app: String,
}

#[derive(Serialize, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct MessageWriterStatus {
    pub configured: bool,
    pub writer: Option<String>,
    pub model: Option<String>,
    pub app_name: Option<String>,
    pub error: Option<String>,
}

const FILE: &str = "message-writer.json";

fn expand(home: &Path, path: &str) -> PathBuf {
    match path.strip_prefix("~/") {
        Some(rest) => home.join(rest),
        None => PathBuf::from(path),
    }
}

fn config(dir: &Path) -> Option<Config> {
    std::fs::read_to_string(dir.join(FILE)).ok().and_then(|t| serde_json::from_str(&t).ok())
}

pub fn status(dir: &Path, home: &Path) -> MessageWriterStatus {
    let Some(cfg) = config(dir) else { return MessageWriterStatus::default() };
    let app_name = Path::new(&cfg.app).file_stem().map(|s| s.to_string_lossy().to_string()).filter(|s| !s.is_empty());
    let rules: Option<serde_json::Value> = std::fs::read_to_string(expand(home, &cfg.rules_file))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok());
    let Some(rules) = rules else {
        return MessageWriterStatus { configured: true, app_name, error: Some("Couldn't read the rules file.".into()), ..Default::default() };
    };
    let writer = rules.get("writer").and_then(|w| w.as_str()).map(String::from);
    let model = writer.as_ref().and_then(|w| rules.get(format!("{}Model", w))).and_then(|m| m.as_str()).map(String::from);
    MessageWriterStatus { configured: true, writer, model, app_name, error: None }
}

pub fn app_path(dir: &Path, home: &Path) -> Result<PathBuf, String> {
    let cfg = config(dir).ok_or("No message writer is set up.")?;
    let path = expand(home, &cfg.app);
    if cfg.app.is_empty() || !path.exists() {
        return Err("The rules app wasn't found.".into());
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    fn setup(config: &str, rules: Option<&str>) -> (tempfile::TempDir, PathBuf, PathBuf) {
        let root = tempdir().unwrap();
        let dir = root.path().join("appdata");
        let home = root.path().join("home");
        fs::create_dir_all(&dir).unwrap();
        fs::create_dir_all(home.join("tools/Rules App.app")).unwrap();
        fs::write(dir.join(FILE), config).unwrap();
        if let Some(r) = rules {
            fs::write(home.join("tools/rules.json"), r).unwrap();
        }
        (root, dir, home)
    }

    const CONFIG: &str = r#"{"rulesFile": "~/tools/rules.json", "app": "~/tools/Rules App.app"}"#;

    #[test]
    fn not_configured_without_a_config_file() {
        let root = tempdir().unwrap();
        assert_eq!(status(root.path(), root.path()), MessageWriterStatus::default());
    }

    #[test]
    fn reads_the_writer_and_its_model_from_the_rules_file() {
        let (_root, dir, home) = setup(CONFIG, Some(r#"{"writer": "ollama", "ollamaModel": "small-model:8b"}"#));
        let s = status(&dir, &home);
        assert!(s.configured);
        assert_eq!(s.writer.as_deref(), Some("ollama"));
        assert_eq!(s.model.as_deref(), Some("small-model:8b"));
        assert_eq!(s.app_name.as_deref(), Some("Rules App"));
        assert_eq!(s.error, None);
    }

    #[test]
    fn a_missing_writer_means_the_default_writer() {
        let (_root, dir, home) = setup(CONFIG, Some(r#"{"bannedPhrases": []}"#));
        let s = status(&dir, &home);
        assert_eq!(s.writer, None);
        assert_eq!(s.model, None);
    }

    #[test]
    fn reports_an_unreadable_rules_file() {
        let (_root, dir, home) = setup(CONFIG, None);
        let s = status(&dir, &home);
        assert!(s.configured);
        assert!(s.error.unwrap().contains("rules file"));
    }

    #[test]
    fn opens_only_the_configured_app_when_it_exists() {
        let (_root, dir, home) = setup(CONFIG, None);
        assert_eq!(app_path(&dir, &home).unwrap(), home.join("tools/Rules App.app"));
        let (_root2, dir2, home2) = setup(r#"{"rulesFile": "~/x.json", "app": "~/missing.app"}"#, None);
        assert!(app_path(&dir2, &home2).is_err());
        let empty = tempdir().unwrap();
        assert!(app_path(empty.path(), empty.path()).is_err());
    }
}

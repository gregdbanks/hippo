use crate::util::safe_write::atomic_write;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::Path;

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct FolderOverride {
    pub icon: Option<String>,
    pub label: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CustomCategory {
    pub id: String,
    pub label: String,
    pub icon: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct MapOverrides {
    pub folders: BTreeMap<String, FolderOverride>,
    pub skills: BTreeMap<String, String>,
    pub categories: Vec<CustomCategory>,
    pub sources: BTreeMap<String, String>,
    pub skill_sources: BTreeMap<String, String>,
}

const FILE: &str = "map-overrides.json";

pub fn read(dir: &Path) -> MapOverrides {
    std::fs::read_to_string(dir.join(FILE)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn write(dir: &Path, overrides: &MapOverrides) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("Failed to create folder: {}", e))?;
    let text = serde_json::to_string_pretty(overrides).map_err(|e| e.to_string())?;
    atomic_write(&dir.join(FILE), &format!("{}\n", text))
}

pub fn set_folder(dir: &Path, path: &str, icon: Option<String>, label: Option<String>) -> Result<MapOverrides, String> {
    let mut current = read(dir);
    let entry = FolderOverride { icon: icon.filter(|s| !s.is_empty()), label: label.filter(|s| !s.is_empty()) };
    if entry == FolderOverride::default() {
        current.folders.remove(path);
    } else {
        current.folders.insert(path.to_string(), entry);
    }
    write(dir, &current)?;
    Ok(current)
}

pub fn set_skill(dir: &Path, name: &str, category: Option<String>) -> Result<MapOverrides, String> {
    let mut current = read(dir);
    set_or_remove(&mut current.skills, name, category);
    write(dir, &current)?;
    Ok(current)
}

pub fn set_source(dir: &Path, prefix: &str, label: Option<String>) -> Result<MapOverrides, String> {
    let mut current = read(dir);
    set_or_remove(&mut current.sources, prefix, label);
    write(dir, &current)?;
    Ok(current)
}

pub fn set_skill_source(dir: &Path, name: &str, label: Option<String>) -> Result<MapOverrides, String> {
    let mut current = read(dir);
    set_or_remove(&mut current.skill_sources, name, label);
    write(dir, &current)?;
    Ok(current)
}

fn set_or_remove(map: &mut BTreeMap<String, String>, key: &str, value: Option<String>) {
    match value.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()) {
        Some(v) => map.insert(key.to_string(), v),
        None => map.remove(key),
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_or_broken_file_reads_as_empty() {
        let tmp = tempfile::tempdir().unwrap();
        assert_eq!(read(tmp.path()), MapOverrides::default());
        std::fs::write(tmp.path().join(FILE), "not json").unwrap();
        assert_eq!(read(tmp.path()), MapOverrides::default());
    }

    #[test]
    fn folder_and_skill_overrides_round_trip_and_clear() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("data");
        set_folder(&dir, "/Users/x/work", Some("briefcase".into()), Some("Work".into())).unwrap();
        set_skill(&dir, "wand", Some("design".into())).unwrap();
        let got = read(&dir);
        assert_eq!(got.folders["/Users/x/work"], FolderOverride { icon: Some("briefcase".into()), label: Some("Work".into()) });
        assert_eq!(got.skills["wand"], "design");

        set_folder(&dir, "/Users/x/work", None, Some("".into())).unwrap();
        set_skill(&dir, "wand", None).unwrap();
        assert_eq!(read(&dir), MapOverrides::default());
    }

    #[test]
    fn source_labels_round_trip_and_clear() {
        let tmp = tempfile::tempdir().unwrap();
        set_source(tmp.path(), "/Users/x/shared", Some("Team kit".into())).unwrap();
        set_skill_source(tmp.path(), "wand", Some("Mina (kit #7)".into())).unwrap();
        let got = read(tmp.path());
        assert_eq!(got.sources["/Users/x/shared"], "Team kit");
        assert_eq!(got.skill_sources["wand"], "Mina (kit #7)");

        set_source(tmp.path(), "/Users/x/shared", Some("".into())).unwrap();
        set_skill_source(tmp.path(), "wand", None).unwrap();
        assert_eq!(read(tmp.path()), MapOverrides::default());
    }

    #[test]
    fn custom_categories_written_by_hand_are_kept() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join(FILE), r#"{"categories":[{"id":"ops","label":"Ops","icon":"cog"}]}"#).unwrap();
        set_skill(tmp.path(), "wand", Some("ops".into())).unwrap();
        let got = read(tmp.path());
        assert_eq!(got.categories, vec![CustomCategory { id: "ops".into(), label: "Ops".into(), icon: "cog".into() }]);
        assert_eq!(got.skills["wand"], "ops");
    }
}

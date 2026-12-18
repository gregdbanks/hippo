use crate::util::config_paths::{classify, Kind};
use std::path::{Path, PathBuf};

const MAX_FILES: usize = 2000;

fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let mut paths: Vec<PathBuf> = entries.filter_map(|e| e.ok().map(|e| e.path())).collect();
    paths.sort();
    for path in paths {
        if out.len() >= MAX_FILES {
            return;
        }
        if path.is_dir() {
            walk(&path, out);
        } else {
            out.push(path);
        }
    }
}

pub fn list(home: &Path, skill_md: &Path) -> Vec<String> {
    if classify(home, skill_md) != Some(Kind::Skill) {
        return Vec::new();
    }
    let Some(dir) = skill_md.parent() else { return Vec::new() };
    let mut found = Vec::new();
    walk(dir, &mut found);
    found
        .into_iter()
        .filter(|p| classify(home, p) == Some(Kind::SkillFile))
        .map(|p| p.to_string_lossy().to_string())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn write(root: &Path, rel: &str) {
        let path = root.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "x").unwrap();
    }

    #[test]
    fn lists_markdown_files_inside_the_skill_folder_in_order() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        write(home, ".claude/skills/glossary/SKILL.md");
        write(home, ".claude/skills/glossary/terms/02-b/pump.md");
        write(home, ".claude/skills/glossary/terms/01-a/_chapter.md");
        write(home, ".claude/skills/glossary/terms/01-a/unit.md");
        write(home, ".claude/skills/glossary/terms/01-a/image.png");
        write(home, ".claude/skills/other/notes.md");
        let rel: Vec<String> = list(home, &home.join(".claude/skills/glossary/SKILL.md"))
            .into_iter()
            .map(|p| p.replace(&home.join(".claude/skills/glossary/").to_string_lossy().to_string(), ""))
            .collect();
        assert_eq!(rel, vec!["terms/01-a/_chapter.md", "terms/01-a/unit.md", "terms/02-b/pump.md"]);
    }

    #[test]
    fn lists_nothing_for_a_path_that_is_not_a_skill() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        write(home, "code/notes/SKILL.md");
        write(home, "code/notes/terms/a.md");
        assert!(list(home, &home.join("code/notes/SKILL.md")).is_empty());
        assert!(list(home, &home.join(".claude/skills/missing/SKILL.md")).is_empty());
    }
}

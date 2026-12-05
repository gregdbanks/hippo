use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AddedBy {
    pub author: String,
    pub repo: String,
}

#[derive(Default)]
pub struct GitAuthors {
    roots: HashMap<PathBuf, Option<PathBuf>>,
    git_missing: bool,
}

impl GitAuthors {
    pub fn added_by(&mut self, file: &Path) -> Option<AddedBy> {
        if self.git_missing {
            return None;
        }
        let dir = file.parent()?.to_path_buf();
        let root = self.roots.entry(dir.clone()).or_insert_with(|| repo_root(&dir)).clone()?;
        let rel = file.strip_prefix(&root).ok()?.to_path_buf();
        let out = match Command::new("git").args(["log", "--diff-filter=A", "--format=%an", "-1", "--"]).arg(rel).current_dir(&root).output() {
            Ok(out) => out,
            Err(_) => {
                self.git_missing = true;
                return None;
            }
        };
        let author = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if !out.status.success() || author.is_empty() {
            return None;
        }
        Some(AddedBy { author, repo: root.file_name()?.to_string_lossy().to_string() })
    }
}

fn repo_root(dir: &Path) -> Option<PathBuf> {
    dir.ancestors().find(|d| d.join(".git").exists()).map(Path::to_path_buf)
}

#[cfg(test)]
pub mod tests {
    use super::*;

    pub fn git(root: &Path, user: &str, args: &[&str]) {
        let out = Command::new("git")
            .args(["-c", &format!("user.name={}", user), "-c", "user.email=demo@example.com", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null"])
            .args(args)
            .current_dir(root)
            .output()
            .unwrap();
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    }

    fn write(path: &Path, text: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    #[test]
    fn names_who_first_added_a_tracked_file_and_the_repo_folder() {
        let tmp = tempfile::tempdir().unwrap();
        let repo = tmp.path().join("toolkit");
        let skill = repo.join(".claude/skills/wand/SKILL.md");
        write(&skill, "---\nname: wand\n---\n");
        git(&repo, "Mina Okafor", &["init", "-q"]);
        git(&repo, "Mina Okafor", &["add", "."]);
        git(&repo, "Mina Okafor", &["commit", "-q", "-m", "Add wand"]);
        write(&skill, "---\nname: wand\ndescription: waves\n---\n");
        git(&repo, "Theo Lindqvist", &["commit", "-q", "-a", "-m", "Describe wand"]);

        let mut authors = GitAuthors::default();
        assert_eq!(authors.added_by(&skill), Some(AddedBy { author: "Mina Okafor".into(), repo: "toolkit".into() }));
    }

    #[test]
    fn untracked_files_and_files_outside_a_repo_have_no_author() {
        let tmp = tempfile::tempdir().unwrap();
        let repo = tmp.path().join("toolkit");
        let untracked = repo.join(".claude/rules/new.md");
        write(&untracked, "fresh\n");
        git(&repo, "Mina Okafor", &["init", "-q"]);
        let loose = tmp.path().join("notes/.claude/rules/loose.md");
        write(&loose, "no repo\n");

        let mut authors = GitAuthors::default();
        assert_eq!(authors.added_by(&untracked), None);
        assert_eq!(authors.added_by(&loose), None);
    }
}

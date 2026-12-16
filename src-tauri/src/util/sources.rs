use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AddedBy {
    pub author: String,
    pub email: String,
    pub repo: String,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitUser {
    pub name: Option<String>,
    pub email: Option<String>,
}

pub fn git_user(home: &Path) -> Option<GitUser> {
    let read = |key: &str| {
        let out = Command::new("git").env("HOME", home).current_dir(home).args(["config", "--get", key]).output().ok()?;
        let value = String::from_utf8_lossy(&out.stdout).trim().to_string();
        (out.status.success() && !value.is_empty()).then_some(value)
    };
    let user = GitUser { name: read("user.name"), email: read("user.email") };
    (user.name.is_some() || user.email.is_some()).then_some(user)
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
        let file = &std::fs::canonicalize(file).ok()?;
        let dir = file.parent()?.to_path_buf();
        let root = self.roots.entry(dir.clone()).or_insert_with(|| repo_root(&dir)).clone()?;
        let rel = file.strip_prefix(&root).ok()?.to_path_buf();
        let out = match Command::new("git").args(["log", "--diff-filter=A", "--format=%an%x00%ae", "-1", "--"]).arg(rel).current_dir(&root).output() {
            Ok(out) => out,
            Err(_) => {
                self.git_missing = true;
                return None;
            }
        };
        let line = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let (author, email) = line.split_once('\0').unwrap_or((&line, ""));
        if !out.status.success() || author.is_empty() {
            return None;
        }
        Some(AddedBy { author: author.to_string(), email: email.to_string(), repo: root.file_name()?.to_string_lossy().to_string() })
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
        assert_eq!(authors.added_by(&skill), Some(AddedBy { author: "Mina Okafor".into(), email: "demo@example.com".into(), repo: "toolkit".into() }));
    }

    #[test]
    fn reads_the_local_git_user_from_the_home_folder_config() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path();
        assert_eq!(git_user(home), None);
        write(&home.join(".gitconfig"), "[user]\n\tname = Theo Lindqvist\n\temail = theo@example.com\n");
        assert_eq!(git_user(home), Some(GitUser { name: Some("Theo Lindqvist".into()), email: Some("theo@example.com".into()) }));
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

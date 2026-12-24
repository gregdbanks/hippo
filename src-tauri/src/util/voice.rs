use serde::Deserialize;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::Mutex;

const WORKER: &str = include_str!("../../voice/worker.py");
const VOICE_NAME: &str = "af_heart";
const MAX_CHARS: usize = 1_000;
const MAX_WAV_BYTES: usize = 50_000_000;
const STOPPED: &str = "The voice stopped working. Run npm run voice in the Hippo folder to set it up again.";

struct Files {
    python: PathBuf,
    model: PathBuf,
    voices: PathBuf,
}

fn files(data_dir: &Path) -> Files {
    let dir = data_dir.join("voice");
    Files { python: dir.join("venv/bin/python"), model: dir.join("kokoro-v1.0.onnx"), voices: dir.join("voices-v1.0.bin") }
}

pub fn is_installed(data_dir: &Path) -> bool {
    let f = files(data_dir);
    [f.python, f.model, f.voices].iter().all(|p| p.exists())
}

fn worker_command(data_dir: &Path) -> Command {
    let f = files(data_dir);
    let mut command = Command::new(f.python);
    command.args(["-I", "-c", WORKER]).arg(f.model).arg(f.voices).arg(VOICE_NAME);
    command
}

#[derive(Deserialize)]
struct Header {
    bytes: Option<usize>,
    error: Option<String>,
}

struct Worker {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
}

impl Drop for Worker {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Worker {
    fn start(mut command: Command) -> std::io::Result<Worker> {
        let mut child = command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn()?;
        let missing = || std::io::Error::other("no pipe");
        let stdin = child.stdin.take().ok_or_else(missing)?;
        let stdout = child.stdout.take().ok_or_else(missing)?;
        Ok(Worker { child, stdin, stdout: BufReader::new(stdout) })
    }

    fn ask(&mut self, text: &str) -> std::io::Result<Result<Vec<u8>, String>> {
        writeln!(self.stdin, "{}", serde_json::json!({ "text": text }))?;
        self.stdin.flush()?;
        let mut line = String::new();
        self.stdout.read_line(&mut line)?;
        let header: Header = serde_json::from_str(&line)?;
        match header {
            Header { error: Some(e), .. } => Ok(Err(format!("Couldn't read that aloud: {}", e))),
            Header { bytes: Some(n), .. } if n <= MAX_WAV_BYTES => {
                let mut wav = vec![0; n];
                self.stdout.read_exact(&mut wav)?;
                Ok(Ok(wav))
            }
            _ => Err(std::io::Error::other("bad reply")),
        }
    }
}

#[derive(Default)]
pub struct Voice(Mutex<Option<Worker>>);

impl Voice {
    pub fn speak(&self, data_dir: &Path, text: &str) -> Result<Vec<u8>, String> {
        if !is_installed(data_dir) {
            return Err("The voice isn't set up. Run npm run voice in the Hippo folder.".into());
        }
        self.speak_with(|| worker_command(data_dir), text)
    }

    fn speak_with(&self, command: impl Fn() -> Command, text: &str) -> Result<Vec<u8>, String> {
        let text = text.trim();
        if text.is_empty() || text.chars().count() > MAX_CHARS {
            return Err(format!("Text to read aloud must be 1 to {} characters.", MAX_CHARS));
        }
        let mut slot = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(Ok(answer)) = slot.as_mut().map(|w| w.ask(text)) {
            return answer;
        }
        *slot = None;
        let mut worker = Worker::start(command()).map_err(|_| STOPPED.to_string())?;
        let answer = worker.ask(text).map_err(|_| STOPPED.to_string())?;
        *slot = Some(worker);
        answer
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sh(script: &str) -> Command {
        let mut c = Command::new("/bin/sh");
        c.args(["-c", script]);
        c
    }

    #[test]
    fn needs_the_python_the_model_and_the_voices() {
        let dir = tempfile::tempdir().unwrap();
        let voice = dir.path().join("voice");
        std::fs::create_dir_all(voice.join("venv/bin")).unwrap();
        for name in ["venv/bin/python", "kokoro-v1.0.onnx", "voices-v1.0.bin"] {
            assert!(!is_installed(dir.path()));
            std::fs::write(voice.join(name), "x").unwrap();
        }
        assert!(is_installed(dir.path()));
    }

    #[test]
    fn says_how_to_set_it_up_when_missing() {
        let dir = tempfile::tempdir().unwrap();
        assert!(Voice::default().speak(dir.path(), "Hi").unwrap_err().contains("npm run voice"));
    }

    #[test]
    fn one_worker_answers_every_request() {
        let voice = Voice::default();
        let counting = || sh(r#"n=0; while read -r line; do n=$((n+1)); printf '{"bytes":4}\nwav%s' "$n"; done"#);
        assert_eq!(voice.speak_with(counting, "one").unwrap(), b"wav1");
        assert_eq!(voice.speak_with(counting, "two").unwrap(), b"wav2");
    }

    #[test]
    fn starts_a_new_worker_after_the_old_one_quits() {
        let voice = Voice::default();
        let once = || sh(r#"read -r line; printf '{"bytes":2}\nok'"#);
        assert_eq!(voice.speak_with(once, "one").unwrap(), b"ok");
        assert_eq!(voice.speak_with(once, "two").unwrap(), b"ok");
    }

    #[test]
    fn passes_on_a_worker_error_and_keeps_the_worker() {
        let voice = Voice::default();
        let failing = || sh(r#"n=0; while read -r line; do n=$((n+1)); printf '{"error":"no words %s"}\n' "$n"; done"#);
        assert!(voice.speak_with(failing, "?").unwrap_err().ends_with("no words 1"));
        assert!(voice.speak_with(failing, "?").unwrap_err().ends_with("no words 2"));
    }

    #[test]
    fn a_worker_that_cannot_start_or_talks_nonsense_is_reported() {
        let voice = Voice::default();
        assert_eq!(voice.speak_with(|| sh("exit 1"), "hi").unwrap_err(), STOPPED);
        assert_eq!(voice.speak_with(|| sh("read -r line; echo hello"), "hi").unwrap_err(), STOPPED);
        assert_eq!(voice.speak_with(|| Command::new("/no/such/python"), "hi").unwrap_err(), STOPPED);
    }

    #[test]
    fn rejects_empty_and_very_long_text() {
        let voice = Voice::default();
        assert!(voice.speak_with(|| sh("exit 1"), "  ").unwrap_err().contains("1 to 1000"));
        assert!(voice.speak_with(|| sh("exit 1"), &"a".repeat(1001)).unwrap_err().contains("1 to 1000"));
    }

    #[test]
    #[ignore = "needs npm run voice"]
    fn the_real_voice_makes_a_wav() {
        let data = crate::util::paths::home_dir().join("Library/Application Support/com.gregbanks.hippo");
        let wav = Voice::default().speak(&data, "An order is a request to buy.").unwrap();
        assert_eq!(&wav[..4], b"RIFF");
        assert!(wav.len() > 48_000);
    }
}

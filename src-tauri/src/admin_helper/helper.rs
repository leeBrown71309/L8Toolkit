//! The administrator helper: this executable started by its scheduled task,
//! as administrator, without Tauri. It does for administrators' windows what
//! Windows keeps the app from doing there, and nothing else:
//! - reports the keys typed in them (see `protocol` for what it leaves out)
//!   and carries out the app's verdict (held back, or masked);
//! - restores and minimises them, with the genie when it is on.
//!
//! It takes orders from the app only (the executable at the other end of the
//! pipes must be its own), and stops with it.

use std::collections::HashMap;
use std::fs::{File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use super::protocol::{self, ToApp, ToHelper};
use crate::platform::{self, KeyVerdict, WindowEffects};
use crate::window_effects::{EffectsHost, IconTarget};

/// The app may take a moment to open its pipes after starting the task.
const CONNECT_FOR: Duration = Duration::from_secs(20);
const CONNECT_RETRY: Duration = Duration::from_millis(200);
/// A key waits this long at most for the app's verdict, then goes through.
const KEY_ANSWER_WITHIN: Duration = Duration::from_millis(80);
const QUESTION_ANSWER_WITHIN: Duration = Duration::from_millis(300);

struct Shared {
    to_app: Mutex<File>,
    waiting: Mutex<HashMap<u64, Sender<ToHelper>>>,
    next_id: AtomicU64,
}

impl Shared {
    /// Asks the app, and waits for its answer at most `within`.
    fn ask(&self, question: impl FnOnce(u64) -> ToApp, within: Duration) -> Option<ToHelper> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (answer, answered) = mpsc::channel();
        self.waiting.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).insert(id, answer);
        let sent = {
            let mut to_app = self.to_app.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            protocol::send(&mut *to_app, &question(id))
        };
        let reply = sent.ok().and_then(|()| answered.recv_timeout(within).ok());
        self.waiting.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).remove(&id);
        reply
    }

    fn answer(&self, id: u64, reply: ToHelper) {
        if let Some(waiting) = self.waiting.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).remove(&id) {
            let _ = waiting.send(reply);
        }
    }
}

/// Runs the helper; returns its exit code.
pub fn run(pipe_name: &str, log_path: &str, app_path: &Path) -> i32 {
    // A development build has a console: the helper needs none.
    #[cfg(debug_assertions)]
    platform::free_console();
    start_log(Path::new(log_path));
    if !platform::running_elevated() {
        log::warn!("Not started as administrator: nothing to do");
        return 1;
    }
    // A window the last helper was animating when it stopped comes back.
    platform::recover_windows();
    let Some((to_app, from_app)) = connect(pipe_name, app_path) else {
        return 1;
    };
    let shared = Arc::new(Shared { to_app: Mutex::new(to_app), waiting: Mutex::default(), next_id: AtomicU64::new(1) });
    let keys = Arc::clone(&shared);
    let hook = platform::install_keyboard_hook(Box::new(move |stroke| {
        // Other windows: the app's own hook sees their keys.
        if !platform::foreground_is_elevated() {
            return KeyVerdict::Pass;
        }
        let wire = protocol::wire_stroke(&stroke, platform::pressed_modifiers());
        match keys.ask(|id| ToApp::Key { id, stroke: wire }, KEY_ANSWER_WITHIN) {
            Some(ToHelper::Verdict { verdict, .. }) => verdict.into(),
            _ => KeyVerdict::Pass,
        }
    }));
    if let Err(error) = &hook {
        log::warn!("The keys of administrators' windows stay with Windows: {error}");
    }
    log::info!("The administrator helper is ready");
    let mut effects: Option<WindowEffects> = None;
    for line in BufReader::new(from_app).lines() {
        let Ok(line) = line else { break };
        let message: ToHelper = match serde_json::from_str(&line) {
            Ok(message) => message,
            Err(error) => {
                log::warn!("The app said something unknown: {error}");
                continue;
            }
        };
        match message {
            ToHelper::Verdict { id, .. } | ToHelper::Icon { id, .. } | ToHelper::Paused { id, .. } => {
                shared.answer(id, message)
            }
            ToHelper::Restore { window } => match effects.as_ref() {
                Some(engine) => engine.restore(window),
                None => platform::activate_window(window),
            },
            ToHelper::Minimize { window } => match effects.as_ref() {
                Some(engine) => engine.minimize(window),
                None => platform::minimize_window(window),
            },
            ToHelper::Effects { options: None } => effects = None,
            ToHelper::Effects { options: Some(options) } => match effects.as_ref() {
                Some(engine) => engine.set_options(options.into()),
                None => {
                    effects = WindowEffects::start(effects_host(&shared), options.into())
                        .map_err(|error| log::warn!("No window effects on administrators' windows: {error}"))
                        .ok();
                }
            },
            ToHelper::Quit => break,
        }
    }
    // Whatever was under way ends before the helper does.
    drop(effects);
    drop(hook);
    log::info!("The administrator helper stops");
    0
}

/// The effects take administrators' windows only, and ask the app where their icons are.
fn effects_host(shared: &Arc<Shared>) -> EffectsHost {
    let (for_icons, for_pause) = (Arc::clone(shared), Arc::clone(shared));
    EffectsHost {
        icon_of: Box::new(move |window| -> Option<IconTarget> {
            match for_icons.ask(|id| ToApp::IconOf { id, window }, QUESTION_ANSWER_WITHIN) {
                Some(ToHelper::Icon { target, .. }) => target,
                _ => None,
            }
        }),
        paused: Box::new(move || {
            matches!(
                for_pause.ask(|id| ToApp::Paused { id }, QUESTION_ANSWER_WITHIN),
                Some(ToHelper::Paused { paused: true, .. }) | None
            )
        }),
        owns: Box::new(platform::window_is_elevated),
    }
}

/// Opens the app's pipes, and checks that the app is at the other end.
fn connect(pipe_name: &str, app_path: &Path) -> Option<(File, File)> {
    let started = Instant::now();
    let to_app = loop {
        match platform::open_pipe(&format!("{pipe_name}.up"), true) {
            Ok(pipe) => break pipe,
            Err(error) if started.elapsed() > CONNECT_FOR => {
                log::warn!("The app never opened its pipes: {error}");
                return None;
            }
            Err(_) => thread::sleep(CONNECT_RETRY),
        }
    };
    let from_app = match platform::open_pipe(&format!("{pipe_name}.down"), false) {
        Ok(pipe) => pipe,
        Err(error) => {
            log::warn!("Cannot open the app's second pipe: {error}");
            return None;
        }
    };
    let server = platform::pipe_peer_path(&to_app, false);
    if !server.as_deref().is_some_and(|server| super::same_path(Path::new(server), app_path)) {
        log::warn!("Someone else than the app opened its pipes ({server:?}): stopping");
        return None;
    }
    Some((to_app, from_app))
}

struct FileLog(Mutex<File>);

impl log::Log for FileLog {
    fn enabled(&self, metadata: &log::Metadata) -> bool {
        metadata.level() <= log::Level::Info
    }

    fn log(&self, record: &log::Record) {
        if self.enabled(record.metadata()) {
            let mut file = self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            let _ = writeln!(file, "[{}][{}] {}", record.level(), record.target(), record.args());
        }
    }

    fn flush(&self) {}
}

static LOG: OnceLock<FileLog> = OnceLock::new();

/// The helper has no Tauri logger: it writes beside the app's log.
fn start_log(path: &Path) {
    let Ok(file) = OpenOptions::new().create(true).append(true).open(path) else {
        return;
    };
    let logger = LOG.get_or_init(|| FileLog(Mutex::new(file)));
    if log::set_logger(logger).is_ok() {
        log::set_max_level(log::LevelFilter::Info);
    }
}

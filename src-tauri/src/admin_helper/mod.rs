//! L8 over administrators' windows (a setting, off by default).
//!
//! Windows keeps an ordinary app away from the windows of an app running as
//! administrator: their keys never reach it (Windows' Start menu opens there,
//! Windows' volume bar shows), and it cannot move, minimise or animate them.
//! A small helper does that part: a copy of this executable, started as
//! administrator by a scheduled task. Windows asks the user to create the task
//! when the setting is turned on, and again after each update (a new copy).
//! Everything else stays in the app, with an ordinary user's rights: the apps
//! it starts, drag and drop.
//!
//! The copy lives under Program Files, where only administrators write: the
//! app itself may be installed in the user's own folders, and a task that
//! starts as administrator whatever sits at such a path would let any program
//! of the user's get those rights without Windows asking.
//!
//! - `protocol`: what the two say to each other, pure and tested.
//! - `helper`: the helper's side.
//! - here: the app's side, and the command lines that start the helper.

mod helper;
mod protocol;

use std::fs::{self, File};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Manager};

use crate::platform;
use crate::settings::SettingsStore;
use crate::settings_sync;
use protocol::{ToApp, ToHelper};

/// The scheduled task starts the helper with this, the pipes' name, its log
/// file and the app's path (the helper serves that app only).
const HELPER_ARGUMENT: &str = "--admin-helper";
/// Run as administrator for a moment: copies the helper and creates its task
/// (product name, version, pipes' name, log file).
const REGISTER_ARGUMENT: &str = "--register-admin-helper";
/// Run as administrator for a moment: removes the task (product name).
const REMOVE_ARGUMENT: &str = "--remove-admin-helper";
/// The helper did not come: the app stops waiting for it.
const HELPER_COMES_WITHIN: Duration = Duration::from_secs(25);
const LOG_FILE_NAME: &str = "admin-helper.log";

#[derive(Default)]
pub struct AdminHelperService {
    /// The pipe to the helper while it is connected.
    to_helper: Mutex<Option<File>>,
    connected: AtomicBool,
    /// The app is opening its pipes and waiting for the helper.
    starting: AtomicBool,
}

/// Runs the helper, or one of its one-off tasks, when the command line asks
/// for it. True when it did: the caller must then exit without starting the app.
pub fn run_if_requested() -> bool {
    let arguments: Vec<String> = std::env::args().collect();
    let code = match arguments.iter().skip(1).map(String::as_str).collect::<Vec<_>>().as_slice() {
        [HELPER_ARGUMENT, pipe_name, log_path, app_path] => helper::run(pipe_name, log_path, Path::new(app_path)),
        [REGISTER_ARGUMENT, product, version, pipe_name, log_path] => {
            one_off(register(&HelperSetup::new(product, version, pipe_name, log_path)))
        }
        [REMOVE_ARGUMENT, product] => one_off(remove(product)),
        _ => return false,
    };
    std::process::exit(code);
}

fn one_off(outcome: Result<(), String>) -> i32 {
    match outcome {
        Ok(()) => 0,
        Err(error) => {
            eprintln!("{error}");
            1
        }
    }
}

/// Where the helper's copy goes and what its task runs.
struct HelperSetup {
    product: String,
    version: String,
    pipe_name: String,
    log_path: String,
    /// This executable: the app.
    app_path: PathBuf,
}

impl HelperSetup {
    fn new(product: &str, version: &str, pipe_name: &str, log_path: &str) -> Self {
        Self {
            product: product.to_string(),
            version: version.to_string(),
            pipe_name: pipe_name.to_string(),
            log_path: log_path.to_string(),
            app_path: std::env::current_exe().unwrap_or_default(),
        }
    }

    fn of_app(app: &AppHandle) -> Self {
        Self::new(&product_name(app), &app.package_info().version.to_string(), &pipe_name(app), &log_path(app))
    }

    /// One folder per product; one per version inside, so that an update
    /// never writes over a copy a helper still runs from.
    fn folder(&self) -> PathBuf {
        let program_files = std::env::var_os("ProgramFiles").unwrap_or_else(|| r"C:\Program Files".into());
        PathBuf::from(program_files).join(format!("{} admin helper", self.product))
    }

    fn executable(&self) -> PathBuf {
        let name = self.app_path.file_name().map(PathBuf::from).unwrap_or_else(|| "l8-tools-kits.exe".into());
        self.folder().join(&self.version).join(name)
    }

    fn arguments(&self) -> String {
        let app = self.app_path.to_string_lossy();
        format!("{HELPER_ARGUMENT} \"{}\" \"{}\" \"{app}\"", self.pipe_name, self.log_path)
    }

    /// The task and the copy are there, and the copy is this very executable
    /// (a development build changes without changing its version).
    fn is_current(&self) -> bool {
        let executable = self.executable();
        platform::admin_task_runs(&self.product, &executable.to_string_lossy(), &self.arguments())
            && same_file_contents(&executable, &self.app_path)
    }
}

/// Windows paths ignore case.
pub(super) fn same_path(first: &Path, second: &Path) -> bool {
    first.to_string_lossy().to_lowercase() == second.to_string_lossy().to_lowercase()
}

fn same_file_contents(first: &Path, second: &Path) -> bool {
    let same_size = match (fs::metadata(first), fs::metadata(second)) {
        (Ok(first), Ok(second)) => first.len() == second.len(),
        _ => false,
    };
    same_size && matches!((fs::read(first), fs::read(second)), (Ok(first), Ok(second)) if first == second)
}

/// In the process Windows elevated: copies this executable under Program
/// Files, drops the older copies, and points the task at the new one.
fn register(setup: &HelperSetup) -> Result<(), String> {
    let executable = setup.executable();
    if !same_file_contents(&executable, &setup.app_path) {
        if let Some(folder) = executable.parent() {
            fs::create_dir_all(folder).map_err(|error| format!("Cannot create {}: {error}", folder.display()))?;
        }
        fs::copy(&setup.app_path, &executable).map_err(|error| format!("Cannot copy the helper: {error}"))?;
    }
    remove_other_copies(&setup.folder(), executable.parent());
    let command = executable.to_string_lossy();
    platform::register_admin_task(&setup.product, &command, &setup.arguments(), &platform::user_sid()?)
}

/// A copy still running (its helper not gone yet) stays until next time.
fn remove_other_copies(folder: &Path, keep: Option<&Path>) {
    let Ok(entries) = fs::read_dir(folder) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if Some(path.as_path()) != keep {
            let _ = fs::remove_dir_all(&path);
        }
    }
}

/// In the process Windows elevated: no task, no copy.
fn remove(product: &str) -> Result<(), String> {
    platform::remove_admin_task(product)?;
    let setup = HelperSetup::new(product, "", "", "");
    remove_other_copies(&setup.folder(), None);
    let _ = fs::remove_dir(setup.folder());
    Ok(())
}

fn product_name(app: &AppHandle) -> String {
    app.config().product_name.clone().unwrap_or_else(|| app.package_info().name.clone())
}

/// The release and the test copy each have their own; so has each user.
fn pipe_name(app: &AppHandle) -> String {
    let user = platform::user_sid().unwrap_or_else(|_| "user".to_string());
    format!("{}-admin-helper-{user}", app.config().identifier)
}

fn log_path(app: &AppHandle) -> String {
    let folder = app.path().app_log_dir().unwrap_or_else(|_| std::env::temp_dir());
    let _ = std::fs::create_dir_all(&folder);
    folder.join(LOG_FILE_NAME).to_string_lossy().into_owned()
}

fn wanted(app: &AppHandle) -> bool {
    app.state::<SettingsStore>().read(|settings| settings.admin_helper)
}

/// At startup: the helper comes if the setting is on. After an update its
/// copy is out of date, and Windows asks the user again.
pub fn initialize(app: &AppHandle) {
    app.manage(AdminHelperService::default());
    if wanted(app) {
        setting_changed(app, true);
    }
}

/// The setting changed: turned on, the task and the copy are set up (Windows
/// asks the user when they are missing or out of date), then the helper comes;
/// turned off, it goes and so do they.
pub fn setting_changed(app: &AppHandle, wanted: bool) {
    let app = app.clone();
    thread::spawn(move || {
        if wanted {
            let setup = HelperSetup::of_app(&app);
            if setup.is_current() {
                return start(&app);
            }
            // A helper still running from the old copy goes first.
            send(&app, &ToHelper::Quit);
            let arguments = format!(
                "{REGISTER_ARGUMENT} \"{}\" \"{}\" \"{}\" \"{}\"",
                setup.product, setup.version, setup.pipe_name, setup.log_path
            );
            match platform::run_elevated_and_wait(&arguments) {
                Ok(0) => start(&app),
                outcome => {
                    log::warn!("The administrator helper was not set up: {outcome:?}");
                    turn_setting_off(&app);
                }
            }
        } else {
            send(&app, &ToHelper::Quit);
            let arguments = format!("{REMOVE_ARGUMENT} \"{}\"", product_name(&app));
            if let Err(error) = platform::run_elevated_and_wait(&arguments) {
                log::info!("The administrator helper's task stays (it starts nothing by itself): {error}");
            }
        }
    });
}

/// Windows' prompt was declined, or the task could not be made: the setting goes back off.
fn turn_setting_off(app: &AppHandle) {
    let mut next = app.state::<SettingsStore>().get();
    next.admin_helper = false;
    if let Err(error) = settings_sync::apply(app, next) {
        log::warn!("Cannot turn the administrator helper's setting off: {error}");
    }
}

/// Opens the pipes, starts the helper through its task, and serves it until it goes.
fn start(app: &AppHandle) {
    let service = app.state::<AdminHelperService>();
    if service.connected.load(Ordering::SeqCst) || service.starting.swap(true, Ordering::SeqCst) {
        return;
    }
    let worker = app.clone();
    let spawned = thread::Builder::new().name("admin-helper".into()).spawn(move || {
        let app = worker;
        if let Err(error) = serve(&app) {
            log::warn!("The administrator helper is not there: {error}");
        }
        let service = app.state::<AdminHelperService>();
        service.starting.store(false, Ordering::SeqCst);
        service.connected.store(false, Ordering::SeqCst);
        *service.to_helper.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = None;
        platform::delegate_elevated_keys(false);
    });
    if spawned.is_err() {
        app.state::<AdminHelperService>().starting.store(false, Ordering::SeqCst);
    }
}

fn serve(app: &AppHandle) -> Result<(), String> {
    let name = pipe_name(app);
    let from_helper = platform::create_pipe(&format!("{name}.up"), true)?;
    let to_helper = platform::create_pipe(&format!("{name}.down"), false)?;
    platform::run_admin_task(&product_name(app))?;
    // A helper that never comes would leave this thread waiting: the app
    // joins its own pipes then, and sees itself at the other end.
    let gave_up = std::sync::Arc::new(AtomicBool::new(false));
    let watchdog = {
        let (gave_up, connected, name) = (gave_up.clone(), app.clone(), name.clone());
        thread::spawn(move || {
            thread::sleep(HELPER_COMES_WITHIN);
            if !connected.state::<AdminHelperService>().connected.load(Ordering::SeqCst) {
                gave_up.store(true, Ordering::SeqCst);
                let _ = platform::open_pipe(&format!("{name}.up"), true);
                let _ = platform::open_pipe(&format!("{name}.down"), false);
            }
        })
    };
    platform::wait_for_peer(&from_helper)?;
    platform::wait_for_peer(&to_helper)?;
    if gave_up.load(Ordering::SeqCst) {
        return Err("it did not start".to_string());
    }
    // Its path may stay hidden from an ordinary app; when it shows, it must be our copy.
    let expected = HelperSetup::of_app(app).executable();
    if let Some(peer) = platform::pipe_peer_path(&from_helper, true) {
        if !same_path(Path::new(&peer), &expected) {
            return Err(format!("someone else connected ({peer})"));
        }
    }
    let service = app.state::<AdminHelperService>();
    *service.to_helper.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(to_helper);
    service.connected.store(true, Ordering::SeqCst);
    service.starting.store(false, Ordering::SeqCst);
    platform::delegate_elevated_keys(true);
    drop(watchdog);
    log::info!("The administrator helper is connected");
    let settings = app.state::<SettingsStore>().get();
    send_effects(app, crate::window_effects::helper_options(&settings));

    for line in BufReader::new(from_helper).lines() {
        let Ok(line) = line else { break };
        match serde_json::from_str::<ToApp>(&line) {
            Ok(message) => answer(app, message),
            Err(error) => log::warn!("The administrator helper said something unknown: {error}"),
        }
    }
    log::info!("The administrator helper is gone");
    Ok(())
}

fn answer(app: &AppHandle, message: ToApp) {
    let reply = match message {
        ToApp::Key { id, stroke } => {
            let (stroke, modifiers) = protocol::local_stroke(&stroke);
            ToHelper::Verdict { id, verdict: platform::judge_forwarded(stroke, modifiers).into() }
        }
        ToApp::IconOf { id, window } => ToHelper::Icon { id, target: crate::dock::icon_of_window(app, window) },
        ToApp::Paused { id } => ToHelper::Paused { id, paused: crate::notch::is_fullscreen_app_focused(app) },
    };
    send(app, &reply);
}

fn send(app: &AppHandle, message: &ToHelper) -> bool {
    let Some(service) = app.try_state::<AdminHelperService>() else {
        return false;
    };
    let mut to_helper = service.to_helper.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let Some(pipe) = to_helper.as_mut() else {
        return false;
    };
    match protocol::send(pipe, message) {
        Ok(()) => true,
        Err(error) => {
            log::warn!("Cannot reach the administrator helper: {error}");
            false
        }
    }
}

/// The helper is there and the window is an administrator's: it is the helper's.
pub fn takes_window(app: &AppHandle, window: isize) -> bool {
    app.try_state::<AdminHelperService>().is_some_and(|service| service.connected.load(Ordering::SeqCst))
        && platform::window_is_elevated(window)
}

/// False: the helper could not be asked.
pub fn restore(app: &AppHandle, window: isize) -> bool {
    send(app, &ToHelper::Restore { window })
}

pub fn minimize(app: &AppHandle, window: isize) -> bool {
    send(app, &ToHelper::Minimize { window })
}

/// The window effects changed: the helper plays the same on administrators' windows.
pub fn send_effects(app: &AppHandle, options: Option<crate::window_effects::EffectOptions>) {
    send(app, &ToHelper::Effects { options: options.map(Into::into) });
}

/// The app stops: the helper goes too.
pub fn shutdown(app: &AppHandle) {
    send(app, &ToHelper::Quit);
}

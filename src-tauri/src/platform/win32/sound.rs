//! Sound for the status area: the devices, the default ones' volume and mute,
//! switching the default device, and each app's level in the mixer.
//!
//! Changes are pushed, not polled: a monitor thread registers with Windows
//! for device changes (added, removed, new default) and for the default
//! devices' volume, and re-reads only when told. The per-app mixer is read on
//! demand (the status area polls it only while its sound panel is open).

use std::collections::HashMap;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::Duration;

use windows::core::{Interface, GUID, HRESULT, PCWSTR};
use windows::Win32::Foundation::{PROPERTYKEY, S_OK};
use windows::Win32::Media::Audio::Endpoints::{
    IAudioEndpointVolume, IAudioEndpointVolumeCallback, IAudioEndpointVolumeCallback_Impl,
};
use windows::Win32::Media::Audio::{
    eCapture, eConsole, eMultimedia, eRender, AudioSessionStateActive, AudioSessionStateExpired, EDataFlow, ERole,
    IAudioSessionControl2, IAudioSessionManager2, IMMDevice, IMMDeviceEnumerator, IMMNotificationClient,
    IMMNotificationClient_Impl, ISimpleAudioVolume, MMDeviceEnumerator, AUDIO_VOLUME_NOTIFICATION_DATA,
    DEVICE_STATE, DEVICE_STATE_ACTIVE,
};
use windows::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};
use windows::Win32::System::Com::StructuredStorage::PropVariantToStringAlloc;
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED, STGM_READ,
};
use windows_core::implement;

use super::com::{enter_com, take_com_string};
use super::process::process_image_path;
use crate::platform::{
    AppAudio, AudioDevice, AudioEndpoint, AudioFlow, SoundChange, SoundChangeHandler, SoundSnapshot,
};

/// Changes come in bursts (a device switch moves both directions, a slider
/// drag sends dozens): they are gathered this long before one re-read.
const SETTLE: Duration = Duration::from_millis(40);
/// The id the mixer gives system sounds.
const SYSTEM_SOUNDS_ID: &str = "system";
/// `PKEY_Device_FriendlyName`: "Headphones (Realtek Audio)".
const DEVICE_FRIENDLY_NAME: PROPERTYKEY =
    PROPERTYKEY { fmtid: GUID::from_u128(0xa45c254e_df1c_4efd_8020_67d146a850e0), pid: 14 };

fn describe(error: windows::core::Error) -> String {
    error.message().to_string()
}

fn data_flow(flow: AudioFlow) -> EDataFlow {
    match flow {
        AudioFlow::Output => eRender,
        AudioFlow::Input => eCapture,
    }
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

fn enumerator() -> Result<IMMDeviceEnumerator, String> {
    // SAFETY: COM is initialised on this thread by the caller.
    unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }.map_err(describe)
}

fn device_id(device: &IMMDevice) -> Option<String> {
    // SAFETY: the returned string is COM-allocated and freed by take_com_string.
    unsafe { device.GetId() }.ok().map(take_com_string)
}

fn device_name(device: &IMMDevice) -> String {
    // SAFETY: read-only property store of a live device; the value is copied out.
    unsafe {
        device
            .OpenPropertyStore(STGM_READ)
            .and_then(|store| store.GetValue(&DEVICE_FRIENDLY_NAME))
            .and_then(|value| PropVariantToStringAlloc(&value))
            .map(take_com_string)
            .unwrap_or_default()
    }
}

fn default_device(enumerator: &IMMDeviceEnumerator, flow: EDataFlow) -> Option<IMMDevice> {
    // SAFETY: plain query; fails when no device of that kind is active.
    unsafe { enumerator.GetDefaultAudioEndpoint(flow, eConsole) }.ok()
}

fn endpoint_volume(device: &IMMDevice) -> Result<IAudioEndpointVolume, String> {
    // SAFETY: activates a standard interface of a live device.
    unsafe { device.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None) }.map_err(describe)
}

fn active_devices(enumerator: &IMMDeviceEnumerator, flow: EDataFlow) -> Vec<AudioDevice> {
    // SAFETY: enumerates the active devices; each one is read and released.
    let Ok(collection) = (unsafe { enumerator.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE) }) else {
        return Vec::new();
    };
    let count = unsafe { collection.GetCount() }.unwrap_or(0);
    let mut devices: Vec<AudioDevice> = (0..count)
        .filter_map(|index| unsafe { collection.Item(index) }.ok())
        .filter_map(|device| Some(AudioDevice { id: device_id(&device)?, name: device_name(&device) }))
        .collect();
    devices.sort_by_key(|device| device.name.to_lowercase());
    devices
}

fn endpoint(enumerator: &IMMDeviceEnumerator, flow: EDataFlow) -> Option<AudioEndpoint> {
    let device = default_device(enumerator, flow)?;
    let volume = endpoint_volume(&device).ok()?;
    // SAFETY: plain reads of the device's master level.
    unsafe {
        Some(AudioEndpoint {
            device_id: device_id(&device)?,
            volume: volume.GetMasterVolumeLevelScalar().ok()?.clamp(0.0, 1.0),
            muted: volume.GetMute().ok()?.as_bool(),
        })
    }
}

/// The devices and the default ones' levels, read now.
pub fn sound_snapshot() -> SoundSnapshot {
    let _com = enter_com();
    match enumerator() {
        Ok(enumerator) => SoundSnapshot {
            output: endpoint(&enumerator, eRender),
            input: endpoint(&enumerator, eCapture),
            outputs: active_devices(&enumerator, eRender),
            inputs: active_devices(&enumerator, eCapture),
        },
        Err(error) => {
            log::warn!("Cannot list the sound devices: {error}");
            SoundSnapshot::default()
        }
    }
}

/// Only the default devices' levels: what a volume change needs re-read.
pub fn sound_levels() -> (Option<AudioEndpoint>, Option<AudioEndpoint>) {
    let _com = enter_com();
    match enumerator() {
        Ok(enumerator) => (endpoint(&enumerator, eRender), endpoint(&enumerator, eCapture)),
        Err(error) => {
            log::warn!("Cannot read the sound levels: {error}");
            (None, None)
        }
    }
}

fn default_endpoint_volume(flow: AudioFlow) -> Result<IAudioEndpointVolume, String> {
    let enumerator = enumerator()?;
    let device = default_device(&enumerator, data_flow(flow)).ok_or("No sound device of that kind is active")?;
    endpoint_volume(&device)
}

/// The default output's (or input's) level, 0 to 1.
pub fn set_endpoint_volume(flow: AudioFlow, volume: f32) -> Result<(), String> {
    let _com = enter_com();
    let control = default_endpoint_volume(flow)?;
    // SAFETY: sets the level of a live endpoint; no event context.
    unsafe { control.SetMasterVolumeLevelScalar(volume.clamp(0.0, 1.0), std::ptr::null()) }.map_err(describe)
}

pub fn set_endpoint_mute(flow: AudioFlow, muted: bool) -> Result<(), String> {
    let _com = enter_com();
    let control = default_endpoint_volume(flow)?;
    // SAFETY: mutes a live endpoint; no event context.
    unsafe { control.SetMute(muted, std::ptr::null()) }.map_err(describe)
}

/// `IPolicyConfig`: the interface Windows' own sound settings use to change
/// the default device. Undocumented but stable since Windows 7 (the same
/// identifiers on Windows 10 and 11); only one method of it is needed.
const POLICY_CONFIG_CLIENT: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);
const IPOLICY_CONFIG: GUID = GUID::from_u128(0xf8679f50_850a_41cf_9c72_430f290290c8);
/// Position of `SetDefaultEndpoint` in its vtable: IUnknown's three methods,
/// eight format and period methods, then Get/SetPropertyValue.
const SET_DEFAULT_ENDPOINT_SLOT: usize = 13;

type SetDefaultEndpointFn = unsafe extern "system" fn(*mut core::ffi::c_void, PCWSTR, ERole) -> HRESULT;

/// Makes a device the default one for its direction, for apps and media alike.
pub fn set_default_audio_device(id: &str) -> Result<(), String> {
    let _com = enter_com();
    let id = wide(id);
    // SAFETY: creates Windows' policy object and calls one method of its
    // vtable with a valid, null-terminated id; the queried reference is owned
    // (and released) by the `IUnknown` it is wrapped in.
    unsafe {
        let unknown: windows::core::IUnknown =
            CoCreateInstance(&POLICY_CONFIG_CLIENT, None, CLSCTX_ALL).map_err(describe)?;
        let mut raw = std::ptr::null_mut();
        unknown.query(&IPOLICY_CONFIG, &mut raw).ok().map_err(describe)?;
        let policy = windows::core::IUnknown::from_raw(raw);
        let vtable = *(policy.as_raw() as *const *const *const core::ffi::c_void);
        let set_default: SetDefaultEndpointFn = std::mem::transmute(*vtable.add(SET_DEFAULT_ENDPOINT_SLOT));
        for role in [eConsole, eMultimedia] {
            set_default(policy.as_raw(), PCWSTR(id.as_ptr()), role).ok().map_err(describe)?;
        }
    }
    Ok(())
}

/// An executable's own name ("Spotify", "Google Chrome"), from its version
/// resource; cached, since the mixer asks again on every read.
fn file_description(path: &str) -> Option<String> {
    static CACHE: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let mut cache = cache.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    cache.entry(path.to_string()).or_insert_with(|| read_file_description(path)).clone()
}

fn read_file_description(path: &str) -> Option<String> {
    let path = wide(path);
    // SAFETY: the buffer is sized by the API and outlives every pointer read
    // from it; the translation entry is two u16 values, checked by length.
    unsafe {
        let size = GetFileVersionInfoSizeW(PCWSTR(path.as_ptr()), None);
        if size == 0 {
            return None;
        }
        let mut data = vec![0u8; size as usize];
        GetFileVersionInfoW(PCWSTR(path.as_ptr()), None, size, data.as_mut_ptr().cast()).ok()?;
        let mut pointer = std::ptr::null_mut();
        let mut length = 0u32;
        let query = wide("\\VarFileInfo\\Translation");
        let found = VerQueryValueW(data.as_ptr().cast(), PCWSTR(query.as_ptr()), &mut pointer, &mut length);
        if !found.as_bool() || length < 4 {
            return None;
        }
        let translation = pointer as *const u16;
        let (language, code_page) = (*translation, *translation.add(1));
        let key = wide(&format!("\\StringFileInfo\\{language:04x}{code_page:04x}\\FileDescription"));
        let found = VerQueryValueW(data.as_ptr().cast(), PCWSTR(key.as_ptr()), &mut pointer, &mut length);
        if !found.as_bool() || length == 0 {
            return None;
        }
        let text = std::slice::from_raw_parts(pointer as *const u16, length as usize);
        let text = String::from_utf16_lossy(text).trim_end_matches('\0').trim().to_string();
        (!text.is_empty()).then_some(text)
    }
}

/// "C:\\Apps\\discord.exe" → "Discord".
fn name_from_path(path: &str) -> String {
    let file = path.rsplit(['\\', '/']).next().unwrap_or(path);
    let stem = if file.to_lowercase().ends_with(".exe") { &file[..file.len() - 4] } else { file };
    let mut letters = stem.chars();
    letters.next().map(|first| first.to_uppercase().chain(letters).collect()).unwrap_or_default()
}

/// What a session of the mixer says about itself and its app.
#[derive(Debug, Clone, PartialEq)]
struct SessionInfo {
    app_id: String,
    executable: Option<String>,
    display_name: String,
    system: bool,
    level: f32,
    muted: bool,
    playing: bool,
}

/// A session and the control that changes its level.
struct Session {
    info: SessionInfo,
    volume: ISimpleAudioVolume,
}

fn read_session(control: IAudioSessionControl2) -> Option<Session> {
    // SAFETY: plain reads of a live session; strings are copied out.
    unsafe {
        let state = control.GetState().ok()?;
        if state == AudioSessionStateExpired {
            return None;
        }
        let volume: ISimpleAudioVolume = control.cast().ok()?;
        let system = control.IsSystemSoundsSession() == S_OK;
        let process = control.GetProcessId().unwrap_or(0);
        let executable = if system { None } else { process_image_path(process) };
        let app_id = match (&executable, system) {
            (_, true) => SYSTEM_SOUNDS_ID.to_string(),
            (Some(path), false) => path.to_lowercase(),
            (None, false) => format!("process:{process}"),
        };
        let display_name = control.GetDisplayName().ok().map(take_com_string).unwrap_or_default();
        let info = SessionInfo {
            app_id,
            executable,
            // "@%SystemRoot%\..." names point into resources: not readable as is.
            display_name: if display_name.starts_with('@') { String::new() } else { display_name },
            system,
            level: volume.GetMasterVolume().unwrap_or(1.0),
            muted: volume.GetMute().map(|muted| muted.as_bool()).unwrap_or(false),
            playing: state == AudioSessionStateActive,
        };
        Some(Session { info, volume })
    }
}

fn default_output_sessions() -> Vec<Session> {
    let Some(device) = enumerator().ok().and_then(|enumerator| default_device(&enumerator, eRender)) else {
        return Vec::new();
    };
    // SAFETY: standard session interfaces of a live device, released when dropped.
    unsafe {
        let Ok(manager) = device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else {
            return Vec::new();
        };
        let Ok(sessions) = manager.GetSessionEnumerator() else {
            return Vec::new();
        };
        let count = sessions.GetCount().unwrap_or(0);
        (0..count)
            .filter_map(|index| sessions.GetSession(index).ok())
            .filter_map(|control| control.cast::<IAudioSessionControl2>().ok())
            .filter_map(read_session)
            .collect()
    }
}

/// Merges an app's sessions (a browser opens several) into one mixer entry.
/// `describe_file` names an executable (its version resource).
fn group_sessions(sessions: &[SessionInfo], describe_file: impl Fn(&str) -> Option<String>) -> Vec<AppAudio> {
    let mut apps: Vec<AppAudio> = Vec::new();
    for session in sessions {
        if let Some(app) = apps.iter_mut().find(|app| app.id == session.app_id) {
            app.volume = app.volume.max(session.level.clamp(0.0, 1.0));
            app.muted &= session.muted;
            app.playing |= session.playing;
            continue;
        }
        let name = if session.system {
            String::new()
        } else if !session.display_name.is_empty() {
            session.display_name.clone()
        } else {
            session
                .executable
                .as_deref()
                .map(|path| describe_file(path).unwrap_or_else(|| name_from_path(path)))
                .unwrap_or_default()
        };
        apps.push(AppAudio {
            id: session.app_id.clone(),
            name,
            executable: session.executable.clone(),
            system: session.system,
            volume: session.level.clamp(0.0, 1.0),
            muted: session.muted,
            playing: session.playing,
        });
    }
    // System sounds last; the others by name, so rows do not jump around.
    apps.sort_by(|left, right| {
        left.system.cmp(&right.system).then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
    });
    apps
}

/// The apps in the default output's mixer.
pub fn audio_apps() -> Vec<AppAudio> {
    let _com = enter_com();
    let sessions: Vec<SessionInfo> = default_output_sessions().into_iter().map(|session| session.info).collect();
    group_sessions(&sessions, file_description)
}

fn for_app_sessions(id: &str, apply: impl Fn(&ISimpleAudioVolume) -> windows::core::Result<()>) -> Result<(), String> {
    let _com = enter_com();
    let sessions = default_output_sessions();
    let mut found = false;
    for session in sessions.iter().filter(|session| session.info.app_id == id) {
        found = true;
        apply(&session.volume).map_err(describe)?;
    }
    if found {
        Ok(())
    } else {
        Err(format!("No sound session for {id}"))
    }
}

pub fn set_app_volume(id: &str, volume: f32) -> Result<(), String> {
    let level = volume.clamp(0.0, 1.0);
    // SAFETY: sets the level of live sessions; no event context.
    for_app_sessions(id, |session| unsafe { session.SetMasterVolume(level, std::ptr::null()) })
}

pub fn set_app_mute(id: &str, muted: bool) -> Result<(), String> {
    // SAFETY: mutes live sessions; no event context.
    for_app_sessions(id, |session| unsafe { session.SetMute(muted, std::ptr::null()) })
}

/// What the monitor thread is told by Windows' callbacks.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Signal {
    /// A device came, went, or became the default: callbacks move with it.
    Devices,
    /// A default device's volume or mute changed.
    Level,
}

#[implement(IMMNotificationClient)]
struct DeviceWatcher {
    signals: Sender<Signal>,
}

impl IMMNotificationClient_Impl for DeviceWatcher_Impl {
    fn OnDeviceStateChanged(&self, _device: &PCWSTR, _state: DEVICE_STATE) -> windows::core::Result<()> {
        let _ = self.signals.send(Signal::Devices);
        Ok(())
    }

    fn OnDeviceAdded(&self, _device: &PCWSTR) -> windows::core::Result<()> {
        let _ = self.signals.send(Signal::Devices);
        Ok(())
    }

    fn OnDeviceRemoved(&self, _device: &PCWSTR) -> windows::core::Result<()> {
        let _ = self.signals.send(Signal::Devices);
        Ok(())
    }

    fn OnDefaultDeviceChanged(&self, _flow: EDataFlow, role: ERole, _device: &PCWSTR) -> windows::core::Result<()> {
        // Windows sends one per role; the console one is the one shown.
        if role == eConsole {
            let _ = self.signals.send(Signal::Devices);
        }
        Ok(())
    }

    fn OnPropertyValueChanged(&self, _device: &PCWSTR, key: &PROPERTYKEY) -> windows::core::Result<()> {
        // A device renamed in Windows' settings; other properties change often and do not matter.
        if key.fmtid == DEVICE_FRIENDLY_NAME.fmtid && key.pid == DEVICE_FRIENDLY_NAME.pid {
            let _ = self.signals.send(Signal::Devices);
        }
        Ok(())
    }
}

#[implement(IAudioEndpointVolumeCallback)]
struct LevelWatcher {
    signals: Sender<Signal>,
}

impl IAudioEndpointVolumeCallback_Impl for LevelWatcher_Impl {
    fn OnNotify(&self, _data: *mut AUDIO_VOLUME_NOTIFICATION_DATA) -> windows::core::Result<()> {
        let _ = self.signals.send(Signal::Level);
        Ok(())
    }
}

/// A level callback registered on one default device.
struct LevelRegistration {
    volume: IAudioEndpointVolume,
    callback: IAudioEndpointVolumeCallback,
}

impl Drop for LevelRegistration {
    fn drop(&mut self) {
        // SAFETY: unregisters the callback registered in `watch_levels`.
        let _ = unsafe { self.volume.UnregisterControlChangeNotify(&self.callback) };
    }
}

fn watch_levels(enumerator: &IMMDeviceEnumerator, signals: &Sender<Signal>) -> Vec<LevelRegistration> {
    [eRender, eCapture]
        .into_iter()
        .filter_map(|flow| {
            let volume = endpoint_volume(&default_device(enumerator, flow)?).ok()?;
            let callback: IAudioEndpointVolumeCallback = LevelWatcher { signals: signals.clone() }.into();
            // SAFETY: the registration is undone when it is dropped.
            match unsafe { volume.RegisterControlChangeNotify(&callback) } {
                Ok(()) => Some(LevelRegistration { volume, callback }),
                Err(error) => {
                    log::warn!("Cannot follow the sound level: {}", describe(error));
                    None
                }
            }
        })
        .collect()
}

/// Waits for the end of a burst of signals; true when one of them was about devices.
fn settle(signals: &Receiver<Signal>, first: Signal) -> bool {
    let mut devices = first == Signal::Devices;
    loop {
        match signals.recv_timeout(SETTLE) {
            Ok(signal) => devices |= signal == Signal::Devices,
            Err(RecvTimeoutError::Timeout | RecvTimeoutError::Disconnected) => return devices,
        }
    }
}

/// Starts the monitor thread: `on_change` runs after every change of devices
/// or of the default devices' levels (a burst of them gives one call).
pub fn watch_sound(on_change: SoundChangeHandler) -> Result<(), String> {
    let (ready_sender, ready) = mpsc::channel::<Result<(), String>>();
    thread::Builder::new()
        .name("sound-monitor".into())
        .spawn(move || {
            // Windows calls back on its own threads: a multithreaded apartment.
            // SAFETY: balanced with CoUninitialize when the thread ends.
            let initialized = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok();
            run_monitor(&on_change, &ready_sender);
            if initialized {
                // SAFETY: balanced with the successful CoInitializeEx above.
                unsafe { CoUninitialize() };
            }
        })
        .map_err(|error| error.to_string())?;
    ready.recv().map_err(|error| error.to_string())?
}

fn run_monitor(on_change: &SoundChangeHandler, ready: &Sender<Result<(), String>>) {
    let (signals, received) = mpsc::channel::<Signal>();
    let enumerator = match enumerator() {
        Ok(enumerator) => enumerator,
        Err(error) => {
            let _ = ready.send(Err(error));
            return;
        }
    };
    let devices: IMMNotificationClient = DeviceWatcher { signals: signals.clone() }.into();
    // SAFETY: registered for the thread's (the app's) whole life.
    if let Err(error) = unsafe { enumerator.RegisterEndpointNotificationCallback(&devices) } {
        let _ = ready.send(Err(describe(error)));
        return;
    }
    let mut levels = watch_levels(&enumerator, &signals);
    let _ = ready.send(Ok(()));
    while let Ok(first) = received.recv() {
        if settle(&received, first) {
            // The default devices may have changed: follow the new ones.
            levels.clear();
            levels = watch_levels(&enumerator, &signals);
            on_change(SoundChange::Devices);
        } else {
            on_change(SoundChange::Levels);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn executable_names_read_like_names() {
        assert_eq!(name_from_path(r"C:\Apps\discord.exe"), "Discord");
        assert_eq!(name_from_path(r"C:\Apps\Spotify.EXE"), "Spotify");
        assert_eq!(name_from_path("vlc"), "Vlc");
    }

    fn session(app_id: &str, level: f32, muted: bool, playing: bool) -> SessionInfo {
        SessionInfo {
            app_id: app_id.to_string(),
            executable: (app_id != SYSTEM_SOUNDS_ID).then(|| app_id.to_string()),
            display_name: String::new(),
            system: app_id == SYSTEM_SOUNDS_ID,
            level,
            muted,
            playing,
        }
    }

    #[test]
    fn sessions_of_one_app_merge_into_one_entry() {
        let sessions = [
            session(r"c:\apps\browser.exe", 0.4, true, false),
            session(r"c:\apps\browser.exe", 0.8, false, true),
            session(SYSTEM_SOUNDS_ID, 1.0, false, false),
            session(r"c:\apps\aplayer.exe", 0.5, true, true),
        ];
        let apps = group_sessions(&sessions, |path| path.contains("browser").then(|| "Browser".to_string()));
        assert_eq!(apps.len(), 3);
        assert_eq!(apps[0].name, "Aplayer", "named from the file when it has no description");
        assert_eq!(apps[1].name, "Browser");
        assert_eq!(apps[1].volume, 0.8, "the loudest session");
        assert!(!apps[1].muted, "muted only when every session is");
        assert!(apps[1].playing);
        assert!(apps[2].system, "system sounds come last");
        assert!(apps[2].name.is_empty());
    }
}

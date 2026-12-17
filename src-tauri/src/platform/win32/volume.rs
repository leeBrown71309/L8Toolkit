//! The default speakers' master volume (Core Audio), for the dock's wheel.
//! Set directly, so Windows shows no flyout: the dock draws its own.

use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};

use super::com::enter_com;
use crate::platform::VolumeState;

fn describe(error: windows::core::Error) -> String {
    format!("Core Audio: {error}")
}

/// Runs `action` on the default output device's volume control.
fn with_endpoint_volume<T>(
    action: impl FnOnce(&IAudioEndpointVolume) -> windows::core::Result<T>,
) -> Result<T, String> {
    let _com = enter_com();
    // SAFETY: COM objects created and used on this thread only.
    unsafe {
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(describe)?;
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole).map_err(describe)?;
        let volume: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None).map_err(describe)?;
        action(&volume).map_err(describe)
    }
}

fn read(volume: &IAudioEndpointVolume) -> windows::core::Result<VolumeState> {
    // SAFETY: plain getters on a live endpoint volume.
    unsafe {
        Ok(VolumeState { level: volume.GetMasterVolumeLevelScalar()?, muted: volume.GetMute()?.as_bool() })
    }
}

pub fn master_volume() -> Result<VolumeState, String> {
    with_endpoint_volume(read)
}

/// Mutes, or unmutes, as the keyboard's mute key does.
pub fn toggle_master_mute() -> Result<VolumeState, String> {
    with_endpoint_volume(|volume| {
        let current = read(volume)?;
        // SAFETY: setter on a live endpoint volume; no event context.
        unsafe { volume.SetMute(!current.muted, std::ptr::null())? };
        read(volume)
    })
}

/// Moves the volume by `delta` (-1 to 1); raising it also unmutes, as the
/// keyboard's volume keys do.
pub fn change_master_volume(delta: f32) -> Result<VolumeState, String> {
    with_endpoint_volume(|volume| {
        let current = read(volume)?;
        let level = (current.level + delta).clamp(0.0, 1.0);
        // SAFETY: setters on a live endpoint volume; no event context.
        unsafe {
            volume.SetMasterVolumeLevelScalar(level, std::ptr::null())?;
            if delta > 0.0 && current.muted {
                volume.SetMute(false, std::ptr::null())?;
            }
        }
        read(volume)
    })
}

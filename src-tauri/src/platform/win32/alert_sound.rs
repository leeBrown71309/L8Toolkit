//! The short sound that goes with a notification, to catch the eye.

use windows::core::w;
use windows::Win32::Media::Audio::{PlaySoundW, SND_ALIAS, SND_ASYNC, SND_NODEFAULT};

/// Plays the user's own "Notification" sound from the Windows sound scheme
/// (so a muted scheme or the volume mixer silences it). Returns at once.
pub fn play_notification_sound() {
    // SAFETY: a static alias name; SND_ASYNC returns before the sound ends, and
    // SND_NODEFAULT keeps Windows from beeping if the alias has no sound.
    let played = unsafe { PlaySoundW(w!("Notification.Default"), None, SND_ALIAS | SND_ASYNC | SND_NODEFAULT) };
    if !played.as_bool() {
        log::debug!("The notification sound could not be played");
    }
}

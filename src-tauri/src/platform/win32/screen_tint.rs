//! L8's own night light: a warm tint over the whole screen, through the
//! documented Magnification API (the one Windows' color filters use).
//!
//! Windows' own night light cannot be switched by an app: its state lives in a
//! system service with no API, which ignores the registry. This tint is
//! independent of it, and lasts as long as the app runs.
//!
//! The magnifier runtime belongs to the thread that initialised it, so one
//! thread owns it and applies the tints sent to it.

use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Mutex;
use std::thread;

use windows::Win32::UI::Magnification::{MagInitialize, MagSetFullscreenColorEffect, MAGCOLOREFFECT};

/// What the owning thread is asked: a tint (or none), and where to answer.
type Request = (Option<f32>, Sender<Result<(), String>>);

static WORKER: Mutex<Option<Sender<Request>>> = Mutex::new(None);

/// How much green and blue the strongest tint keeps (red stays whole).
const MIN_GREEN: f32 = 0.62;
const MIN_BLUE: f32 = 0.28;
const MATRIX_SIZE: usize = 5;

/// The color matrix for a warmth from 0 (none) to 1 (strongest). The
/// magnifier multiplies a row vector [r g b a 1] by it, so the diagonal
/// scales each channel.
fn tint_matrix(warmth: f32) -> [f32; MATRIX_SIZE * MATRIX_SIZE] {
    let warmth = warmth.clamp(0.0, 1.0);
    let scales = [1.0, 1.0 - (1.0 - MIN_GREEN) * warmth, 1.0 - (1.0 - MIN_BLUE) * warmth, 1.0, 1.0];
    let mut matrix = [0.0; MATRIX_SIZE * MATRIX_SIZE];
    for (index, scale) in scales.iter().enumerate() {
        matrix[index * MATRIX_SIZE + index] = *scale;
    }
    matrix
}

fn apply(warmth: Option<f32>) -> Result<(), String> {
    let effect = MAGCOLOREFFECT { transform: tint_matrix(warmth.unwrap_or(0.0)) };
    // SAFETY: the effect is a local the call only reads.
    unsafe { MagSetFullscreenColorEffect(&effect) }
        .ok()
        .map_err(|error| format!("Cannot tint the screen: {}", error.message()))
}

fn run(requests: Receiver<Request>) {
    // SAFETY: initialises the magnifier for this thread, which keeps it.
    let ready = unsafe { MagInitialize() }.as_bool();
    for (warmth, answer) in requests {
        let outcome = if ready { apply(warmth) } else { Err("The magnifier is not available".to_string()) };
        // The caller may have given up waiting: nothing to report then.
        let _ = answer.send(outcome);
    }
}

fn worker() -> Result<Sender<Request>, String> {
    let mut guard = WORKER.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(sender) = guard.as_ref() {
        return Ok(sender.clone());
    }
    let (sender, receiver) = mpsc::channel();
    thread::Builder::new()
        .name("screen-tint".into())
        .spawn(move || run(receiver))
        .map_err(|error| format!("Cannot start the screen tint: {error}"))?;
    *guard = Some(sender.clone());
    Ok(sender)
}

/// Tints the screen warm (`Some` warmth from 0 to 1) or removes the tint.
pub fn set_screen_tint(warmth: Option<f32>) -> Result<(), String> {
    // Nothing to remove before the first tint: do not start the magnifier for it.
    if warmth.is_none() && WORKER.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).is_none() {
        return Ok(());
    }
    let (answer, outcome) = mpsc::channel();
    worker()?.send((warmth, answer)).map_err(|_| "The screen tint stopped".to_string())?;
    outcome.recv().map_err(|_| "The screen tint stopped".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_warmth_is_the_identity() {
        let matrix = tint_matrix(0.0);
        for row in 0..MATRIX_SIZE {
            for column in 0..MATRIX_SIZE {
                let expected = if row == column { 1.0 } else { 0.0 };
                assert_eq!(matrix[row * MATRIX_SIZE + column], expected);
            }
        }
    }

    #[test]
    fn warmth_keeps_red_and_cuts_blue_most() {
        let matrix = tint_matrix(1.0);
        let (red, green, blue) = (matrix[0], matrix[6], matrix[12]);
        assert_eq!(red, 1.0);
        assert!(blue < green && green < red);
        assert_eq!(tint_matrix(7.0), matrix, "warmth is clamped");
    }
}

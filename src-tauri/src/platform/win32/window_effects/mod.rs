//! The window effects' own thread: it waits for Windows to say that a window
//! is being dragged or minimised (or for the dock to ask), draws the effect,
//! and sleeps again. Nothing runs between two animations.
//!
//! Windows tells about a minimise once it is done: by then the window is
//! gone, and Windows' own animation already plays. So the effect gets ready
//! earlier, when the Minimise button is pressed (seen by a mouse hook, see
//! `presses`): the picture waits behind the window, and Windows' animation is
//! off for this one. A window minimised or restored in any other way keeps
//! Windows' animation.

mod foreign;
mod presses;
mod stage;

use std::cell::RefCell;
use std::collections::VecDeque;
use std::sync::mpsc::{self, Receiver, Sender};
use std::thread;
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{HWND, LPARAM, POINT, WPARAM};
use windows::Win32::Graphics::Dwm::DwmFlush;
use windows::Win32::System::Threading::{GetCurrentThreadId, INFINITE};
use windows::Win32::UI::Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK};
use windows::Win32::UI::WindowsAndMessaging::{
    DispatchMessageW, GetCursorPos, GetShellWindow, GetWindow, IsWindow, MsgWaitForMultipleObjects, PeekMessageW,
    PostThreadMessageW, WindowFromPoint, EVENT_SYSTEM_CAPTUREEND, EVENT_SYSTEM_CAPTURESTART, EVENT_SYSTEM_MINIMIZESTART,
    EVENT_SYSTEM_MOVESIZEEND, EVENT_SYSTEM_MOVESIZESTART, GW_HWNDPREV, HWND_TOP, MSG, OBJID_WINDOW, PM_NOREMOVE,
    PM_REMOVE, QS_ALLINPUT, WINEVENT_OUTOFCONTEXT, WM_APP, WM_QUIT,
};

pub use foreign::recover_windows;
use foreign::{Hidden, Quiet};
use presses::Presses;
use stage::Stage;

use super::app_windows::{activate_window, minimize_window};
use crate::window_effects::{genie, jelly, minimize_button, EffectOptions, EffectsHost, Frame, IconTarget};

/// Ready for a minimise that does not come, the effect is put away this long
/// after the button is released.
const ARMED_AFTER_RELEASE: Duration = Duration::from_millis(500);
/// However long the button is held, and whatever events get lost.
const ARMED_AT_MOST: Duration = Duration::from_secs(5);
/// A released window settles within this, or is made to.
const SETTLE_AT_MOST: Duration = Duration::from_millis(1500);
/// A window asked to restore takes its time (it may redraw everything).
const RESTORE_AT_MOST: Duration = Duration::from_millis(700);
/// A frame, when Windows does not give the pace (the screen is off).
const FALLBACK_FRAME: Duration = Duration::from_millis(16);
/// Windows still composes its previous images for this many frames.
const SETTLING_FRAMES: u32 = 2;
/// A change of size smaller than this is only rounding.
const SAME_SIZE: f32 = 2.0;
const STOP_TIMEOUT: Duration = Duration::from_millis(600);

enum Request {
    Minimize(isize),
    Restore(isize),
    Options(EffectOptions),
}

/// The effects, while at least one is on. They stop when it is dropped.
pub struct WindowEffects {
    thread_id: u32,
    requests: Sender<Request>,
    stopped: Receiver<()>,
}

impl WindowEffects {
    /// Draws a window once, out of sight, before saying it works.
    pub fn start(host: EffectsHost, options: EffectOptions) -> Result<Self, String> {
        let (ready, started) = mpsc::channel();
        let (requests, receiver) = mpsc::channel();
        let (stopping, stopped) = mpsc::channel();
        thread::Builder::new()
            .name("window-effects".into())
            .spawn(move || {
                // Dropped last, however this thread ends.
                let _stopping: Sender<()> = stopping;
                match Engine::new(host, options, receiver) {
                    Ok(mut engine) => {
                        // SAFETY: plain query.
                        let _ = ready.send(Ok(unsafe { GetCurrentThreadId() }));
                        engine.run();
                    }
                    Err(error) => {
                        let _ = ready.send(Err(error));
                    }
                }
            })
            .map_err(|error| format!("Cannot start the window effects: {error}"))?;
        let thread_id = started.recv().map_err(|_| "The window effects stopped unexpectedly".to_string())??;
        Ok(Self { thread_id, requests, stopped })
    }

    fn post(&self, message: u32) {
        // SAFETY: posts to our own thread's message queue.
        if let Err(error) = unsafe { PostThreadMessageW(self.thread_id, message, WPARAM(0), LPARAM(0)) } {
            log::warn!("Cannot reach the window effects: {error}");
        }
    }

    fn request(&self, request: Request) -> bool {
        let sent = self.requests.send(request).is_ok();
        self.post(WM_APP);
        sent
    }

    pub fn minimize(&self, window: isize) {
        if !self.request(Request::Minimize(window)) {
            minimize_window(window);
        }
    }

    pub fn restore(&self, window: isize) {
        if !self.request(Request::Restore(window)) {
            activate_window(window);
        }
    }

    pub fn set_options(&self, options: EffectOptions) {
        self.request(Request::Options(options));
    }
}

impl Drop for WindowEffects {
    fn drop(&mut self) {
        self.post(WM_QUIT);
        // With a limit: the thread may be waiting for the one that stops it.
        let _ = self.stopped.recv_timeout(STOP_TIMEOUT);
    }
}

thread_local! {
    /// What Windows told since the last look: (event, window).
    static EVENTS: RefCell<VecDeque<(u32, HWND)>> = const { RefCell::new(VecDeque::new()) };
}

unsafe extern "system" fn on_event(
    _hook: HWINEVENTHOOK,
    event: u32,
    hwnd: HWND,
    object: i32,
    _child: i32,
    _thread: u32,
    _time: u32,
) {
    if object == OBJID_WINDOW.0 && !hwnd.is_invalid() {
        EVENTS.with_borrow_mut(|events| events.push_back((event, hwnd)));
    }
}

/// Listens to a range of events, until dropped.
struct Listener(HWINEVENTHOOK);

impl Listener {
    fn new(first: u32, last: u32) -> Option<Self> {
        // SAFETY: the callback lives as long as the app; out of context, so it
        // runs on this thread and nothing is loaded into other apps.
        let hook = unsafe { SetWinEventHook(first, last, None, Some(on_event), 0, 0, WINEVENT_OUTOFCONTEXT) };
        if hook.is_invalid() {
            log::warn!("The window effects cannot follow the windows");
            return None;
        }
        Some(Self(hook))
    }
}

impl Drop for Listener {
    fn drop(&mut self) {
        // SAFETY: hooked on this thread, unhooked once.
        let _ = unsafe { UnhookWinEvent(self.0) };
    }
}

/// A window about to pour into its icon: its picture is on the stage, and
/// Windows' own animation is off for it.
struct Armed {
    window: HWND,
    frame: Frame,
    target: IconTarget,
    until: Instant,
    _quiet: Quiet,
}

struct Engine {
    stage: Stage,
    host: EffectsHost,
    options: EffectOptions,
    requests: Receiver<Request>,
    listeners: Vec<Listener>,
    /// Every press of the mouse, while the genie is on.
    presses: Option<Presses>,
    armed: Option<Armed>,
    quitting: bool,
}

fn to_hwnd(handle: isize) -> HWND {
    HWND(handle as *mut _)
}

fn pointer() -> POINT {
    let mut point = POINT::default();
    // SAFETY: writes into a local.
    let _ = unsafe { GetCursorPos(&mut point) };
    point
}

/// Waits until the next image of the screen is due.
fn wait_for_frame() {
    // SAFETY: no arguments; blocks until DWM composed.
    if unsafe { DwmFlush() }.is_err() {
        thread::sleep(FALLBACK_FRAME);
    }
}

fn same_size(a: Frame, b: Frame) -> bool {
    (a.width - b.width).abs() < SAME_SIZE && (a.height - b.height).abs() < SAME_SIZE
}

/// Where to insert the stage so that it is just above a window.
fn just_above(window: HWND) -> HWND {
    // SAFETY: read-only query.
    unsafe { GetWindow(window, GW_HWNDPREV) }.unwrap_or(HWND_TOP)
}

impl Engine {
    fn new(host: EffectsHost, options: EffectOptions, requests: Receiver<Request>) -> Result<Self, String> {
        // The queue must exist before anyone posts to it.
        // SAFETY: looks at this thread's own queue.
        let _ = unsafe { PeekMessageW(&mut MSG::default(), None, 0, 0, PM_NOREMOVE) };
        let mut stage = Stage::new()?;
        // The desktop is always there: everything an effect calls is called once on it.
        // SAFETY: read-only query.
        stage.load(unsafe { GetShellWindow() }, 1, 2)?;
        stage.draw(|u, v| (u * 100.0, v * 100.0))?;
        stage.clear();
        let mut engine = Self {
            stage,
            host,
            options,
            requests,
            listeners: Vec::new(),
            presses: None,
            armed: None,
            quitting: false,
        };
        engine.listen();
        Ok(engine)
    }

    /// Only to what the effects that are on need.
    fn listen(&mut self) {
        self.listeners.clear();
        if !self.options.genie {
            self.presses = None;
        } else {
            if self.presses.is_none() {
                // SAFETY: plain query.
                self.presses = Presses::start(unsafe { GetCurrentThreadId() })
                    .map_err(|error| log::warn!("The genie falls back on capture events: {error}"))
                    .ok();
            }
            // Fewer windows seen, but better than none.
            if self.presses.is_none() {
                self.listeners.extend(Listener::new(EVENT_SYSTEM_CAPTURESTART, EVENT_SYSTEM_CAPTUREEND));
            }
            self.listeners.extend(Listener::new(EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZESTART));
        }
        if self.options.wobble {
            self.listeners.extend(Listener::new(EVENT_SYSTEM_MOVESIZESTART, EVENT_SYSTEM_MOVESIZEEND));
        }
    }

    fn run(&mut self) {
        while !self.quitting {
            let wait = self.armed.as_ref().map_or(INFINITE, |armed| {
                armed.until.saturating_duration_since(Instant::now()).as_millis() as u32 + 1
            });
            // SAFETY: waits for this thread's own messages.
            unsafe { MsgWaitForMultipleObjects(None, false, wait, QS_ALLINPUT) };
            self.pump();
            while let Some((event, hwnd)) = EVENTS.with_borrow_mut(VecDeque::pop_front) {
                self.handle_event(event, hwnd);
            }
            while let Ok(request) = self.requests.try_recv() {
                self.handle_request(request);
            }
            if self.armed.as_ref().is_some_and(|armed| Instant::now() >= armed.until) {
                self.disarm();
            }
        }
        self.disarm();
        // Asked for while stopping: without the effect, but done.
        while let Ok(request) = self.requests.try_recv() {
            match request {
                Request::Minimize(window) => minimize_window(window),
                Request::Restore(window) => activate_window(window),
                Request::Options(_) => {}
            }
        }
    }

    /// Takes in what Windows has to say, without waiting.
    fn pump(&mut self) {
        let mut message = MSG::default();
        // SAFETY: this thread's own queue.
        while unsafe { PeekMessageW(&mut message, None, 0, 0, PM_REMOVE) }.as_bool() {
            match message.message {
                WM_QUIT => self.quitting = true,
                // Told by the mouse hook: queued with Windows' own events.
                presses::PRESSED => {
                    let point = presses::point_of(message.wParam, message.lParam);
                    // SAFETY: read-only query.
                    let under = unsafe { WindowFromPoint(point) };
                    if !under.is_invalid() {
                        EVENTS.with_borrow_mut(|events| {
                            events.push_back((EVENT_SYSTEM_CAPTURESTART, foreign::root_of(under)))
                        });
                    }
                    continue;
                }
                presses::RELEASED => {
                    EVENTS.with_borrow_mut(|events| {
                        events.push_back((EVENT_SYSTEM_CAPTUREEND, HWND::default()))
                    });
                    continue;
                }
                _ => {}
            }
            // SAFETY: the message just taken; events come through here.
            unsafe { DispatchMessageW(&message) };
        }
    }

    fn handle_event(&mut self, event: u32, hwnd: HWND) {
        match event {
            EVENT_SYSTEM_CAPTURESTART => self.arm(foreign::root_of(hwnd)),
            EVENT_SYSTEM_CAPTUREEND => {
                if let Some(armed) = self.armed.as_mut() {
                    armed.until = armed.until.min(Instant::now() + ARMED_AFTER_RELEASE);
                }
            }
            EVENT_SYSTEM_MINIMIZESTART => {
                if let Some(armed) = self.armed.take_if(|armed| armed.window == hwnd) {
                    self.pour_in(armed);
                }
            }
            EVENT_SYSTEM_MOVESIZESTART => self.wobble(hwnd),
            _ => {}
        }
    }

    fn handle_request(&mut self, request: Request) {
        self.disarm();
        match request {
            Request::Options(options) => {
                self.options = options;
                self.listen();
            }
            Request::Minimize(window) => {
                let hwnd = to_hwnd(window);
                let armed = self.options.genie.then(|| self.prepare(hwnd)).flatten();
                let Some(armed) = armed else {
                    return minimize_window(window);
                };
                // The picture covers the window before it goes. Under the dock, not
                // just above the window: Windows sometimes refuses that place
                // (access denied), depending on whose window is next.
                self.stage.show_under(to_hwnd(armed.target.dock));
                wait_for_frame();
                minimize_window(window);
                self.pour_in(armed);
            }
            Request::Restore(window) => {
                if !(self.options.genie && self.restore(to_hwnd(window))) {
                    activate_window(window);
                }
            }
        }
    }

    /// A mouse press somewhere: if it is on a Minimise button, gets ready.
    fn arm(&mut self, hwnd: HWND) {
        if self.armed.as_ref().is_some_and(|armed| armed.window == hwnd) {
            return;
        }
        self.disarm();
        if !(self.host.owns)(hwnd.0 as isize) || !foreign::is_animatable(hwnd) || foreign::is_minimized(hwnd) {
            return;
        }
        let Some(frame) = foreign::visible_frame(hwnd) else { return };
        let point = pointer();
        let at = (point.x as f32, point.y as f32);
        let scale = foreign::scale_of(hwnd);
        if !minimize_button::may_be_pressed(at, frame, scale) {
            return;
        }
        let area = foreign::area_at(hwnd, point);
        if !minimize_button::is_pressed(area, at, frame, scale) {
            return;
        }
        if let Some(armed) = self.prepare(hwnd) {
            // Behind the window, which hides it until it goes.
            self.stage.show_under(hwnd);
            self.armed = Some(armed);
        }
    }

    fn disarm(&mut self) {
        if self.armed.take().is_some() {
            self.stage.clear();
        }
    }

    /// The picture of a window, exactly over it, not shown yet.
    fn prepare(&mut self, hwnd: HWND) -> Option<Armed> {
        if !(self.host.owns)(hwnd.0 as isize)
            || (self.host.paused)()
            || !foreign::is_animatable(hwnd)
            || foreign::is_minimized(hwnd)
        {
            return None;
        }
        let target = (self.host.icon_of)(hwnd.0 as isize)?;
        let frame = foreign::visible_frame(hwnd)?;
        let quiet = Quiet::new(hwnd)?;
        self.stage.cover_screens();
        let drawn = self
            .stage
            .load(hwnd, 1, genie::ROWS)
            .and_then(|_| self.stage.draw(|u, v| genie::point(u, v, 0.0, frame, target.neck)));
        if let Err(error) = drawn {
            log::debug!("No genie for this window: {error}");
            self.stage.clear();
            return None;
        }
        Some(Armed { window: hwnd, frame, target, until: Instant::now() + ARMED_AT_MOST, _quiet: quiet })
    }

    /// The window is gone: its picture goes into the icon, under the dock.
    fn pour_in(&mut self, armed: Armed) {
        self.stage.show_under(to_hwnd(armed.target.dock));
        self.pour(&armed, false);
        self.stage.clear();
    }

    /// Plays the genie: into the icon, or out of it.
    fn pour(&mut self, armed: &Armed, out: bool) {
        let started = Instant::now();
        let length = self.options.genie_duration.as_secs_f32().max(0.05);
        let mut images = 0;
        loop {
            let progress = (started.elapsed().as_secs_f32() / length).min(1.0);
            let poured = if out { 1.0 - progress } else { progress };
            let drawn = self.stage.draw(|u, v| genie::point(u, v, poured, armed.frame, armed.target.neck));
            images += 1;
            self.pump();
            if progress >= 1.0 || self.quitting || drawn.is_err() {
                log::debug!("Genie at {:?}: {images} images in {:?}", armed.target.neck, started.elapsed());
                return;
            }
            wait_for_frame();
        }
    }

    /// Brings a window back out of its icon. It is restored first, invisible:
    /// the picture is live, and would show it being resized. Then its picture
    /// comes out, and the window appears in its place. False: nothing was done.
    fn restore(&mut self, hwnd: HWND) -> bool {
        if !(self.host.owns)(hwnd.0 as isize)
            || (self.host.paused)()
            || !foreign::is_minimized(hwnd)
            || !foreign::is_animatable(hwnd)
        {
            return false;
        }
        let Some(target) = (self.host.icon_of)(hwnd.0 as isize) else { return false };
        let Some(quiet) = Quiet::new(hwnd) else { return false };
        let Some(hidden) = Hidden::hide(hwnd) else { return false };
        activate_window(hwnd.0 as isize);
        let asked = Instant::now();
        while foreign::is_minimized(hwnd) && asked.elapsed() < RESTORE_AT_MOST {
            wait_for_frame();
        }
        (0..SETTLING_FRAMES).for_each(|_| wait_for_frame());
        // From here on the window is back, whatever happens to its picture.
        let Some(frame) = foreign::visible_frame(hwnd).filter(|_| !foreign::is_minimized(hwnd)) else { return true };
        self.stage.cover_screens();
        let drawn = self
            .stage
            .load(hwnd, 1, genie::ROWS)
            .and_then(|_| self.stage.draw(|u, v| genie::point(u, v, 1.0, frame, target.neck)));
        if let Err(error) = drawn {
            log::debug!("No genie for this window: {error}");
            self.stage.clear();
            return true;
        }
        self.stage.show_under(to_hwnd(target.dock));
        self.pour(&Armed { window: hwnd, frame, target, until: Instant::now(), _quiet: quiet }, true);
        self.swap_back(hidden);
        true
    }

    /// The window first, then its picture goes: never neither.
    fn swap_back(&mut self, hidden: Hidden) {
        drop(hidden);
        (0..SETTLING_FRAMES).for_each(|_| wait_for_frame());
        self.stage.clear();
    }

    /// A window is being dragged: its picture wobbles in its place until the
    /// user lets go and it has settled.
    fn wobble(&mut self, hwnd: HWND) {
        let owned = (self.host.owns)(hwnd.0 as isize);
        if !owned || (self.host.paused)() || !foreign::is_animatable(hwnd) || foreign::is_minimized(hwnd) {
            return;
        }
        let hand = pointer();
        if foreign::is_on_edge(hwnd, hand) {
            return;
        }
        let Some(mut frame) = foreign::visible_frame(hwnd) else { return };
        let mut jelly = jelly::Jelly::new(frame, (hand.x as f32, hand.y as f32));
        self.disarm();
        if let Err(error) = self.show_wobble(hwnd, &jelly) {
            log::debug!("No wobble for this window: {error}");
            return self.stage.clear();
        }
        wait_for_frame();
        let Some(hidden) = Hidden::hide(hwnd) else {
            return self.stage.clear();
        };

        let started = Instant::now();
        let mut images = 0;
        let mut last = started;
        let mut released: Option<Instant> = None;
        while !self.quitting {
            self.pump();
            follow_hand(hwnd, frame, &mut jelly, &mut released);
            // SAFETY: read-only query.
            let gone = !unsafe { IsWindow(Some(hwnd)) }.as_bool() || foreign::is_minimized(hwnd);
            let Some(now) = foreign::visible_frame(hwnd).filter(|_| !gone) else { break };
            if !same_size(now, frame) {
                // Let go against an edge, Windows snapped it: it is in place already.
                if released.is_some() {
                    break;
                }
                // Pulled off the top edge, or onto a screen with another scale.
                jelly.reshape(frame, now);
                if self.show_wobble(hwnd, &jelly).is_err() {
                    break;
                }
            }
            frame = now;
            jelly.advance(frame, last.elapsed().as_secs_f32());
            last = Instant::now();
            let settled = released.is_some_and(|at| jelly.is_calm(frame) || at.elapsed() > SETTLE_AT_MOST);
            if settled || self.stage.draw(|u, v| jelly.point(u, v)).is_err() {
                break;
            }
            images += 1;
            wait_for_frame();
        }
        log::debug!("Wobble: {images} images in {:?}", started.elapsed());
        self.swap_back(hidden);
    }

    fn show_wobble(&mut self, hwnd: HWND, jelly: &jelly::Jelly) -> Result<(), String> {
        self.stage.cover_screens();
        self.stage.load(hwnd, jelly::CELLS, jelly::CELLS)?;
        self.stage.draw(|u, v| jelly.point(u, v))?;
        self.stage.show_under(just_above(hwnd));
        Ok(())
    }
}

/// Let go, or taken again before it settled. Other events wait their turn.
fn follow_hand(hwnd: HWND, frame: Frame, jelly: &mut jelly::Jelly, released: &mut Option<Instant>) {
    EVENTS.with_borrow_mut(|events| {
        events.retain(|&(event, window)| {
            if window != hwnd {
                return true;
            }
            match event {
                EVENT_SYSTEM_MOVESIZEEND => *released = Some(Instant::now()),
                EVENT_SYSTEM_MOVESIZESTART => {
                    *released = None;
                    let hand = pointer();
                    jelly.hold(frame, (hand.x as f32, hand.y as f32));
                }
                _ => return true,
            }
            false
        });
    });
}

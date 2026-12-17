//! How busy the PC is, for the monitoring widgets. Read when a page asks, and
//! pages only ask while such a widget is on screen: nothing runs otherwise.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;

use crate::platform::{self, GpuMeter, MemoryUsage, NetworkTotals, ProcessorTimes};

/// Several screens ask at about the same time: they share one reading.
const SHARED_FOR: Duration = Duration::from_millis(900);
/// The first reading needs two measures, this far apart.
const FIRST_GAP: Duration = Duration::from_millis(250);
/// After such a pause, a rate over the whole pause would say nothing of now.
const STALE_AFTER: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Vitals {
    /// Share of the processor in use, 0 to 100.
    pub cpu: f32,
    pub memory: Option<MemoryUsage>,
    /// None where Windows does not count it.
    pub gpu: Option<f32>,
    pub network: NetworkRate,
    pub uptime_minutes: u64,
}

/// Bytes per second.
#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkRate {
    pub down: f64,
    pub up: f64,
}

/// What Windows counted at a moment.
#[derive(Clone, Copy)]
struct Counters {
    at: Instant,
    processor: Option<ProcessorTimes>,
    network: Option<NetworkTotals>,
}

impl Counters {
    fn read() -> Self {
        Self { at: Instant::now(), processor: platform::processor_times(), network: platform::network_totals() }
    }
}

#[derive(Default)]
struct Meter {
    counters: Option<Counters>,
    latest: Option<Vitals>,
    /// None: not opened yet. Some(None): this PC has no such counters.
    gpu: Option<Option<GpuMeter>>,
}

#[derive(Default)]
pub struct VitalsMeter(Mutex<Meter>);

impl VitalsMeter {
    /// Blocking: the first reading waits a little.
    pub fn read(&self) -> Vitals {
        let mut meter = self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let recent = meter.counters.filter(|counters| counters.at.elapsed() < STALE_AFTER);
        if let (Some(counters), Some(latest)) = (recent, meter.latest) {
            if counters.at.elapsed() < SHARED_FOR {
                return latest;
            }
        }
        let gpu = meter.gpu.get_or_insert_with(GpuMeter::open);
        let before = recent.unwrap_or_else(|| {
            // Its own first reading, also thrown away.
            let _ = gpu.as_ref().map(GpuMeter::read);
            let counters = Counters::read();
            std::thread::sleep(FIRST_GAP);
            counters
        });
        let gpu_load = gpu.as_ref().and_then(GpuMeter::read);
        let now = Counters::read();
        let vitals = Vitals {
            cpu: processor_load(before.processor, now.processor),
            memory: platform::memory_usage(),
            gpu: gpu_load,
            network: network_rate(before.network, now.network, now.at.duration_since(before.at)),
            uptime_minutes: platform::uptime_ms() / 60_000,
        };
        meter.counters = Some(now);
        meter.latest = Some(vitals);
        vitals
    }
}

fn processor_load(before: Option<ProcessorTimes>, now: Option<ProcessorTimes>) -> f32 {
    let (Some(before), Some(now)) = (before, now) else {
        return 0.0;
    };
    let total = now.total.saturating_sub(before.total);
    if total == 0 {
        return 0.0;
    }
    let idle = now.idle.saturating_sub(before.idle).min(total);
    ((total - idle) as f64 / total as f64 * 100.0) as f32
}

fn network_rate(before: Option<NetworkTotals>, now: Option<NetworkTotals>, elapsed: Duration) -> NetworkRate {
    let (Some(before), Some(now)) = (before, now) else {
        return NetworkRate::default();
    };
    let seconds = elapsed.as_secs_f64().max(0.001);
    // An adapter unplugged meanwhile takes its total with it: no traffic rather than a negative one.
    NetworkRate {
        down: now.received.saturating_sub(before.received) as f64 / seconds,
        up: now.sent.saturating_sub(before.sent) as f64 / seconds,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_processor_load_is_what_is_not_idle() {
        let before = ProcessorTimes { idle: 100, total: 200 };
        let now = ProcessorTimes { idle: 175, total: 300 };
        assert_eq!(processor_load(Some(before), Some(now)), 25.0);
        assert_eq!(processor_load(Some(now), Some(now)), 0.0, "no time went by");
        assert_eq!(processor_load(None, Some(now)), 0.0);
    }

    #[test]
    fn the_network_rate_is_per_second_and_never_negative() {
        let before = NetworkTotals { received: 1_000, sent: 5_000 };
        let now = NetworkTotals { received: 5_000, sent: 4_000 };
        let rate = network_rate(Some(before), Some(now), Duration::from_secs(2));
        assert_eq!(rate, NetworkRate { down: 2_000.0, up: 0.0 });
    }

    #[cfg(windows)]
    #[test]
    fn a_reading_is_shared_for_a_moment() {
        let meter = VitalsMeter::default();
        let first = meter.read();
        assert!((0.0..=100.0).contains(&first.cpu));
        assert!(first.memory.is_some_and(|memory| memory.used <= memory.total));
        assert_eq!(meter.read(), first);
    }
}

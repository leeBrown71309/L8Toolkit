//! How busy the PC is: processor, memory, graphics card, network, drives.
//! Counters are read as Windows gives them; what they mean over time is worked
//! out in `desktop::vitals`.

use std::collections::HashMap;

use windows::core::{w, HSTRING};
use windows::Win32::Foundation::{ERROR_SUCCESS, FILETIME};
use windows::Win32::NetworkManagement::IpHelper::{FreeMibTable, GetIfTable2, MIB_IF_ROW2, MIB_IF_TABLE2};
use windows::Win32::NetworkManagement::Ndis::IfOperStatusUp;
use windows::Win32::Storage::FileSystem::{
    GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW,
};
use windows::Win32::System::Performance::{
    PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW, PdhOpenQueryW,
    PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY, PDH_MORE_DATA,
};
use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
use windows::Win32::System::Threading::GetSystemTimes;

use crate::platform::{DriveUsage, MemoryUsage, NetworkTotals, ProcessorTimes};

/// `GetDriveTypeW`: a USB stick or a memory card.
const DRIVE_REMOVABLE: u32 = 2;
const DRIVE_FIXED: u32 = 3;
/// `InterfaceAndOperStatusFlags`: a real adapter, not a filter or a tunnel
/// that would count the same bytes twice.
const HARDWARE_INTERFACE: u8 = 1;

fn ticks(time: FILETIME) -> u64 {
    u64::from(time.dwHighDateTime) << 32 | u64::from(time.dwLowDateTime)
}

/// Time every core spent since Windows started.
pub fn processor_times() -> Option<ProcessorTimes> {
    let (mut idle, mut kernel, mut user) = (FILETIME::default(), FILETIME::default(), FILETIME::default());
    // SAFETY: writes the three local structs.
    unsafe { GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)) }.ok()?;
    // Windows counts the idle time in the kernel's.
    Some(ProcessorTimes { idle: ticks(idle), total: ticks(kernel) + ticks(user) })
}

pub fn memory_usage() -> Option<MemoryUsage> {
    let mut status = MEMORYSTATUSEX { dwLength: size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
    // SAFETY: fills the local struct, whose size is set as required.
    unsafe { GlobalMemoryStatusEx(&mut status) }.ok()?;
    Some(MemoryUsage { used: status.ullTotalPhys.saturating_sub(status.ullAvailPhys), total: status.ullTotalPhys })
}

/// Bytes through the PC's network adapters since they came up.
pub fn network_totals() -> Option<NetworkTotals> {
    let mut table: *mut MIB_IF_TABLE2 = std::ptr::null_mut();
    // SAFETY: the table is allocated by the API, only read, then freed.
    unsafe {
        if GetIfTable2(&mut table) != ERROR_SUCCESS || table.is_null() {
            return None;
        }
        let first = std::ptr::addr_of!((*table).Table).cast::<MIB_IF_ROW2>();
        let rows = std::slice::from_raw_parts(first, (*table).NumEntries as usize);
        let totals = rows
            .iter()
            .filter(|row| row.OperStatus == IfOperStatusUp)
            .filter(|row| row.InterfaceAndOperStatusFlags._bitfield & HARDWARE_INTERFACE != 0)
            .fold(NetworkTotals::default(), |sum, row| NetworkTotals {
                received: sum.received + row.InOctets,
                sent: sum.sent + row.OutOctets,
            });
        FreeMibTable(table.cast());
        Some(totals)
    }
}

/// The drives that can be filled: internal ones, sticks and cards. Network
/// drives are left out, an unreachable one would block for seconds.
pub fn drives() -> Vec<DriveUsage> {
    // SAFETY: no arguments.
    let present = unsafe { GetLogicalDrives() };
    let system = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".to_string());
    (0..26u8)
        .filter(|index| present & (1 << index) != 0)
        .filter_map(|index| {
            let letter = format!("{}:", char::from(b'A' + index));
            let root = HSTRING::from(format!("{letter}\\"));
            // SAFETY: a null-terminated root that outlives the call.
            let kind = unsafe { GetDriveTypeW(&root) };
            if kind != DRIVE_FIXED && kind != DRIVE_REMOVABLE {
                return None;
            }
            let (mut free, mut total) = (0u64, 0u64);
            // SAFETY: writes two local integers. Fails on an empty card reader.
            unsafe { GetDiskFreeSpaceExW(&root, None, Some(&mut total), Some(&mut free)) }.ok()?;
            if total == 0 {
                return None;
            }
            let mut name = [0u16; 64];
            // SAFETY: writes at most the local buffer. A drive without a name is fine.
            let named = unsafe { GetVolumeInformationW(&root, Some(&mut name), None, None, None, None) }.is_ok();
            let end = name.iter().position(|&unit| unit == 0).unwrap_or(0);
            let label = if named { String::from_utf16_lossy(&name[..end]) } else { String::new() };
            let is_system = letter.eq_ignore_ascii_case(&system);
            Some(DriveUsage { letter, label, free, total, system: is_system })
        })
        .collect()
}

/// The graphics cards' engines, through Windows' performance counters (what
/// the Task Manager shows). Kept open: a rate needs two readings.
pub struct GpuMeter {
    query: PDH_HQUERY,
    counter: PDH_HCOUNTER,
}

// SAFETY: PDH handles are not tied to a thread, and the meter is behind a lock.
unsafe impl Send for GpuMeter {}

impl GpuMeter {
    pub fn open() -> Option<Self> {
        let mut query = PDH_HQUERY::default();
        // SAFETY: writes the two handles; the query is closed on drop.
        unsafe {
            if PdhOpenQueryW(None, 0, &mut query) != ERROR_SUCCESS.0 {
                return None;
            }
            let mut meter = Self { query, counter: PDH_HCOUNTER::default() };
            let path = w!("\\GPU Engine(*)\\Utilization Percentage");
            if PdhAddEnglishCounterW(query, path, 0, &mut meter.counter) != ERROR_SUCCESS.0 {
                return None;
            }
            PdhCollectQueryData(query);
            Some(meter)
        }
    }

    /// Load of the busiest engine since the last reading, 0 to 100.
    pub fn read(&self) -> Option<f32> {
        // SAFETY: the API says how many bytes the items and their names need;
        // the buffer is aligned for the items and outlives the slice.
        unsafe {
            if PdhCollectQueryData(self.query) != ERROR_SUCCESS.0 {
                return None;
            }
            let (mut bytes, mut count) = (0u32, 0u32);
            let sized = PdhGetFormattedCounterArrayW(self.counter, PDH_FMT_DOUBLE, &mut bytes, &mut count, None);
            if sized != PDH_MORE_DATA {
                return None;
            }
            let length = (bytes as usize).div_ceil(size_of::<PDH_FMT_COUNTERVALUE_ITEM_W>());
            let mut items = vec![PDH_FMT_COUNTERVALUE_ITEM_W::default(); length];
            let buffer = Some(items.as_mut_ptr());
            let read = PdhGetFormattedCounterArrayW(self.counter, PDH_FMT_DOUBLE, &mut bytes, &mut count, buffer);
            if read != ERROR_SUCCESS.0 {
                return None;
            }
            let loads = items.iter().take(count as usize).filter_map(|item| {
                let name = item.szName.to_string().ok()?;
                Some((name, item.FmtValue.Anonymous.doubleValue))
            });
            busiest_engine(loads)
        }
    }
}

impl Drop for GpuMeter {
    fn drop(&mut self) {
        // SAFETY: opened by `open`, closed once.
        unsafe { PdhCloseQuery(self.query) };
    }
}

/// One counter per process and engine ("pid_42_luid_..._eng_0_engtype_3D"):
/// an engine's load is the sum over its processes.
fn busiest_engine(loads: impl Iterator<Item = (String, f64)>) -> Option<f32> {
    let mut engines: HashMap<String, f64> = HashMap::new();
    for (name, load) in loads {
        let engine = name.find("luid").map_or(name.as_str(), |at| &name[at..]).to_string();
        *engines.entry(engine).or_default() += load;
    }
    engines.into_values().reduce(f64::max).map(|load| load.clamp(0.0, 100.0) as f32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_engine_adds_up_its_processes_and_the_busiest_one_counts() {
        let loads = [
            ("pid_1_luid_0x0_0x1_phys_0_eng_0_engtype_3D", 20.0),
            ("pid_2_luid_0x0_0x1_phys_0_eng_0_engtype_3D", 15.0),
            ("pid_2_luid_0x0_0x1_phys_0_eng_3_engtype_VideoDecode", 30.0),
        ];
        let named = loads.into_iter().map(|(name, load)| (name.to_string(), load));
        assert_eq!(busiest_engine(named), Some(35.0));
        assert_eq!(busiest_engine(std::iter::empty()), None);
    }

    #[test]
    fn this_pc_answers() {
        let memory = memory_usage().expect("memory");
        assert!(memory.used > 0 && memory.used <= memory.total);
        let times = processor_times().expect("processor");
        assert!(times.idle <= times.total);
        assert!(drives().iter().any(|drive| drive.system && drive.free <= drive.total));
        assert!(network_totals().is_some());
    }

    /// Run by hand: what one reading costs.
    #[test]
    #[ignore = "timing, on a real PC"]
    fn reading_the_graphics_card_is_quick() {
        let meter = GpuMeter::open().expect("counters");
        std::thread::sleep(std::time::Duration::from_millis(500));
        let start = std::time::Instant::now();
        let load = meter.read();
        println!("GPU {load:?} in {:?}", start.elapsed());
    }
}

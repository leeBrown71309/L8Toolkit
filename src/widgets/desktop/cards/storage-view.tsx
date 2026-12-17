import { HardDrive } from "@phosphor-icons/react";

import { useI18n } from "../../../i18n/i18n-context";
import type { DriveUsage, WidgetSize } from "../../../shared/types";
import { formatBytes, formatPercent, shareOf } from "../formats";
import { Ring } from "./parts";

import "./storage.css";

interface StorageViewProps {
  size: WidgetSize;
  design: string;
  drives: readonly DriveUsage[] | null;
}

const usedShare = ({ free, total }: DriveUsage) => shareOf(total - free, total);

/** Windows' drive first, then in the order of their letters. */
function ordered(drives: readonly DriveUsage[]): DriveUsage[] {
  return [...drives].sort((left, right) => Number(right.system) - Number(left.system));
}

export function StorageView({ size, design, drives }: StorageViewProps) {
  const { t } = useI18n();
  const [first, ...others] = ordered(drives ?? []);
  if (!first) {
    return (
      <div className="desk-storage-empty" aria-busy={drives === null}>
        {drives && (
          <>
            <HardDrive size={22} weight="fill" />
            <b>{t("desktop.storage.none")}</b>
          </>
        )}
      </div>
    );
  }
  if (design === "ring") return <DriveRing size={size} first={first} others={others} />;
  if (design === "blocks") return <Blocks drives={[first, ...others].slice(0, size === "small" ? 1 : 2)} />;
  return <Bars size={size} drives={[first, ...others].slice(0, size === "small" ? 2 : 3)} />;
}

function useFreeSpace() {
  const { t, locale } = useI18n();
  return ({ free }: DriveUsage) => t("desktop.storage.free", { size: formatBytes(free, locale) });
}

function DriveName({ drive }: { drive: DriveUsage }) {
  return (
    <span className="desk-drive__name">
      <b>{drive.letter}</b> {drive.label}
    </span>
  );
}

function Bar({ drive }: { drive: DriveUsage }) {
  const used = usedShare(drive);
  return (
    <div className="desk-drive__bar" data-alert={used >= 90 || undefined}>
      <i style={{ width: `${used}%` }} />
    </div>
  );
}

function Bars({ size, drives }: { size: WidgetSize; drives: DriveUsage[] }) {
  const freeSpace = useFreeSpace();
  return (
    <div className="desk-bars" data-size={size}>
      {drives.map((drive) => (
        <div key={drive.letter} className="desk-bars__drive">
          <div className="desk-bars__line">
            <DriveName drive={drive} />
            <span>{freeSpace(drive)}</span>
          </div>
          <Bar drive={drive} />
        </div>
      ))}
    </div>
  );
}

function DriveRing({ size, first, others }: { size: WidgetSize; first: DriveUsage; others: DriveUsage[] }) {
  const { locale } = useI18n();
  const freeSpace = useFreeSpace();
  const used = usedShare(first);
  return (
    <div className="desk-drive-ring" data-size={size}>
      <Ring level={used} thickness={9.5}>
        <strong>{formatPercent(used, locale)}</strong>
        <small>{first.letter}</small>
      </Ring>
      {size === "small" ? (
        <span className="desk-drive-ring__free">{freeSpace(first)}</span>
      ) : (
        <div className="desk-drive-ring__list">
          {[first, ...others].slice(0, 3).map((drive) => (
            <div key={drive.letter}>
              <DriveName drive={drive} />
              <span>{freeSpace(drive)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const BLOCK_COLUMNS = 10;
const BLOCK_ROWS = 6;
const BLOCKS = Array.from({ length: BLOCK_COLUMNS * BLOCK_ROWS }, (_, index) => index);

/** The drive as a box that fills up, block by block. */
function Blocks({ drives }: { drives: DriveUsage[] }) {
  const { locale } = useI18n();
  const freeSpace = useFreeSpace();
  return (
    <div className="desk-blocks">
      {drives.map((drive) => {
        const used = usedShare(drive);
        const full = Math.round((used / 100) * BLOCKS.length);
        return (
          <div key={drive.letter} className="desk-blocks__drive" data-alert={used >= 90 || undefined}>
            <div className="desk-blocks__head">
              <b>{drive.letter}</b>
              <span>{formatPercent(used, locale)}</span>
            </div>
            <div className="desk-blocks__grid" aria-hidden="true">
              {BLOCKS.map((index) => (
                <i key={index} data-full={index < full || undefined} />
              ))}
            </div>
            <small>{freeSpace(drive)}</small>
          </div>
        );
      })}
    </div>
  );
}

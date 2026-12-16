import { useEffect, useRef } from "react";

/** Leaving the small dock, what it shows stays this long: the pointer may be on its way up to it. */
const LEAVE_GRACE_MS = 160;

interface MemberHover {
  /** The pointer is on this member's icon. */
  enterMember: (id: string) => void;
  /** For the small dock itself, which keeps the member while the pointer is anywhere on it. */
  areaProps: { onPointerEnter: () => void; onPointerLeave: () => void };
}

/** Which member (app or folder) of a group's small dock the pointer rests on. */
export function useMemberHover(onHover: (id: string | null) => void): MemberHover {
  const leaveTimerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(leaveTimerRef.current), []);
  const stay = () => window.clearTimeout(leaveTimerRef.current);
  return {
    enterMember: (id) => {
      stay();
      onHover(id);
    },
    areaProps: {
      onPointerEnter: stay,
      onPointerLeave: () => {
        stay();
        leaveTimerRef.current = window.setTimeout(() => onHover(null), LEAVE_GRACE_MS);
      },
    },
  };
}

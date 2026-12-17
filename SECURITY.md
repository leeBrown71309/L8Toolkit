# Security

L8 Toolkit runs at sign-in and watches the keyboard, so it is careful with what it can reach. Some
parts deserve a close look:

- the keyboard hook (Quick Accent, the Windows key, the volume keys);
- the optional administrator helper, its scheduled task and its pipes (`src-tauri/src/admin_helper/`);
- the signed updater (`src-tauri/src/updates.rs`, `docs/releasing.md`).

## Reporting a vulnerability

Please do not open a public issue. Report it privately through
[a security advisory](https://github.com/leeBrown71309/L8Toolkit/security/advisories/new), with the
version, the steps to reproduce and what an attacker gains. You will get an answer within a week.
A fix ships as a new release, and installed copies update from Settings › Updates.

## Supported versions

Only the latest release gets fixes: updating is how a fix reaches you.

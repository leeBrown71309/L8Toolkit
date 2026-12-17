## What and why

<!-- What this changes, for the user, and the issue it closes (Closes #123). -->

## How it was checked

<!-- In the browser preview, in the test copy (bun run app:dev), on which screens. Screenshots or a
short recording for anything visible. -->

## Checklist

- [ ] The pull request targets `dev`, not `main`.
- [ ] No version bump and no change to `release-notes.md` (releases are the maintainer's).
- [ ] Every new text is in English and French (`src/i18n/messages/`, `src-tauri/src/i18n/`).
- [ ] New commands or events also answer in the browser preview (`src/shared/preview-*.ts`).
- [ ] Anything sent over the network is described in the README.
- [ ] `bun run typecheck`, `bun run test`, `bun run build`, `cargo fmt --check`, `cargo test` and
      `cargo clippy --all-targets -- -D warnings` pass.

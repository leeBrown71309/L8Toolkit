# Contributing to L8 Toolkit

Thanks for wanting to help. Bug reports, ideas and pull requests are all welcome. This page explains
how the project is organized, so that your change goes in smoothly.

## Before you start

- **Bugs**: open an issue with the bug template. Your Windows version, the L8 Toolkit version
  (Settings › Updates) and the steps to reproduce matter most. Logs are in
  `%LOCALAPPDATA%\com.l8.toolkit\logs`. Read them before attaching them, since they may name your
  files or apps.
- **Features**: open an issue with the feature template first, before writing much code. A short
  discussion saves a rewrite: every piece of L8 Toolkit is optional, off when it changes how Windows
  behaves, and drawn to match the rest.
- **Security issues**: never in a public issue. See [SECURITY.md](SECURITY.md).

## Setting up

Requirements: Windows 10 or 11 with WebView2, [Rust](https://rustup.rs) 1.90+ with the MSVC
toolchain, and [Bun](https://bun.sh).

```powershell
bun install
bun run dev        # the UI alone in a browser, with sample data: http://localhost:1420
bun run app:dev    # the real app ("L8 Toolkit Dev", blue notch icon), with hot reload
```

Most UI work can be done in the browser preview, with no Rust build. Each window has an address:
the notch at `/`, then `?window=dock`, `?window=status-area`, `?window=settings` and
`?window=desktop`. The README's [Design preview](README.md#design-preview-in-a-browser) section
lists the rest.

`bun run app:dev` builds and starts a separate test copy, with its own data
(`com.l8.toolkit.dev`). It stops an installed L8 Toolkit first, because both would draw a notch and
use the same shortcut. `bun run dev:remove` takes the test copy away and keeps its data.

## Branches and pull requests

1. Fork the repository and branch from **`dev`**, for example `feature/weather-hourly` or
   `fix/dock-badge`.
2. Open your pull request **into `dev`**, never `main`. `main` only receives releases.
3. **Do not change the version number** in `package.json`, `Cargo.toml` or `tauri.conf.json`, and
   do not edit `release-notes.md`. A version bump merged into `main` publishes a signed release to
   every installed copy, so the maintainer does it when a release goes out (see
   [docs/releasing.md](docs/releasing.md)).
4. Keep a pull request to one subject, and fill in its template. Screenshots or a short recording
   help a lot for anything visible.

Commit messages follow `<type>(<scope>): <message>`. The type is one of `feat`, `fix`, `perf`,
`refactor`, `style`, `docs`, `test` or `chore`. Example: `fix(dock): keep the badge on grouped apps`.

## Checks

CI runs these on every pull request, and they must pass:

```powershell
bun run typecheck
bun run test
bun run build
cd src-tauri
cargo fmt --check
cargo test
cargo clippy --all-targets -- -D warnings
```

`cargo fmt` formats the Rust code (`src-tauri/rustfmt.toml`: 120 columns). The TypeScript has no
formatter yet: follow the style of the file you edit.

## How the code is organized

The README's [Architecture](README.md#architecture) section maps every folder. The rules that
matter most:

- **Windows code lives in `src-tauri/src/platform/win32/` only.** Each function there has a
  counterpart in `platform/unsupported.rs`, so that the rest of the app stays portable (macOS and
  Linux are planned).
- **Pure logic is kept apart and unit tested**: search ranking (`search/`), the timer
  (`timer/machine.rs`), layouts and geometry. Put new rules where a test can reach them without a
  window or a real system.
- **The UI talks to Rust through `src/shared/backend.ts`** (typed commands and events). Every new
  command or event also needs an answer in the browser preview's mock (`src/shared/preview-*.ts`),
  otherwise the preview breaks.
- **Settings** are one JSON document: `src-tauri/src/settings.rs` (Rust) and
  `src/shared/types.ts` (TypeScript). Serde payloads use camelCase. A new setting needs a default,
  and settings files written by older versions must still load (add a test).

## Texts and languages

Every text the user can see exists in **English and French**. A missing translation does not compile:

- UI: `src/i18n/messages/en.ts` and `fr.ts` (the French file is typed by the English keys).
- Rust (search results, errors, tray menu): `src-tauri/src/i18n/`, one `Text` variant per text
  and an exhaustive `match` per language.

If you do not speak French, write the English and leave a draft French line marked in your pull
request: the maintainer will fix it.

## Design and motion

L8 Toolkit is meant to look and move like one product:

- Use the design tokens in `src/styles/tokens.css` (colors, materials, radii), never raw colors,
  and check both the dark and the light themes.
- Animate `transform`, `opacity` or registered custom properties (`@property`). Never animate
  layout properties such as `width`, `height` or `top`.
- Windows' own Mica and Acrylic ignore the windows' custom shapes, so the app draws its materials
  itself (`src-tauri/src/backdrop.rs`).
- Respect fullscreen apps and games: a new global shortcut or hook must step aside for them, as the
  search shortcut and Quick Accent do (`fullscreen_pause.rs`).

## Privacy

L8 Toolkit sends nothing unless a feature needs it, and the README says what each one sends
(weather, lyrics, translation). A change that reaches the network must:

- be off or ask first;
- send the least it can;
- be described in the README, in the same pull request.

## License

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).

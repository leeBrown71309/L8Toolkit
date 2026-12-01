/**
 * Real app icons for the browser preview, when this PC has them.
 *
 * `scripts/extract-preview-icons.ps1` saves the icons of a few well-known
 * installed apps into `preview-icons.local/` (git-ignored, never bundled:
 * Vite's dev server serves it at run time). Sample apps ask for them as
 * `preview:<slug>` through `resolveIcon`; without the folder they keep their
 * letter fallback, as before.
 */

const PREVIEW_ICON_PREFIX = "preview:";
const LOCAL_ICON_FOLDER = "/preview-icons.local";

const checkedIcons = new Map<string, Promise<string | null>>();

/** "Visual Studio Code" → "visualstudiocode": the icon's file name. */
function slugOf(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** The `resolveIcon` target of a sample app's icon. */
export function previewIconTarget(appName: string): string {
  return `${PREVIEW_ICON_PREFIX}${slugOf(appName)}`;
}

/**
 * The URL of the app's local icon, or null when the folder does not have it.
 * Checked once per app: the dev server answers unknown paths with the page
 * itself, so only an image counts.
 */
export function previewAppIcon(appName: string): Promise<string | null> {
  const slug = slugOf(appName);
  const known = checkedIcons.get(slug);
  if (known) return known;
  const url = `${LOCAL_ICON_FOLDER}/${slug}.png`;
  const check = fetch(url, { method: "HEAD" })
    .then((response) => (response.ok && response.headers.get("content-type")?.startsWith("image/") ? url : null))
    .catch(() => null);
  checkedIcons.set(slug, check);
  return check;
}

/** `resolveIcon` for the preview: local icons for `preview:<slug>` targets, nothing else. */
export function previewIcon(target: string): Promise<string | null> {
  if (!target.startsWith(PREVIEW_ICON_PREFIX)) return Promise.resolve(null);
  return previewAppIcon(target.slice(PREVIEW_ICON_PREFIX.length));
}

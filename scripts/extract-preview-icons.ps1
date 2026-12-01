<#
.SYNOPSIS
  Extracts the real icons of a few well-known apps installed on this PC into
  `preview-icons.local/` (git-ignored), for the browser design preview.

.DESCRIPTION
  The browser preview (`bun run dev`, `?window=dock`, `?window=status-area`...)
  has no Windows shell to ask for icons, so its sample apps show letters. With
  this folder present, the preview shows the apps' real icons instead, which
  is what README screenshots need. Brand icons are never committed: the folder
  stays on this PC and is never bundled (the preview loads it at run time).

  Each app is looked up in the Start menu by name and read through
  `shell:AppsFolder`, which covers desktop and Store apps alike. Apps that are
  not installed are skipped.
#>
param(
  [string]$OutDir = (Join-Path $PSScriptRoot '..\preview-icons.local'),
  [int]$Size = 256
)

$ErrorActionPreference = 'Stop'

# File name (the preview's slug of the app's name) => Start menu name pattern.
$APPS = [ordered]@{
  'fileexplorer'      = '^(File Explorer|Explorateur de fichiers)$'
  'googlechrome'      = '^Google Chrome$'
  'microsoftedge'     = '^Microsoft Edge$'
  'visualstudiocode'  = '^Visual Studio Code'
  'windowsterminal'   = '^Terminal$|^Windows Terminal$'
  'discord'           = '^Discord$'
  'spotify'           = '^Spotify'
  'figma'             = '^Figma$'
  'notion'            = '^Notion$'
  'steam'             = '^Steam$'
  'epicgameslauncher' = '^Epic Games Launcher$'
  'whatsapp'          = '^WhatsApp$'
  'outlook'           = '^Outlook'
  'calculator'        = '^(Calculator|Calculatrice)$'
  'photos'            = '^Photos$'
  'blender'           = '^Blender'
  'onedrive'          = '^OneDrive$'
  'paint'             = '^Paint$'
}

Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class PreviewShellIcon {
    [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItemImageFactory { void GetImage(SIZE size, int flags, out IntPtr bitmap); }

    [StructLayout(LayoutKind.Sequential)]
    struct SIZE { public int cx; public int cy; }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void SHCreateItemFromParsingName(
        string path, IntPtr context, [MarshalAs(UnmanagedType.LPStruct)] Guid riid, out IShellItemImageFactory item);

    [DllImport("gdi32.dll")]
    static extern bool DeleteObject(IntPtr handle);

    /// The shell's icon of `path` at `size` px, saved as a PNG with its alpha.
    public static void Save(string path, string output, int size) {
        IShellItemImageFactory factory;
        SHCreateItemFromParsingName(path, IntPtr.Zero, typeof(IShellItemImageFactory).GUID, out factory);
        IntPtr handle;
        // SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK
        factory.GetImage(new SIZE { cx = size, cy = size }, 0x5, out handle);
        try {
            using (Bitmap source = Image.FromHbitmap(handle)) {
                // FromHbitmap drops the alpha channel: read the pixels as ARGB instead.
                BitmapData data = source.LockBits(
                    new Rectangle(0, 0, source.Width, source.Height), ImageLockMode.ReadOnly, source.PixelFormat);
                try {
                    using (Bitmap view = new Bitmap(data.Width, data.Height, data.Stride, PixelFormat.Format32bppArgb, data.Scan0))
                    using (Bitmap copy = new Bitmap(view)) {
                        copy.Save(output, ImageFormat.Png);
                    }
                } finally {
                    source.UnlockBits(data);
                }
            }
        } finally {
            DeleteObject(handle);
        }
    }
}
"@

New-Item -ItemType Directory -Force $OutDir | Out-Null
$startApps = Get-StartApps

foreach ($slug in $APPS.Keys) {
  $app = $startApps | Where-Object { $_.Name -match $APPS[$slug] } | Select-Object -First 1
  if (-not $app) {
    Write-Output "skip $slug (not installed)"
    continue
  }
  try {
    [PreviewShellIcon]::Save("shell:AppsFolder\$($app.AppID)", (Join-Path $OutDir "$slug.png"), $Size)
    Write-Output "ok   $slug ($($app.Name))"
  } catch {
    Write-Output "fail $slug ($($app.Name)): $($_.Exception.Message)"
  }
}

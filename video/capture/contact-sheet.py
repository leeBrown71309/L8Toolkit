"""Contact sheet of a clip: `python capture/contact-sheet.py <clip> <seconds,...>` → out/sheets/<clip>.jpg."""
import subprocess
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
FFMPEG = ROOT / "node_modules/@remotion/compositor-win32-x64-msvc/ffmpeg.exe"
THUMB_WIDTH = 640


def frame_at(clip: str, seconds: float) -> Image.Image:
    target = ROOT / "out/sheets" / f"{clip}-{seconds}.jpg"
    target.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [str(FFMPEG), "-v", "error", "-y", "-ss", str(seconds), "-i", str(ROOT / "public/clips" / f"{clip}.mp4"),
         "-frames:v", "1", "-q:v", "3", str(target)],
        check=True,
    )
    image = Image.open(target)
    image.load()
    target.unlink()
    return image.resize((THUMB_WIDTH, round(image.height * THUMB_WIDTH / image.width)))


def main() -> None:
    clip, times = sys.argv[1], [float(value) for value in sys.argv[2].split(",")]
    thumbs = [frame_at(clip, seconds) for seconds in times]
    columns = 3
    rows = (len(thumbs) + columns - 1) // columns
    height = thumbs[0].height
    sheet = Image.new("RGB", (columns * THUMB_WIDTH, rows * height), "white")
    for index, thumb in enumerate(thumbs):
        sheet.paste(thumb, ((index % columns) * THUMB_WIDTH, (index // columns) * height))
    sheet.save(ROOT / "out/sheets" / f"{clip}.jpg", quality=82)


if __name__ == "__main__":
    main()

"""Import the selected artwork from an installed MR Control Center 3.4.15."""
import argparse
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from PIL import Image, ImageChops, ImageOps


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("installation", type=Path)
root = parser.parse_args().installation
resources = Path(__file__).resolve().parents[1] / "app/F1Console.app/Contents/Resources"
assets = resources / "console/assets"
assets.mkdir(parents=True, exist_ok=True)
source = root / "PreinstallKit/GamingCenter3_Cross.UWP_3.4.15.0_x64.msixbundle"
with ZipFile(source) as bundle:
    payload = bundle.read("GamingCenter3_Cross.UWP_3.4.15.0_x64.msix")

icons = {
    "nav-general": "btn-general-general", "nav-performance": "btn-preferance-mode",
    "nav-status": "btn-battery-status", "nav-health": "btn-battery-smartmode",
    "nav-typec": "btn-battery-typeC", "nav-display": "btn-display-function",
    "nav-backlight": "btn-light-backlight", "nav-idle": "btn-light-timer",
    "nav-system": "btn-system-info", "nav-monitor": "btn-system-monitor",
    "cpu": "ico-CPU-n", "ram": "ico-RAM-n", "ssd": "ico-SSD-n",
    "health-0": "ico-batteryhealth-high", "health-1": "ico-batteryhealth-balanced",
    "health-2": "ico-batteryhealth-healthy", "battery-full": "ico-batery-full",
    "battery-empty": "ico-batery-empty", "plug": "ico-batery-plug",
    "check-on": "ckbox-checked", "check-off": "ckbox-unchecked", "search": "btn-search",
    **{f"toggle-{s}-{p}": f"toggle-{s}-{p}" for s in ("on", "off") for p in ("bg", "button")},
}
brand = {"brand": "logo2", **{f"home-{key}": f"btn-main-{icon}" for key, icon in
         zip(("general", "performance", "battery", "display", "lighting", "device"),
             ("switch", "performance", "battery", "display", "light", "system"))}}

with ZipFile(BytesIO(payload)) as app:
    names = {name.lower(): name for name in app.namelist()}
    for dest, name in {**icons, **brand}.items():
        data = app.read(names[f"assets/image/{name}.png".lower()])
        out = assets / f"{dest}.png"
        if dest not in brand:
            out.write_bytes(data)
            continue
        image = Image.open(BytesIO(data)).convert("RGBA")
        tinted = ImageOps.colorize(ImageOps.grayscale(image), "black", "#34d9c3")
        tinted.putalpha(image.getchannel("A"))
        tinted.save(out, optimize=True)
    photo = Image.open(BytesIO(app.read("Assets/MonitorColor.jpg"))).convert("RGB")
    photo.thumbnail((1200, 800), Image.Resampling.LANCZOS)
    photo.save(assets / "preview.png", optimize=True)
    waves = Image.open(BytesIO(app.read("Assets/Backgrounds/background_office.png"))).convert("RGBA")
    overlay = Image.new("RGBA", waves.size, "white")
    overlay.putalpha(ImageChops.multiply(ImageOps.grayscale(waves), waves.getchannel("A")))
    overlay.save(assets / "wave.png", optimize=True)

with Image.open(root / "logo/controlcenter_MR.ico") as ico:
    ico.ico.getimage(max(ico.ico.sizes())).convert("RGBA").save(resources / "F1Console.icns")

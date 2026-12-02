from pathlib import Path
import plistlib
import re


ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "app" / "F1Console.app"
CONTENTS = APP / "Contents"
NAME = "F1控制台"


def assert_names(bundle, read_localized):
    assert bundle["CFBundleDisplayName"] == NAME
    assert bundle["CFBundleName"] == NAME
    assert bundle["CFBundleExecutable"] == "F1Console"
    assert bundle["CFBundleIdentifier"] == "local.mechrevo.F1Console"
    assert bundle["CFBundleLocalizations"] == ["en", "zh-Hans", "zh-Hant"]
    assert bundle["CFBundleVersion"] == bundle["CFBundleShortVersionString"]

    for locale, expected_name in (("en", "F1Console"), ("zh-Hans", NAME), ("zh-Hant", NAME)):
        localized = read_localized(locale)
        for key in ("CFBundleName", "CFBundleDisplayName"):
            assert re.search(
                rf'"{key}"\s*=\s*"{re.escape(expected_name)}"\s*;', localized
            ), f"{locale} {key} should be {expected_name}"


with (CONTENTS / "Info.plist").open("rb") as stream:
    bundle = plistlib.load(stream)

assert_names(
    bundle,
    lambda locale: (CONTENTS / "Resources" / f"{locale}.lproj" / "InfoPlist.strings").read_text(
        encoding="utf-8"
    ),
)
assert bundle["CFBundleDisplayName"] == NAME
assert bundle["CFBundleName"] == NAME
assert bundle["CFBundleExecutable"] == "F1Console"
assert bundle["CFBundleIdentifier"] == "local.mechrevo.F1Console"
assert bundle["CFBundleLocalizations"] == ["en", "zh-Hans", "zh-Hant"]
assert bundle["CFBundleVersion"] == bundle["CFBundleShortVersionString"]
assert bundle["LSHasLocalizedDisplayName"] is True
assert APP.name == "F1Console.app", "the source tree keeps its stable development path"

for locale in ("en", "zh-Hans", "zh-Hant"):
    path = CONTENTS / "Resources" / f"{locale}.lproj" / "InfoPlist.strings"
    assert path.is_file()

html = (CONTENTS / "Resources" / "console" / "index.html").read_text(encoding="utf-8")
assert f"<title>{NAME}</title>" in html

launcher = (CONTENTS / "Resources" / "F1Console.js").read_text(encoding="utf-8")
assert f"const UI_NAME='{NAME}';" in launcher
assert "function setNativeWindowSurface(){win.title=UI_NAME;" in launcher
assert launcher.count("setNativeWindowSurface();") == 2
assert "APP.displayAlert(UI_NAME," in launcher

print("PASS: Chinese window name, English fallback, and stable app bundle identity")

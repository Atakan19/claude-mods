"""Writes the bundled 5 x 3 profile: the plugin's key on all 15 places."""
import json, os, uuid, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "com.atakan19.claude.sdPlugin", "profiles", "Claude.streamDeckProfile")
SPACE = uuid.UUID("5f0f3c56-0f0e-4a5e-9d0a-6f1c5b7c0c1a")
make = lambda name: str(uuid.uuid5(SPACE, name))
profile, page, default = make("profile"), make("page"), make("default")

def key(place):
    return {
        "ActionID": make(place), "LinkedTitle": True, "Name": "Claude key",
        "Plugin": {"Name": "Claude", "UUID": "com.atakan19.claude", "Version": "0.1.0.0"},
        "Resources": None, "Settings": {}, "State": 0, "States": [{}], "UUID": "com.atakan19.claude.key",
    }

actions = {f"{c},{r}": key(f"{c},{r}") for r in range(3) for c in range(5)}
root = f"Profiles/{profile.upper()}.sdProfile"
files = {
    "package.json": {"AppVersion": "8.0.0.24582", "DeviceModel": "20GBA9901", "DeviceSettings": None, "FormatVersion": 1, "OSType": "Windows", "OSVersion": "10.0.26200", "RequiredPlugins": ["com.atakan19.claude"]},
    f"{root}/manifest.json": {"Device": {"Model": "20GBA9901", "UUID": ""}, "Name": "Claude", "Pages": {"Current": page, "Default": default, "Pages": [page]}, "Version": "3.0"},
    f"{root}/Profiles/{page.upper()}/manifest.json": {"Controllers": [{"Actions": actions, "Type": "Keypad"}], "Icon": "", "Name": ""},
    f"{root}/Profiles/{default.upper()}/manifest.json": {"Controllers": [{"Actions": None, "Type": "Keypad"}], "Icon": "", "Name": ""},
}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
    for folder in ("Profiles/", f"{root}/", f"{root}/Profiles/", f"{root}/Profiles/{page.upper()}/", f"{root}/Profiles/{page.upper()}/Images/", f"{root}/Profiles/{default.upper()}/", f"{root}/Profiles/{default.upper()}/Images/"):
        z.writestr(zipfile.ZipInfo(folder, (2026, 1, 1, 0, 0, 0)), "")
    for name, data in files.items():
        z.writestr(zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0)), json.dumps(data, separators=(",", ":")))
print(OUT)

"""Check memory input and raw Docker settings without invoking Docker."""

from deployment import MEMORY_KEY, defaults, normalize_memory, valid_setting


assert defaults() == {
    "FPG_APP_PORT": "8080",
    "FPG_CPU_LIMIT": "2",
    MEMORY_KEY: "4g",
    "FPG_RESTART_POLICY": "unless-stopped",
}
for value, expected in {
    "4": "4g", "8": "8g", "2.5": "2.5g", "4 GB": "4g",
    "512MiB": "512m", "6m": "6m", "6291456b": "6291456b",
}.items():
    assert normalize_memory(value, interactive=True) == expected, value
    assert valid_setting(MEMORY_KEY, expected), expected

for value in ("4", "2.5", "4294967296"):
    assert not valid_setting(MEMORY_KEY, value), value

for value in ("4GB", "512MiB", "2.5g"):
    assert valid_setting(MEMORY_KEY, value), value

for value in ("", "0", "-4g", "NaN", "Infinity", "1e3g", "4gg", "4b", "5.99m", "6291455b", "8192p", "9" * 400 + "g"):
    assert normalize_memory(value, interactive=True) is None, value

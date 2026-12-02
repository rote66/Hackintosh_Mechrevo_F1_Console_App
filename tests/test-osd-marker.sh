#!/bin/bash
set -euo pipefail

helper="$(cd "$(dirname "$0")/../app/F1Console.app/Contents/Resources" && pwd)/osd-marker.sh"
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT

if (( EUID == 0 )); then
    result=$(HOME="$temp/home" bash "$helper" read)
    [[ $result == error:user ]]
    echo 'PASS: OSD marker helper refuses root execution (ordinary-user fixture skipped)'
    exit 0
fi

home="$temp/home with spaces"
marker="$home/Library/Application Support/F1Console/osd-suppress"
mkdir -p "$home"
mkdir -p "$temp/redirect"
if ln -s "$temp/redirect" "$home/Library" 2>/dev/null && [[ -L "$home/Library" ]]; then
    [[ $(HOME="$home" bash "$helper" read) == error:directory-symlink ]]
    [[ ! -e "$temp/redirect/Application Support/F1Console/osd-suppress" ]]
    rm "$home/Library"
else
    echo 'SKIP: directory symlink fixture is unsupported by this shell/filesystem'
    rm -rf "$home/Library"
fi
[[ $(HOME="$home" bash "$helper" read) == state:off ]]
[[ $(HOME="$home" bash "$helper" enable) == state:on ]]
[[ $(<"$marker") == 1 ]]
[[ $(HOME="$home" bash "$helper" read) == state:on ]]

printf ' 0 \n' > "$marker"
[[ $(HOME="$home" bash "$helper" read) == state:off ]]
printf 'unknown\n' > "$marker"
[[ $(HOME="$home" bash "$helper" read) == error:invalid ]]

rm "$marker"
mkdir "$marker"
[[ $(HOME="$home" bash "$helper" disable) == error:directory ]]
[[ -d $marker ]]
rmdir "$marker"

printf '1\n' > "$marker"
chmod 000 "$marker"
if [[ ! -r $marker ]]; then
    [[ $(HOME="$home" bash "$helper" read) == error:unreadable ]]
fi
chmod 600 "$marker"

target="$temp/target"
printf 'external\n' > "$target"
rm "$marker"
if ln -s "$target" "$marker" 2>/dev/null && [[ -L $marker ]]; then
    [[ $(HOME="$home" bash "$helper" read) == error:symlink ]]
    [[ $(HOME="$home" bash "$helper" disable) == error:symlink ]]
    [[ -L $marker && $(<"$target") == external ]]
    rm "$marker"
else
    echo 'SKIP: marker symlink fixture is unsupported by this shell/filesystem'
    rm -f "$marker"
fi

[[ $(HOME="$home" bash "$helper" disable) == state:off ]]
[[ $(HOME="$home" bash "$helper" unexpected) == error:arguments ]]
if HOME="$home" bash "$helper" enable /tmp/should-not-be-used >/dev/null 2>&1; then
    echo 'helper accepted an arbitrary path argument' >&2
    exit 1
fi

echo 'PASS: OSD marker read, atomic toggle, validation, directory refusal, and closed helper arguments'

#!/usr/bin/env bash
# Build and package the complete release on macOS or WSL/Linux with cached Darwin tools.
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
cd "$root"

if (( $# != 0 )); then
    echo 'Usage: bash build.sh' >&2
    exit 2
fi

restore_f12=${F1_RESTORE_F12:-0}
case "$restore_f12" in
    0|1) ;;
    *) echo 'F1_RESTORE_F12 must be 0 or 1' >&2; exit 2 ;;
esac
if [[ $restore_f12 == 1 && -z ${F1_RELEASE_OUTPUT:-} ]]; then
    echo 'F1_RESTORE_F12=1 requires F1_RELEASE_OUTPUT pointing to a private path outside dist/.' >&2
    exit 2
fi

uid=$(id -u)
cache_root=${F1_BUILD_CACHE:-/var/tmp/f1-profile-build-$uid}
toolchain_bin=${F1_TOOLCHAIN_BIN:-$cache_root/toolchain/bin}
default_sdk=$cache_root/MacKernelSDK-3f750085caa17ec3a7880f11c11bf4f48cd6a164
MAC_KERNEL_SDK=${MAC_KERNEL_SDK:-$default_sdk}

pick_tool() {
    local cached=$1 fallback=$2
    if [[ -f $cached ]]; then
        printf '%s\n' "$cached"
    else
        command -v "$fallback" || {
            echo "required build tool not found: $fallback" >&2
            return 1
        }
    fi
}

if [[ -n ${CXX:-} ]]; then cxx=$CXX; else cxx=$(pick_tool "$toolchain_bin/clang++-19" clang++); fi
if [[ -n ${CC:-} ]]; then cc=$CC; else cc=$(pick_tool "$toolchain_bin/clang" clang); fi
if [[ -n ${LD:-} ]]; then
    ld=$LD
elif [[ -f $toolchain_bin/x86_64-apple-darwin13.4.0-ld ]]; then
    ld=$toolchain_bin/x86_64-apple-darwin13.4.0-ld
elif command -v x86_64-apple-darwin13.4.0-ld >/dev/null 2>&1; then
    ld=$(command -v x86_64-apple-darwin13.4.0-ld)
elif [[ $(uname -s) == Darwin ]]; then
    ld=$(command -v ld)
else
    echo "Apple cctools ld not found at $toolchain_bin/x86_64-apple-darwin13.4.0-ld; set LD to a Darwin linker" >&2
    exit 2
fi

# An existing WSL setup may keep tool downloads in the Windows temp directory.
win_temp=''
if command -v wslpath >/dev/null && command -v cmd.exe >/dev/null; then
    temp_path=$(cmd.exe /d /c 'echo %TEMP%' 2>/dev/null | tr -d '\r') || temp_path=''
    if [[ -n $temp_path ]]; then win_temp=$(wslpath -u "$temp_path" 2>/dev/null) || win_temp=''; fi
fi
if [[ -n ${IASL:-} ]]; then
    iasl=$IASL
else
    iasl=''
    for iasl_root in "${F1_IASL_CACHE:-}" "$cache_root/f1-iasl-20260930" "${win_temp:+$win_temp/f1-iasl-20260930}"; do
        [[ -n $iasl_root ]] || continue
        for candidate in "$iasl_root/iasl" "$iasl_root/iasl.exe" "$iasl_root"; do
            if [[ -f $candidate && -x $candidate ]]; then iasl=$candidate; break 2; fi
        done
    done
    if [[ -z $iasl ]]; then iasl=$(command -v iasl || true); fi
fi

for tool in "$cxx" "$cc" "$ld" "$iasl"; do
    if [[ -z $tool ]] || ! command -v "$tool" >/dev/null 2>&1; then
        echo "required build tool not found: ${tool:-IASL}; set CXX, CC, LD, and IASL as needed" >&2
        exit 2
    fi
done
if [[ ! -f $MAC_KERNEL_SDK/Headers/IOKit/IOLib.h || ! -f $MAC_KERNEL_SDK/Library/x86_64/libkmod.a ]]; then
    echo "MacKernelSDK is missing required headers or library: $MAC_KERNEL_SDK" >&2
    echo 'Set MAC_KERNEL_SDK to the matching SDK directory.' >&2
    exit 2
fi
if ! command -v python3 >/dev/null 2>&1; then
    echo 'Python 3 is required to package the full release.' >&2
    exit 2
fi

workspace=$(mktemp -d "${TMPDIR:-/tmp}/f1console-build.XXXXXXXX")
trap 'rm -rf -- "$workspace"' EXIT

if [[ -n ${F1_BUILD_DIR:-} ]]; then
    build_dir=$F1_BUILD_DIR
elif [[ $restore_f12 == 1 ]]; then
    build_dir=build-rescue-f12
else
    build_dir=build
fi
mkdir -p "$build_dir"
build_dir=$(cd -- "$build_dir" && pwd -P)
if [[ $restore_f12 == 1 && $build_dir == "$root/build" ]]; then
    echo 'F1_RESTORE_F12=1 cannot write to the standard build/ directory.' >&2
    exit 2
fi

driver_version=$(python3 -c 'import plistlib; print(plistlib.load(open("Info.plist", "rb"))["CFBundleVersion"])')
lilu_headers=${LILU_HEADERS:-}
if [[ -z $lilu_headers ]]; then
    lilu_archive=${LILU_ARCHIVE:-}
    if [[ -z $lilu_archive ]]; then
        for candidate in \
            "$cache_root/oc-f1-Lilu-1.7.2-DEBUG.zip" \
            "${win_temp:+$win_temp/oc-f1-Lilu-1.7.2-DEBUG.zip}"; do
            if [[ -f $candidate ]]; then lilu_archive=$candidate; break; fi
        done
    fi
    if [[ -n $lilu_archive && -f $lilu_archive ]]; then
        if ! command -v unzip >/dev/null 2>&1; then
            echo 'unzip is required to extract the cached Lilu archive.' >&2
            exit 2
        fi
        mkdir -p "$workspace/lilu"
        unzip -q "$lilu_archive" -d "$workspace/lilu"
        lilu_headers=$(find "$workspace/lilu" -type d -path '*/Contents/Resources/Headers' -print -quit)
    fi
fi
if [[ -z $lilu_headers || ! -f $lilu_headers/kern_efi.hpp ]]; then
    echo 'Lilu headers are required (set LILU_HEADERS or LILU_ARCHIVE).' >&2
    exit 2
fi
lilu_include=$(dirname -- "$lilu_headers")

target=(-target x86_64-apple-macos10.15 -I"$MAC_KERNEL_SDK/Headers" -DKERNEL -DKERNEL_PRIVATE -DAPPLE -D__APPLE_API_PRIVATE
        -I"$lilu_include"
        -ffreestanding -nostdinc -mkernel -fno-common -fno-stack-protector -mno-red-zone -mno-sse -mno-sse2 -msoft-float -O2)
mkdir -p "$workspace/objects"
# Keep the metaclass destructor in __mod_term_func, not a userland atexit thunk.
"$cxx" "${target[@]}" -DF1_RESIDENT -std=c++14 -fapple-kext -fno-use-cxa-atexit -mllvm -disable-atexit-based-global-dtor-lowering -fno-rtti -fno-exceptions -c src/session/Driver.cpp -o "$workspace/objects/driver.o"
"$cc" "${target[@]}" "-DF1_VERSION=\"$driver_version\"" -c src/Module.c -o "$workspace/objects/module.o"
"$ld" -arch x86_64 -kext -macos_version_min 10.15 -o "$workspace/F1Profile" "$workspace/objects/driver.o" "$workspace/objects/module.o" "$MAC_KERNEL_SDK/Library/x86_64/libkmod.a"

profile_defs=(-D F1_DUAL)
if [[ $restore_f12 == 1 ]]; then profile_defs+=(-D F1_RESTORE_F12); fi
"$iasl" "${profile_defs[@]}" -p "$workspace/SSDT-F1-PROFILE" src/SSDT-F5READ.dsl
if [[ $restore_f12 == 1 ]]; then
    "$iasl" -D F1_RESTORE_F12 -p "$workspace/SSDT-F1-PWRB" src/SSDT-F1-PWRB.dsl
else
    "$iasl" -p "$workspace/SSDT-F1-PWRB" src/SSDT-F1-PWRB.dsl
fi

dest="$build_dir/F1Profile.kext/Contents"
mkdir -p "$dest/MacOS"
cp "$workspace/F1Profile" "$dest/MacOS/F1Profile"
cp Info.plist "$dest/Info.plist"
cp "$workspace/SSDT-F1-PROFILE.aml" "$build_dir/SSDT-F1-PROFILE.aml"
cp "$workspace/SSDT-F1-PWRB.aml" "$build_dir/SSDT-F1-PWRB.aml"

package_args=(--root "$root" --build-root "$build_dir")
if [[ $restore_f12 == 1 ]]; then package_args+=(--variant rescue-f12); fi
if [[ -n ${F1_RELEASE_OUTPUT:-} ]]; then package_args+=(--output "$F1_RELEASE_OUTPUT"); fi
python3 packaging/build-release.py "${package_args[@]}"

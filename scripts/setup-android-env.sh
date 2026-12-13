#!/usr/bin/env bash
# May be sourced by the local build scripts; explicit settings always win.
_meow_latest_dir() {
    local sort_args=()
    if printf '1\n' | sort -V >/dev/null 2>&1; then sort_args=(-V); fi
    find "$1" -mindepth 1 -maxdepth 1 -type d | LC_ALL=C sort "${sort_args[@]}" | tail -n 1
}
_meow_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ -z "${JAVA_HOME:-}" ]] && [[ "$(uname -s)" == Darwin ]] && [[ -x /usr/libexec/java_home ]]; then
    JAVA_HOME="$(/usr/libexec/java_home 2>/dev/null || true)"
fi
if [[ -z "${ANDROID_HOME:-}" ]]; then
    ANDROID_HOME="${ANDROID_SDK_ROOT:-}"
    if [[ -z "$ANDROID_HOME" ]]; then
        for _meow_try in "${HOME}/Android/Sdk" "${HOME}/Library/Android/sdk"; do
            if [[ -d "$_meow_try" ]]; then ANDROID_HOME="$_meow_try"; break; fi
        done
    fi
fi
if [[ ! -d "${ANDROID_HOME:-}" ]]; then
    printf '%s\n' 'Android SDK not found. Set ANDROID_HOME (or ANDROID_SDK_ROOT) to an installed SDK.' >&2
    return 1 2>/dev/null || exit 1
fi
ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-$ANDROID_HOME}"
if [[ -z "${NDK_HOME:-}" ]]; then
    NDK_HOME="${ANDROID_NDK_HOME:-${ANDROID_NDK_ROOT:-}}"
    if [[ -z "$NDK_HOME" && -d "$ANDROID_HOME/ndk" ]]; then
        NDK_HOME="$(_meow_latest_dir "$ANDROID_HOME/ndk")"
    fi
fi
PATH="$_meow_root/node_modules/.bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
if [[ -n "${JAVA_HOME:-}" ]]; then
    PATH="$JAVA_HOME/bin:$PATH"
fi
if [[ -d "$ANDROID_HOME/build-tools" ]]; then
    _meow_build="$(_meow_latest_dir "$ANDROID_HOME/build-tools")"
    [[ -z "$_meow_build" ]] || PATH="$_meow_build:$PATH"
fi
export ANDROID_HOME ANDROID_SDK_ROOT NDK_HOME PATH
[[ -z "${JAVA_HOME:-}" ]] || export JAVA_HOME
# Leave AVD resolution to the Android tooling or the caller's environment.
unset _meow_root _meow_try _meow_build
unset -f _meow_latest_dir

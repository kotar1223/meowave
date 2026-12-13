#!/usr/bin/env bash
# ==============================================================================
# Meowave - Universal Linux Installer
# Installs Meowave AppImage into ~/.local/bin and integrates into desktop menu
# ==============================================================================
set -euo pipefail

BOLD="\033[1m"
GREEN="\033[0;32m"
CYAN="\033[0;36m"
YELLOW="\033[1;33m"
RED="\033[0;31m"
RESET="\033[0m"

echo -e "${CYAN}${BOLD}"
echo "  __  __                                     "
echo " |  \/  | ___  _____      ____ ___   _____   "
echo " | |\/| |/ _ \/ _ \ \ /\ / / _\` \ \ / / _ \  "
echo " | |  | |  __/ (_) \ V  V / (_| |\ V /  __/  "
echo " |_|  |_|\___|\___/ \_/\_/ \__,_| \_/ \___|  "
echo -e "${RESET}"
echo -e "${BOLD}Универсальный установщик Meowave для Linux${RESET}\n"

BIN_DIR="${HOME}/.local/bin"
APPS_DIR="${HOME}/.local/share/applications"
ICONS_DIR="${HOME}/.local/share/icons/hicolor/512x512/apps"
TARGET_BIN="${BIN_DIR}/meowave"
TARGET_DESKTOP="${APPS_DIR}/meowave.desktop"
TARGET_ICON="${ICONS_DIR}/meowave.png"

mkdir -p "${BIN_DIR}" "${APPS_DIR}" "${ICONS_DIR}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOCAL_APPIMAGE="${1:-${MEOWAVE_APPIMAGE:-}}"
REPO="kotar1223/meowave"

case "$(uname -m)" in
    x86_64|amd64) arch_expression='(^|[_-])(x86_64|amd64|x64)([_.-]|$)' ;;
    aarch64|arm64) arch_expression='(^|[_-])(aarch64|arm64)([_.-]|$)' ;;
    *) echo -e "${RED}Нет AppImage для архитектуры $(uname -m).${RESET}" >&2; exit 1 ;;
esac

if [[ -n "$LOCAL_APPIMAGE" && ! -s "$LOCAL_APPIMAGE" ]]; then
    echo -e "${RED}AppImage не найден или пуст: $LOCAL_APPIMAGE${RESET}" >&2
    exit 1
fi
if [[ -z "$LOCAL_APPIMAGE" ]]; then
    # Shell globs simply do not match in a fresh checkout. A missing build
    # directory no longer aborts the script before the release lookup.
    shopt -s nullglob
    for candidate in "$SCRIPT_DIR"/src-tauri/target/release/bundle/appimage/*.AppImage "$SCRIPT_DIR"/*.AppImage; do
        if [[ -s "$candidate" && "${candidate##*/}" =~ $arch_expression ]]; then
            LOCAL_APPIMAGE="$candidate"
            break
        fi
    done
    shopt -u nullglob
fi

TMP_BIN="$(mktemp "${TARGET_BIN}.tmp.XXXXXX")"
trap 'rm -f -- "$TMP_BIN"' EXIT
if [[ -n "$LOCAL_APPIMAGE" ]]; then
    echo -e "${CYAN}▶ Копирование локального AppImage...${RESET}"
    cp -- "$LOCAL_APPIMAGE" "$TMP_BIN"
else
    if ! command -v python3 >/dev/null || ! command -v curl >/dev/null; then
        echo "Для загрузки нужны curl и Python 3; либо передайте путь к AppImage: bash install.sh /path/to/Meowave.AppImage" >&2
        exit 1
    fi
    if ! assets="$(curl -fsSL --max-time 25 "https://api.github.com/repos/$REPO/releases/latest")"; then
        echo "Не удалось получить список файлов релиза: https://github.com/$REPO/releases" >&2
        exit 1
    fi
    if ! asset="$(python3 -c '
import json, re, sys, urllib.parse
pattern = re.compile(sys.argv[1], re.I)
repo = sys.argv[2]
for a in json.load(sys.stdin).get("assets", []):
    url = urllib.parse.urlparse(a.get("browser_download_url", ""))
    if (url.scheme == "https" and url.netloc == "github.com"
        and url.path.startswith("/" + repo + "/releases/download/")
        and a["name"].lower().endswith(".appimage") and pattern.search(a["name"])):
        print(a["browser_download_url"], a.get("digest") or "")
        break
else:
    sys.exit(1)
' "$arch_expression" "$REPO" <<<"$assets")"; then
        echo "В последнем релизе нет Linux AppImage для $(uname -m). Также можно передать путь к уже скачанному файлу." >&2
        echo "Релизы: https://github.com/$REPO/releases" >&2
        exit 1
    fi
    read -r DOWNLOAD_URL EXPECTED <<<"$asset"
    echo -e "${CYAN}▶ Загрузка AppImage с GitHub...${RESET}"
    curl -fSL --max-time 300 --progress-bar "$DOWNLOAD_URL" -o "$TMP_BIN"
    if [[ "$EXPECTED" == sha256:* ]]; then
        printf '%s  %s\n' "${EXPECTED#sha256:}" "$TMP_BIN" | sha256sum --check --status ||
            { echo "Контрольная сумма AppImage не совпала. Ничего не установлено." >&2; exit 1; }
    fi
fi
[[ -s "$TMP_BIN" ]] || { echo "AppImage пуст. Ничего не установлено." >&2; exit 1; }
chmod +x "$TMP_BIN"
mv -f -- "$TMP_BIN" "$TARGET_BIN"
trap - EXIT

echo -e "${CYAN}▶ Настройка интеграции с рабочим столом...${RESET}"

# Install icon
if [ -f "${SCRIPT_DIR}/src-tauri/icons/128x128@2x.png" ]; then
    cp -f "${SCRIPT_DIR}/src-tauri/icons/128x128@2x.png" "${TARGET_ICON}"
elif [ -f "${SCRIPT_DIR}/src-tauri/icons/128x128.png" ]; then
    cp -f "${SCRIPT_DIR}/src-tauri/icons/128x128.png" "${TARGET_ICON}"
fi

# Create desktop entry
cat > "${TARGET_DESKTOP}" << EOF
[Desktop Entry]
Name=Meowave
GenericName=Music Player
Comment=Fluid desktop streaming & local music player with DSP equalizer and spatial audio
Exec="${TARGET_BIN}" %U
Icon=${TARGET_ICON}
Terminal=false
Type=Application
Categories=AudioVideo;Audio;Player;
MimeType=audio/mpeg;audio/flac;audio/ogg;audio/wav;audio/aac;audio/m4a;x-scheme-handler/meowave;
StartupWMClass=meowave
Keywords=music;player;stream;audio;yandex;spotify;soundcloud;
EOF

chmod +x "${TARGET_DESKTOP}"

# Refresh databases
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "${APPS_DIR}" 2>/dev/null || true
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -f -t "${HOME}/.local/share/icons/hicolor" 2>/dev/null || true

# Check PATH
PATH_NOTE=""
if [[ ":$PATH:" != *":$BIN_DIR:"* ]]; then
    PATH_NOTE="\n${YELLOW}Примечание:${RESET} Директория ${BIN_DIR} не добавлена в переменную PATH вашего шелла.\nВы можете запускать приложение из меню или добавить её в ~/.bashrc:\n  export PATH=\"\$HOME/.local/bin:\$PATH\""
fi

echo -e "\n${GREEN}${BOLD}✓ Установка успешно завершена!${RESET}"
echo -e "  • Исполняемый файл: ${CYAN}${TARGET_BIN}${RESET}"
echo -e "  • Ярлык меню:       ${CYAN}${TARGET_DESKTOP}${RESET}"
echo -e "  • Иконка:           ${CYAN}${TARGET_ICON}${RESET}"
if [ -n "${PATH_NOTE}" ]; then
    echo -e "${PATH_NOTE}"
fi

echo -e "\nДля запуска просто введите: ${BOLD}meowave${RESET} или найдите Meowave в меню приложений.\n"

command -v notify-send >/dev/null 2>&1 && notify-send "Meowave" "Успешно установлено в систему!" -i meowave 2>/dev/null || true

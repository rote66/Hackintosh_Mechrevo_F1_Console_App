#!/bin/bash
set -eu
umask 077

if [[ $# -ne 1 ]]; then
    printf 'error:arguments\n'
    exit 64
fi

operation=$1
case "$operation" in
    read|enable|disable) ;;
    *) printf 'error:arguments\n'; exit 64 ;;
esac

if (( EUID == 0 )) || [[ -n ${SUDO_USER:-} ]]; then
    printf 'error:user\n'
    exit 0
fi

if [[ -z ${HOME:-} || $HOME != /* ]]; then
    printf 'error:home\n'
    exit 0
fi

directory="$HOME/Library/Application Support/F1Console"
marker="$directory/osd-suppress"

unsafe_directory() {
    [[ -L "$HOME" || -L "$HOME/Library" || -L "$HOME/Library/Application Support" || -L $directory ]]
}

marker_state() {
    if [[ ! -e $marker && ! -L $marker ]]; then
        printf 'state:off\n'
        return
    fi
    if [[ -L $marker ]]; then
        printf 'error:symlink\n'
        return
    fi
    if [[ -d $marker ]]; then
        printf 'error:directory\n'
        return
    fi
    if [[ ! -f $marker ]]; then
        printf 'error:not-file\n'
        return
    fi
    if [[ ! -r $marker ]]; then
        printf 'error:unreadable\n'
        return
    fi

    local content
    content=$(LC_ALL=C /usr/bin/tr -d '[:space:]' < "$marker") || { printf 'error:read\n'; return; }
    case "$content" in
        ''|1) printf 'state:on\n' ;;
        0) printf 'state:off\n' ;;
        *) printf 'error:invalid\n' ;;
    esac
}

case "$operation" in
    read)
        if unsafe_directory; then printf 'error:directory-symlink\n'; exit 0; fi
        marker_state
        ;;
    enable)
        if unsafe_directory; then printf 'error:directory-symlink\n'; exit 0; fi
        if ! /bin/mkdir -p "$directory" 2>/dev/null || [[ ! -d $directory ]]; then
            printf 'error:create\n'
            exit 0
        fi
        if unsafe_directory; then printf 'error:directory-symlink\n'; exit 0; fi
        if [[ -L $marker ]]; then printf 'error:symlink\n'; exit 0; fi
        if [[ -d $marker ]]; then printf 'error:directory\n'; exit 0; fi
        local_temp=$(/usr/bin/mktemp "$directory/.osd-suppress.XXXXXX" 2>/dev/null) || {
            printf 'error:create\n'
            exit 0
        }
        if ! printf '1\n' > "$local_temp"; then
            /bin/rm -f "$local_temp"
            printf 'error:write\n'
            exit 0
        fi
        if ! /bin/mv -f "$local_temp" "$marker" 2>/dev/null; then
            /bin/rm -f "$local_temp"
            printf 'error:write\n'
            exit 0
        fi
        marker_state
        ;;
    disable)
        if unsafe_directory; then printf 'error:directory-symlink\n'; exit 0; fi
        if [[ -L $marker ]]; then printf 'error:symlink\n'; exit 0; fi
        if [[ -d $marker && ! -L $marker ]]; then printf 'error:directory\n'; exit 0; fi
        if [[ -e $marker || -L $marker ]]; then
            if ! /bin/rm -f "$marker" 2>/dev/null; then
                printf 'error:remove\n'
                exit 0
            fi
        fi
        if [[ -e $marker || -L $marker ]]; then printf 'error:remove\n'; else printf 'state:off\n'; fi
        ;;
esac

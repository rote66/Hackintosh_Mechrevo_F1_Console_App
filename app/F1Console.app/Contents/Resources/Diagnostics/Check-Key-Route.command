#!/bin/bash
# Read-only ACPI key-route report for the console's diagnostics page.
set -u
export PATH=/usr/bin:/bin:/usr/sbin:/sbin

OEM_FIND=14375f513533005b220a14704f5344464f5344545e5e5e5e2e414d5730574d4243000a034f53445470004f5344545b220a1470004f534446
PATCH_REPLACE=14375f513533005b220a14704f5344464f5344545e5e5e5e2e414d573046354243000a034f53445470004f5344545b220a1470004f534446
PWRB_090=449617eba93339f2674cd22f3ce48e53b6e84929f79a8b983624eefd6f271ca9
PWRB_091_A=c73d9d4f93c4c53b8599fa424caada616c6651ebc0d83664b8ee839734824001
PWRB_097=c73d9d4f93c4c53b8599fa424caada616c6651ebc0d83664b8ee839734824001
PWRB_0928=7f1f5de66c774fc197e3b18eb2e168fb7f0ba638aa10fccffd6a33808765dcfc
PROFILE_090=8ece79b508604e7ff98a64f55d3a64d38eecb3d2ecaf6e09746e3d0493531231
PROFILE_091_B=092c7665d8dcc7a40308035192faefbe70bdad46d67148db34f3df69147a27db
PROFILE_091_A=7d3e93e8591ddf5daeb6ce9fd2dbae5b57d91781d0c4862ed37731f08750fdc5
PROFILE_097=67dfca63256b2e933afc01ffde688d6172ae06223ee99f80c151a878fdbac3c3
PROFILE_098=98527c527dbdf7dead5ca694c5bfe085bdeb8e0829be2ba503048066c7ae6406
PROFILE_099=567e62105b7199dacaac5c44095bb5889076acc0cf80c6cd47b656ed00fb9dff
PROFILE_0910=589140eb4bf31863401a3ea229512b2f2421739d0e76206d2174e647992e1626
PROFILE_0911=4f9bf2afa0e19fde1d6dffd4ecedfb2a8290962f54166f7fc1686b15632e4645
PROFILE_0912=9d5f29ca382c76755aa49b3b692c4e8461b6192752e33e3b3477cfb8e9a1151b
PROFILE_0913=16ee6ce12501ecd546fefe11e597380252ce00d82f8baaffc87461fd9154c0fe
PROFILE_0915=6fdb9266e271ac01e974e460bcd99d5cd91d80c399ebdcd7bb074e3f232097b5
PROFILE_0916=4c4c50e784c733ce8606e3f4b20904fc5ce18c06e9e99de5a80b3b2a23896d82
PROFILE_0917=0a34158e9e6889c634fb5b60e82129619d0cf3d396e7811234124b4b5b4d245f
PROFILE_0924=2f45ffad25395f369600d29ff8eb117826e8d9a7b8d6aa10360f97e0a1a5695b
PROFILE_0925=3a5080f15c6d73e252414f3fa379bd785cf5d00018a91f8e12402bde5e9fd15d
PROFILE_0926=b486f25b04f2f18d9e62f6e9cf5976fe25e44b1b6a1040ee741259fa583758a1
PROFILE_0928=da249af105f452aa6f1f4afbcc6f553628721d8162bbeaa663638f68fce300c3
PROFILE_0929=359ba9c52bda4e5dcc32f4686bf0142dd2143e71a66f5dccc08af03660625fa2
F12_MACRO=ffff027b00ff00410158
F12_MAP=653037623d65306665
RKAE=524b4145

# Accept only complete ACPI tables with a matching length and checksum.
table_info() {
    printf '%s' "$1" | perl -MDigest::SHA=sha256_hex -0777 -ne '
        my $hex = $_;
        exit 1 unless $hex =~ /\A[0-9a-f]+\z/ && length($hex) >= 72 && length($hex) % 2 == 0;
        my $bytes = pack("H*", $hex);
        my $length = unpack("V", substr($bytes, 4, 4));
        exit 1 unless $length == length($bytes) && (unpack("%8C*", $bytes) & 255) == 0;
        my $id = substr($bytes, 16, 8);
        $id =~ s/[\0 ]+\z//;
        print unpack("H*", substr($bytes, 0, 4)), "\t", $id, "\t", $length, "\t", sha256_hex($bytes);
    ' 2>/dev/null
}

occurrences() {
    printf '%s' "$1" | perl -0777 -e '
        my $hex = do { local $/; <STDIN> };
        my $bytes = pack("H*", $hex);
        for my $hex (@ARGV) {
            my $needle = pack("H*", $hex);
            my ($at, $count) = (0, 0);
            while (($at = index($bytes, $needle, $at)) >= 0) { ++$count; $at += length($needle); }
            print "$count\t";
        }
        print "\n";
    ' "$OEM_FIND" "$PATCH_REPLACE"
}

echo '只读 F1 按键路由检查；不监听或发送按键，不写入系统，不需要 sudo。'
if ! command -v ioreg >/dev/null 2>&1; then
    echo 'Q53 路由：unknown（找不到 ioreg；不能据此判断 ACPI 表是否加载）。'
    exit 0
fi
if ! registry=$(ioreg -r -c AppleACPIPlatformExpert -d 1 -l -w 0 -x 2>&1); then
    echo "Q53 路由：unknown（无法读取 AppleACPIPlatformExpert：${registry:-无详情}）。"
    echo 'ACPI 表状态：unknown；不可见或读取失败不表示未加载。'
    exit 0
fi

dsdt_count=0 dsdt_oem=0 dsdt_patched=0 dsdt_length=0
pwrb_count=0 profile_count=0
pwrb_macro_count=0 pwrb_map_count=0 profile_rkae_count=0
pwrb_hash='' profile_hash=''

# With -x, ioreg represents each data property as a hexadecimal blob.
while IFS= read -r blob; do
    [[ -n $blob ]] || continue
    info=$(table_info "$blob") || continue
    IFS=$'\t' read -r signature table_id table_length hash <<< "$info"
    case "$signature:$table_id" in
        44534454:*)
            ((dsdt_count += 1)); dsdt_length=$table_length
            counts=$(occurrences "$blob")
            IFS=$'\t' read -r oem_hits patch_hits <<< "$counts"
            ((dsdt_oem += oem_hits, dsdt_patched += patch_hits))
            ;;
        53534454:PwrKey)
            ((pwrb_count += 1)); pwrb_hash=$hash
            [[ $blob == *"$F12_MACRO"* ]] && ((pwrb_macro_count += 1))
            [[ $blob == *"$F12_MAP"* ]] && ((pwrb_map_count += 1))
            ;;
        53534454:F5Prof)
            ((profile_count += 1)); profile_hash=$hash
            [[ $blob == *"$RKAE"* ]] && ((profile_rkae_count += 1))
            ;;
    esac
done < <(printf '%s\n' "$registry" | grep -Eo '<[[:xdigit:][:space:]]+>' | sed -E 's/[<>[:space:]]//g' | tr '[:upper:]' '[:lower:]')

if [[ $dsdt_count -ne 1 ]]; then
    echo "Q53 路由：unknown（可验证 DSDT 数量=${dsdt_count}；需要且只接受一张）。"
elif [[ $dsdt_length -ne 313021 ]]; then
    echo "Q53 路由：unknown（有效 DSDT 长度=${dsdt_length}；F1 路由目标为 313021 字节，不能据此确认）。"
elif [[ $dsdt_oem -eq 1 && $dsdt_patched -eq 0 ]]; then
    echo 'Q53 路由：stock（唯一 DSDT 中精确 OEM _Q53 签名出现一次）。'
elif [[ $dsdt_oem -eq 0 && $dsdt_patched -eq 1 ]]; then
    echo 'Q53 路由：patched（唯一 DSDT 中精确 _Q53 → F5BC 签名出现一次）。'
elif [[ $dsdt_oem -gt 0 || $dsdt_patched -gt 0 ]]; then
    echo "Q53 路由：conflict/ambiguous（OEM 签名=${dsdt_oem}，替换签名=${dsdt_patched}）。"
else
    echo 'Q53 路由：unknown（唯一 DSDT 中未见精确签名；不能据此判断表未加载）。'
fi

if [[ $pwrb_count -eq 1 ]]; then
    case "$pwrb_hash" in
        "$PWRB_090") pwrb_kind='已知 0.9.0 删除前 / 0.9.1 B 共用版'; pwrb_macro_count=1; pwrb_map_count=1;;
        "$PWRB_091_A"|"$PWRB_097") pwrb_kind='已知 0.9.1 A / 0.9.7 共用哈希';;
        "$PWRB_0928") pwrb_kind='已知 0.9.28 至 0.9.29 共用表（电源键映射不变）';;
        *) pwrb_kind='未知 SHA-256';;
    esac
    echo "PwrKey SSDT：唯一有效表；${pwrb_kind}；SHA-256=${pwrb_hash}"
    echo "PwrKey 特征：F12 宏标记=$([[ $pwrb_macro_count -eq 1 ]] && echo 有 || echo 未见)，F12 映射标记=$([[ $pwrb_map_count -eq 1 ]] && echo 有 || echo 未见)"
elif [[ $pwrb_count -eq 0 ]]; then
    echo 'PwrKey SSDT：unknown（未公开可验证的表；不等于未加载）。'
else
    echo "PwrKey SSDT：ambiguous（发现 ${pwrb_count} 张匹配表，不判定其映射）。"
fi

if [[ $profile_count -eq 1 ]]; then
    case "$profile_hash" in
        "$PROFILE_090") profile_kind='已知 0.9.0 旧版';;
        "$PROFILE_091_B") profile_kind='已知 0.9.1 B 版'; profile_rkae_count=1;;
        "$PROFILE_091_A") profile_kind='已知 0.9.1 A 版';;
        "$PROFILE_097") profile_kind='已知 0.9.7（RVER 15/F1SO）';;
        "$PROFILE_098") profile_kind='已知 0.9.8（RVER 16/F1SO）';;
        "$PROFILE_099") profile_kind='已知 0.9.9（RVER 17/F1PR）';;
        "$PROFILE_0910") profile_kind='已知 0.9.10（RVER 18/电池 A0）';;
        "$PROFILE_0911") profile_kind='已知 0.9.11（RVER 19/接电禅模式）';;
        "$PROFILE_0912") profile_kind='已知 0.9.12（RVER 20/A0 唤醒）';;
        "$PROFILE_0913") profile_kind='已知 0.9.13（RVER 21/原厂功耗对）';;
        "$PROFILE_0915") profile_kind='已知 0.9.15（RVER 22/切档中切换供电）';;
        "$PROFILE_0916") profile_kind='已知 0.9.16（RVER 23/强冷热键回读）';;
        "$PROFILE_0917") profile_kind='已知 0.9.17 至 0.9.23 共用表（RVER 24）';;
        "$PROFILE_0924") profile_kind='已知 0.9.24（RVER 25/OWIT）';;
        "$PROFILE_0925") profile_kind='已知 0.9.25（RVER 26/OSET）';;
        "$PROFILE_0926") profile_kind='已知 0.9.26 至 0.9.27 共用表（RVER 27/CBEG）';;
        "$PROFILE_0928") profile_kind='已知 0.9.28（RVER 28/80 空表）';;
        "$PROFILE_0929") profile_kind='已知 0.9.29（RVER 29/按需接管）';;
        *) profile_kind='未知 SHA-256';;
    esac
    echo "F5Prof SSDT：唯一有效表；${profile_kind}；SHA-256=${profile_hash}"
    echo "F5Prof 特征：RKAE 标记=$([[ $profile_rkae_count -eq 1 ]] && echo 有 || echo 未见)"
elif [[ $profile_count -eq 0 ]]; then
    echo 'F5Prof SSDT：unknown（未公开可验证的表；不等于未加载）。'
else
    echo "F5Prof SSDT：ambiguous（发现 ${profile_count} 张匹配表，不判定其方法）。"
fi

if [[ $pwrb_count -ne 1 || $profile_count -ne 1 ]]; then
    echo 'F12 双表映射：unknown/incomplete；至少一张表缺失或重复，不能据此判断未加载。'
elif [[ $pwrb_macro_count -eq 1 && $pwrb_map_count -eq 1 && $profile_rkae_count -eq 1 ]]; then
    echo 'F12 双表映射：两表标记成对出现（PwrKey 宏/映射与 F5Prof RKAE）。'
elif [[ $pwrb_macro_count -eq 0 && $pwrb_map_count -eq 0 && $profile_rkae_count -eq 0 ]]; then
    echo 'F12 双表映射：唯一有效的两表均未见 F12 宏、映射或 RKAE 标记。'
else
    echo "F12 双表映射：可见标记不成对，可能是部分配置（宏=${pwrb_macro_count}, 映射=${pwrb_map_count}, RKAE=${profile_rkae_count}）。"
fi

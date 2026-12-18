#!/usr/bin/env bash
# bengusa.pro visitor counts (BUWEB-125). Runs on the box as root, from the systemd timer.
# Reads the newest 14 rotated corp access logs plus today's, writes ONE totals report with no IP addresses.
# Nothing else is kept: no database, no temp copy of the log, no container logs.
set -euo pipefail
umask 077

# BUWEB-84: no login name or home path is written here. The site folder is found as the home folder that holds
# bengusa-corp-site (override: SITE_HOME in the service environment); its owner is the login the report is handed to.
SITE_HOME="${SITE_HOME:-}"
if [ -z "$SITE_HOME" ]; then
  while IFS= read -r h; do
    if [ -d "$h/bengusa-corp-site" ]; then SITE_HOME="$h"; break; fi
  done < <(getent passwd | cut -d: -f6)
fi
[ -n "$SITE_HOME" ] || { echo "site folder not found"; exit 2; }
SITE_USER="$(stat -c %U "$SITE_HOME/bengusa-corp-site")"
LOGDIR="$SITE_HOME/bengusa-corp-site/logs"
OUTDIR="$SITE_HOME/bengusa-corp-site/counts"     # outside www/ (the only web root), owner-only
OUTFILE="$OUTDIR/totals-latest.html"
# Install step 3 pins this to the image digest (docker inspect --format '{{index .RepoDigests 0}}').
IMAGE="${GOACCESS_IMAGE:-allinurl/goaccess:1.9.4}"

[ "$(id -u)" -eq 0 ] || { echo "run as root"; exit 2; }
install -d -m 0700 -o "$SITE_USER" -g "$SITE_USER" "$OUTDIR"
WORK="$OUTDIR/.working.$$"
trap 'rm -f "$WORK"' EXIT

# Rotated logs are access.log-YYYYMMDD (or .gz). Sort by name = oldest first; keep the newest 14,
# then today's live access.log. zcat -f reads plain and .gz files alike. Nothing is copied to disk.
files=()
while IFS= read -r f; do
  if [ -n "$f" ]; then files+=("$f"); fi
done < <(find "$LOGDIR" -maxdepth 1 -type f -name 'access.log-[0-9]*' | sort | tail -n 14)
if [ -f "$LOGDIR/access.log" ]; then files+=("$LOGDIR/access.log"); fi
if [ "${#files[@]}" -eq 0 ]; then echo "no log files yet"; exit 0; fi

# nginx log_format bengusa_corp:
#   $remote_addr [$time_local] "$request_method $bengusa_path" $status $body_bytes_sent "$bengusa_ua"
# Panels dropped: HOSTS (the visitor-IP list), geo, ASN, referrers (the log has none), remote user,
# cache status, vhosts. stderr goes to /dev/null on purpose: a parse error can quote a log line,
# and that line holds an IP.
set +e
zcat -f "${files[@]}" | docker run --rm -i \
  --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
  --tmpfs /tmp:size=16m --workdir /tmp \
  --memory 256m --log-driver none --user 65534:65534 \
  "$IMAGE" \
  --log-format='%h [%d:%t %^] "%m %U" %s %b "%u"' \
  --date-format='%d/%b/%Y' --time-format='%T' \
  --anonymize-ip --ignore-crawlers --no-query-string \
  --ignore-panel=HOSTS --ignore-panel=GEO_LOCATION --ignore-panel=ASN \
  --ignore-panel=REFERRERS --ignore-panel=REFERRING_SITES --ignore-panel=KEYPHRASES \
  --ignore-panel=REMOTE_USER --ignore-panel=CACHE_STATUS --ignore-panel=VIRTUAL_HOSTS \
  --ignore-panel=TLS_TYPE \
  -o html - > "$WORK" 2>/dev/null
rc=$?
set -e
if [ "$rc" -ne 0 ] || [ ! -s "$WORK" ]; then echo "goaccess failed rc=$rc (no report written)"; exit 1; fi

# Belt and braces (BUWEB-127): refuse to keep a report that holds any real visitor address.
# The old check refused anything shaped like a dotted quad, which tripped on browser versions
# (version numbers with four dotted parts). Now the check uses the addresses actually in the input logs:
# column 1 of every log line. Whole-word, exact-string match, so version strings are not caught.
# Fails closed: if no addresses can be read from the logs, the report is discarded.
# The address list lives only in a shell variable and a pipe; nothing is written to disk.
set +e
ips=$(zcat -f "${files[@]}" 2>/dev/null | awk '$1 ~ /[.:]/ {print $1}' | sort -u)
irc=$?
set -e
if [ "$irc" -ne 0 ] || [ -z "$ips" ]; then
  echo "could not read visitor addresses from the logs; report discarded"; exit 1
fi
set +e
grep -Fqw -f <(printf '%s\n' "$ips") "$WORK"
grc=$?
set -e
if [ "$grc" -eq 0 ]; then
  echo "visitor address found in report; report discarded"; exit 1
elif [ "$grc" -ne 1 ]; then
  echo "address check failed rc=$grc; report discarded"; exit 1
fi
# Second net: any IPv6-shaped text (3+ hex groups with colons) still fails the report.
if grep -Eq '([0-9A-Fa-f]{1,4}:){3,}[0-9A-Fa-f]{0,4}' "$WORK"; then
  echo "IPv6-shaped text found in report; report discarded"; exit 1
fi

chown "$SITE_USER:$SITE_USER" "$WORK"
chmod 0600 "$WORK"
mv -f "$WORK" "$OUTFILE"
# Only the totals file may live here.
find "$OUTDIR" -mindepth 1 ! -name 'totals-latest.html' -delete
echo "ok: $(wc -c < "$OUTFILE") byte report from ${#files[@]} log file(s)"

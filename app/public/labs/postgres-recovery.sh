#!/usr/bin/env bash
# A disposable PostgreSQL PITR drill. Run as your regular user with PostgreSQL 15+ server tools on PATH.
set -euo pipefail
for tool in initdb pg_ctl pg_basebackup psql; do
  command -v "$tool" >/dev/null || { echo "Install PostgreSQL server tools and add their bin directory to PATH (missing $tool)." >&2; exit 1; }
done
umask 077
root=$(mktemp -d /tmp/runeazy-pitr.XXXXXXXX)
source_dir="$root/source"
restored=''
cleanup() {
  if [[ -n "$restored" && -f "$restored/postmaster.pid" ]]; then pg_ctl -D "$restored" -m immediate -w stop >/dev/null || return; fi
  if [[ -f "$source_dir/postmaster.pid" ]]; then pg_ctl -D "$source_dir" -m immediate -w stop >/dev/null || return; fi
  rm -rf -- "$root"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
mkdir "$root/socket" "$root/archive" "$root/short"
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
export PGHOST="$root/socket" PGPORT=55432 PGUSER=lab PGDATABASE=postgres
sql() { psql -X -v ON_ERROR_STOP=1 -At -c "$1"; }
flush_archive() {
  local segment
  segment=$(sql 'SELECT pg_walfile_name(pg_current_wal_lsn())')
  sql 'SELECT pg_switch_wal()' >/dev/null
  for ((i=0; i<300; i++)); do
    [[ -f "$root/archive/$segment" ]] && return
    sleep .1
  done
  echo "Archive timed out on segment $segment." >&2
  return 1
}

initdb -D "$source_dir" --no-locale -A trust -U lab >/dev/null
cat >> "$source_dir/postgresql.conf" <<CONF
listen_addresses = ''
unix_socket_directories = '$root/socket'
port = 55432
wal_level = replica
archive_mode = on
archive_command = 'test -f "$root/archive/%f" || (cp "%p" "$root/archive/%f.part" && mv "$root/archive/%f.part" "$root/archive/%f")'
CONF
pg_ctl -D "$source_dir" -l "$root/source.log" -w start >/dev/null
sql "CREATE TABLE orders(id integer PRIMARY KEY, status text NOT NULL, total_cents integer NOT NULL); INSERT INTO orders VALUES (41, 'paid', 1200)" >/dev/null
echo "Taking a physical base backup before order 42 exists…"
pg_basebackup -D "$root/base" --checkpoint=fast --wal-method=none
sql "INSERT INTO orders VALUES (42, 'pending', 2950)" >/dev/null
sql "SELECT pg_create_restore_point('order_8')" >/dev/null
flush_archive
cp -R "$root/archive/." "$root/short/"
sql "UPDATE orders SET status='paid' WHERE id=42" >/dev/null
sql "SELECT pg_create_restore_point('order_10')" >/dev/null
sql 'DELETE FROM orders WHERE id=42' >/dev/null
sql "SELECT pg_create_restore_point('order_11')" >/dev/null
flush_archive
echo "Rows matching id 42 after deletion: $(sql 'SELECT count(*) FROM orders WHERE id=42')"
pg_ctl -D "$source_dir" -m fast -w stop >/dev/null

echo "Recover paid order 42 (2950 cents). At point 8 the order was pending, at 10 it was paid, at 11 it was deleted."
while true; do
  read -r -p "Archive (short through 8 / full through 11) [short/full]: " choice || exit 1
  case "$choice" in short) archive="$root/short";; full) archive="$root/archive";; *) echo "Choose short or full."; continue;; esac
  read -r -p "Named restore point [8/10/11]: " target || exit 1
  case "$target" in 8|10|11) ;; *) echo "Choose 8, 10 or 11."; continue;; esac
  restored=$(mktemp -d "$root/restore.XXXXXXXX")
  cp -R "$root/base/." "$restored/"
  touch "$restored/recovery.signal"
  cat >> "$restored/postgresql.auto.conf" <<CONF
archive_mode = off
restore_command = 'cp "$archive/%f" "%p"'
recovery_target_name = 'order_$target'
recovery_target_action = 'promote'
hot_standby = off
CONF
  promoted=false
  if pg_ctl -D "$restored" -l "$restored/restore.log" -w start >/dev/null 2>&1; then
    for ((i=0; i<300; i++)); do
      if [[ "$(sql 'SELECT pg_is_in_recovery()' 2>/dev/null)" == f ]]; then promoted=true; break; fi
      [[ -f "$restored/postmaster.pid" ]] || break
      sleep .1
    done
  fi
  if [[ "$promoted" != true ]]; then
    tail -6 "$restored/restore.log"
    echo "Recovery could not reach order_$target. Inspect archive coverage and retry from the base."
    if [[ -f "$restored/postmaster.pid" ]]; then pg_ctl -D "$restored" -m fast -w stop >/dev/null; fi
    continue
  fi
  echo "Restore completed. Query orders for id, status and total_cents of order 42."
  echo "Example: SELECT id, status, total_cents FROM orders WHERE id = 42;"
  while true; do
    read -r -p "SQL (or type retry to select another target): " query || exit 1
    [[ "$query" == retry ]] && break
    if rows=$(PGOPTIONS='-c default_transaction_read_only=on' sql "$query"); then
      echo "${rows:-(0 rows)}"
      if [[ "$rows" == '42|paid|2950' && "$(sql 'SELECT status FROM orders WHERE id=42')" == paid ]]; then
        echo "Verified restored order 42, paid, 2950 cents."
        exit 0
      fi
      echo "The paid row has not been verified. Check the query or retry recovery."
    fi
  done
  pg_ctl -D "$restored" -m fast -w stop >/dev/null
done

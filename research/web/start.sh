#!/bin/sh
# On the web there must be a password: without one the researcher's side would be closed to everybody or open to the proxy.
set -e
if [ -z "$Baton__Password" ]; then
  echo "Set BATON_PASSWORD (at least 12 characters)." >&2
  exit 1
fi
# Without a case file the bundled sample starts, so that the first visit shows a working site.
[ -f /data/vakalar.json ] || cp /app/Study/sample-study.json /data/vakalar.json
exec dotnet Baton.Api.dll

#!/bin/sh
cd "$(dirname "$0")" || exit 1
exec /usr/bin/open -a Safari "$PWD/index.html"

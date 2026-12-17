#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p PrismLink.swiftpm
cp ios/Package.swift ios/Receiver.swift index.html PrismLink.swiftpm/
/usr/bin/open -a Xcode PrismLink.swiftpm

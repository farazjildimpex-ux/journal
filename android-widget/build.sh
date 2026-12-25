#!/bin/bash
# Builds journal-note.apk on Ubuntu: apt install aapt apksigner zipalign dalvik-exchange libandroid-23-java
# KEY is the signing key. It is never kept in this folder. An update must be signed with the same key.
set -e; cd "$(dirname "$0")"; : "${KEY:?set KEY to the keystore path}"; : "${KEYPASS:?set KEYPASS}"
A=/usr/lib/android-sdk/platforms/android-23/android.jar; O=$(mktemp -d); mkdir -p $O/gen $O/cls
aapt package -f -m -J $O/gen -M AndroidManifest.xml -S res -I $A -F $O/a.apk
javac -nowarn -source 8 -target 8 -encoding UTF-8 -bootclasspath $A -d $O/cls $(find src $O/gen -name '*.java')
dalvik-exchange --dex --min-sdk-version=23 --output=$O/classes.dex $O/cls
(cd $O && aapt add a.apk classes.dex >/dev/null); zipalign -f 4 $O/a.apk $O/b.apk
apksigner sign --ks "$KEY" --ks-pass env:KEYPASS --min-sdk-version 23 --out journal-note.apk $O/b.apk; rm -f journal-note.apk.idsig; rm -rf $O

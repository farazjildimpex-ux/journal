# Journal Note: the Android widget

A small Android app with one Home screen widget: Note, Follow-up and a pencil. Note and Follow-up ask for the title and then the note with the phone's own voice typing, then open Journal at `/app?go=quick#t=...&n=...&f=1` with the form filled in. The pencil opens the empty form.

It holds no login and saves nothing itself: Journal, where the person is signed in, does the saving. The words travel after `#`, so they are not sent to the web server before they are saved.

Build: `KEY=/path/to/key.p12 KEYPASS=... ./build.sh` (Ubuntu packages are named in the script). Raise `versionCode` for each new version. The signing key is not in this repository. A build signed with another key installs only after the old one is removed.

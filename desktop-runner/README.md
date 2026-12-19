# Desktop runner direction

The first release uses the local Express process as the desktop-side runner. It binds only to `127.0.0.1`, runs project processes on the same computer, and exposes only authenticated project-specific start/stop/log routes. A packaged tray application with device registration and remote relay is a later milestone; do not expose this local server to the public internet.

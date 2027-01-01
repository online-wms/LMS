# LMS v2.2.12

This repository contains the Windows x64 Electron app, the server-backed browser app, Excel generation code, customer and process catalogs, and build and test files. See LICENSE and LMS-Guide.md.

## Online LMS

Use Node.js 24 and pnpm 11.25.0. Run `pnpm install --frozen-lockfile`, `pnpm test`, `pnpm test:online`, and `pnpm run build:online`. Deploy `dist-online/`, `server/database.mjs`, `server/index.mjs`, and `electron/shiftTime.mjs` with the same directory layout. Run `node server/index.mjs` from the deployment directory.

Set `LMS_DATA_DIR` to a persistent, access-restricted directory outside the deployed code. Set `LMS_ADMIN_PASSWORD` through the host’s secret mechanism on the first start. The server creates `Admin` once and asks for a new password at first sign-in. Subsequent restarts use the account already stored in SQLite. Remove the bootstrap secret after initialization. On WMS-Server, proxy a dedicated private Tailscale HTTPS port to the LMS loopback listener. The listener defaults to `127.0.0.1:3000`. `PORT` selects another backend port. GitHub stores the source and releases. The Node server runs on WMS-Server.

Admin can create users and download `lms-audit.jsonl` from Administration. Each account can open CAL01, VAN01, and VAN02. Saves record the account name and server timestamp in UTC. The log includes before and after values for shifts and daily adjustments and identifies other changed data sections. Concurrent saves check the workspace revision before accepting a change. If a save conflicts, reload the workspace and reapply the rejected change. Back up the SQLite database using SQLite’s backup mechanism or stop the application before copying its database files. The database holds accounts, workforce data, and the audit log.

## Release numbering

For each production release, fetch the latest tags with `git fetch origin --tags` and run `pnpm run release:next`. This increments the patch number once, updates the app version and documentation, and refuses to prepare a second version while the first is untagged. Normal builds keep the same version.

Write [the release notes](RELEASE_NOTES.md) for the team before each release. Replace the previous update with the current date, changes and operating instructions. Keep the versioned title. Use headings (`##`, `###`), paragraphs, bullets (`- `) and bold text. Preview the Word copy with `python scripts/release-notes.py vX.Y.Z release` using python-docx 1.2.0 and the actual version.

For every LMS update, run both test suites and build the online and desktop web bundles. Exercise the changed workflows in a signed-in test instance with synthetic records before publishing. Push the release commit and matching version tag to GitHub. Back up the current deployment, update the live LMS server and verify the local and public health endpoints, served assets, browser version and database integrity. Include the verified Word release notes with every release. GitHub Actions generates the Word file, attaches it to a draft release, downloads it and verifies the bytes before publishing. Check the workflow and the published download. If an upload fails, rerun the workflow for the same tag. Keep the app, GitHub release and Word file on the same version.

## Build on Windows

1. Extract the ZIP to a short local path, such as C:\Dev\LMS. Open PowerShell in the folder containing package.json.
2. Install Node.js 24 x64 and pnpm 11.25.0. The release was built with Node.js 24.24.0. The first install and packaging run require internet access to download dependencies, Electron and packaging tools.
3. Run the following commands one at a time. Stop if any command fails.

~~~powershell
pnpm install --frozen-lockfile
pnpm test
pnpm run build
pnpm exec electron-builder --win msi --config.electronDist=node_modules/electron/dist
~~~

The unsigned installer is release/LMS-v2.2.12-Windows-Setup.msi. The unpacked application is release/win-unpacked/LMS.exe. The package command does not publish or install the build.

## Development

After building, use pnpm run electron to launch the desktop app. It uses the existing LMS data location. Export a backup before testing with live data or use a separate Windows user. For UI development, pnpm run dev starts Vite. The desktop app checks online-wms/LMS for updates.

- src/planView.js and src/namePicker.js control Shift Plan entry and the associate picker.
- src/planMatch.js calculates process actuals. src/planExcel.js generates the plan workbook.
- src/clock.js, src/policy.js, src/attendance.js and src/timesheet.js process clock reports.
- electron/ contains desktop startup, local storage and updates. package.json holds the MSI settings.

The installer targets Windows. The original package manifest also lists legacy Android and standalone browser tasks. Those projects and private seed-generation inputs are outside this bundle. No attendance database, employee imports, backups, node_modules or installed binaries are needed. The Excel template is already included in src/template.json.

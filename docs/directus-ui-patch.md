# Directus Studio patches and extension toolchain

The Compose services build `ura-directus:12.7.0-ura.2` from the official Directus 12.7.0 image. Its API, database migrations and permissions are unchanged. The native page builder's **Create New** menu uses the collection list that Directus already filters by create permission. **Add Existing** and the displayed blocks keep their original behavior.

The visual HTML editor strips inline text and background colors from clipboard
HTML. ProseMirror handles normal paste, while Studio reads the clipboard
separately for its comparison dialog and toolbar. The patch checks the editor
bundle hash and all three insertion points. It leaves raw HTML editing, plain
text and saved records alone. Website sanitization remains independent.

PR builds test the compiled image offline with Chrome. To repeat locally, run
`node scripts/verify-studio-paste.mjs <patched-dist-assets-directory>` with
Playwright Chromium installed. The test exposes private helpers in memory only.

## Why a local image is needed

In [the upstream 12.7.0 component](https://github.com/directus/directus/blob/v12.7.0/app/src/interfaces/list-m2a/list-m2a.vue), the menu condition checks `createCollections`, but the menu's loop renders `allowedCollections`. This exposes drawers that ordinary Editors cannot successfully create or publish. The correction changes that one loop to `createCollections`; it does not grant or revoke permissions.

Studio 19.2.0 loads the picker from a separate router chunk. The patch verifies
the package version, SHA-256 hashes of the entry and router, and the import
linking them. It changes exactly one loop and verifies the resulting checksum
before writing files. Every JavaScript chunk receives a new URL. The build
updates imports and HTML together so cached modules cannot mix with new ones.
CI verifies the entry-to-router link, both picker lists and the five shared
extension dependencies using the real API resolver.

When upgrading Directus, review the picker and paste behavior independently.
Remove each override once upstream handles it. Review the source and built
assets before updating checksums and refresh chunk URLs for each patch revision.
Reload open Studio tabs after deployment.

## Extension dependency compatibility

Both packages use the Directus extensions SDK 18.1.2 with Vue 3.5.43 to
match its theme peer. The SDK now resolves Unhead 3.4.1 without the previous
override. The scoped Vite and semver overrides update the SDK's exact pins.
All three packages use css-what 8.1 or later within major 8 for SVG processing.
Recheck these overrides when upstream dependencies change.

Run `npm run build:extensions` to check SDK exports, computed theme links,
disposal, unsafe-link filtering and bundle contents after clean installs.
Check the menu with both Editor and Trusted Designer permissions on upgrades.
Only Trusted Designers should see the custom code and embed creation options.

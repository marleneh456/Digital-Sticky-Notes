# Digital Sticky Notes — Device Sync

## Deploy the website

This is the original static website plus `device-sync.js`. Copy the contents of this folder into the existing GitHub Pages project (including the icon folder), commit, and push. Keep your existing `.git` directory and the same Pages publishing source. No Actions workflow, Python server, paid service, or app installation is needed. Wait for your usual GitHub Pages deployment to finish, then open the existing HTTPS Pages URL.

## One-time setup for private board data

1. Go to https://github.com/new and create a **separate private** repository, for example `sticky-notes-data`. Initialize it with a README. Leave GitHub Pages disabled in this repository. Do not use the public website repository for data.
2. Go to https://github.com/settings/personal-access-tokens/new (fine-grained personal access tokens). Name the token, choose an expiration, select your account as resource owner and **Only select repositories**. Select `sticky-notes-data` only. Under repository permissions, set **Contents: Read and write**. Metadata read access is automatically included. Generate and privately copy the token. Use separate restricted tokens for each device if preferred. Do not put a token in a source file, commit, screenshot, chat, or public repository.
3. On the device with your existing boards, open the deployed website, select **Device Sync**, enter `your-github-username/sticky-notes-data`, enter the token, and press **Connect**. The first sync creates the private `sticky-board-sync-v1.json` file. Check the successful status. Download a local backup if your boards are important.
4. On your iPhone, open exactly the same Pages URL in Safari, select **Device Sync**, enter the same repository and a valid restricted token, and connect. An empty device receives the existing board. If both devices already contain different boards, choose which version to keep only after backing up the local copy if needed.
5. Use **Sync Now** to check immediately. Automatic sync checks every 30 seconds while connected, online, and visible; it also checks after reconnecting to the internet or returning to the page. Incoming changes may wait until a selected note is deselected; tap a blank area of the board. Use **Fit Board** to see wide boards on smaller screens. Collapse the original toolbar for more room.

## Storage and privacy

- The site still saves edits locally using its original storage. Synchronization uses the GitHub REST API over HTTPS, rather than a new hosting provider. Your laptop does not need to stay running for the phone to retrieve already-synced data.
- Access tokens are held in the page's memory, not stored by the website in localStorage, IndexedDB, or source code. Re-enter the token after a reload or closing the page. Revoke an exposed token immediately. Only enter tokens on the HTTPS version of your own trusted website; scripts running on a page can potentially access credentials entered into it.
- GitHub retains commit history. The data repository is private but not end-to-end encrypted. Do not make it public, enable Pages there, or put sensitive secrets in notes. Each changed snapshot makes a commit; repeated large updates can grow repository history. No commit is made when data is unchanged.
- Sync includes all board objects, original image/GIF bytes, wallpapers, rich-text runs, positions, sizes, and rotations. Device zoom, open editor position, current board and UI state are local preferences, not shared. PNG/GIF downloads work as before.
- The maximum synchronized or backed-up snapshot is 24 MiB including base64 overhead (roughly 18 MiB of binary media before metadata). Large local boards may exceed this limit; the app reports an error and leaves local data in place. The site's original local-storage limits also remain.
- This is whole-board snapshot sync, not Google Docs-style simultaneous editing. If both devices change the data before syncing, neither version is automatically overwritten. Save a local backup, then choose **Keep this device** or **Use GitHub copy**. GitHub's file SHA guards writes against concurrent updates. Use one active tab per device. Automatic sync is best-effort, not guaranteed while Safari is in the background or the screen is locked. Offline edits are saved while the website is open and loaded; sync requires internet. A fresh offline visit is not guaranteed.
- **Download Local Backup** saves a private JSON snapshot with original media. **Restore Backup** imports one on the current device after confirmation and pauses automatic sync so you can review it. The next manual sync may publish the restored data or prompt for a conflict choice. Keep backups private.

## Verification

The update was checked with JavaScript syntax checks and two isolated Chromium sessions using a simulated GitHub API and storage. Tested: first upload, empty-device download, rich text and GIF data transfer (including a snapshot over 1 MB), updates in both directions, simultaneous-edit conflict protection, choosing the remote copy, mobile board fit, refusal of public repositories, and token not saved in persistent storage. Real GitHub authentication, a live deployment, native IndexedDB integration in the isolated test, and physical iPhone Safari were not verified. Follow the setup above and test with a small non-sensitive note first.

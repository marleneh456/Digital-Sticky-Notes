DIGITAL STICKY NOTES — LOCAL DEVICE SYNC
=======================================
Free, self-hosted synchronization using your Windows laptop and your iPhone.
All existing note, text, wallpaper, image, GIF and export tools remain available.

1. FIRST: BACK UP YOUR CURRENT BOARDS (if you already use the website)
   Browser storage is specific to the exact website address. The new LAN site
   cannot automatically read the old GitHub Pages site's saved notes.
   - Update your original GitHub Pages project with the six web files in this
     ZIP: index.html, style.css, script.js, board-export.js, sync.js, sync.css.
     Keep the icon folder. Do NOT upload private-sync-data or backup files.
   - After deployment, open your original GitHub Pages address in the browser
     that has your saved notes. Click Device Sync > Download board backup.
     Save the .stickybackup.json file somewhere private. It includes images/GIFs.
   - If you have separate notes on your iPhone, export a separate backup there.
     Imports replace all boards; this version does not merge two board collections.
   - If your existing site is a local file, replace its web files in the same
     folder and open it in the same browser; file-origin storage can vary.

2. START THE SERVER ON WINDOWS 11
   - Extract this ZIP to a folder you own (e.g. Documents/Digital-Sticky-Notes).
   - Python 3.9+ is required on the laptop. If not installed, install free Python
     from https://www.python.org/downloads/ and enable Add Python to PATH.
     No pip packages, accounts, cloud service or mobile apps are required.
   - Double-click Start Sync Server.bat. Keep its window open.
   - If Windows Firewall asks, permit access on PRIVATE networks only. Do not
     permit public-network access. Do not set up router port forwarding.
   - The window displays the laptop address, one or more LAN addresses, and a
     unique access code. The laptop can open http://localhost:8765/.
   - If port 8765 is in use, open Command Prompt in this folder and run
     py -3 server.py --port 8766 (or python server.py --port 8766).

3. MIGRATE AND CONNECT THE LAPTOP FIRST
   - Open the laptop address. Device Sync > Import board backup. Choose your
     existing backup if you have one, then confirm replacement. Skip if new.
   - Enter the access code printed in the server window and click Connect.
   - Wait for Synced. If the server already has boards, review the conflict
     choices before replacing anything. Download backups of both copies first.

4. CONNECT YOUR IPHONE
   - Join the same private Wi-Fi network as the laptop. In Safari, type the
     LAN address shown in the server window (e.g. http://192.168.1.25:8765/;
     this is an example, use your own address). Include http:// and the port.
   - Click Device Sync, enter the same access code, and Connect. An empty
     device automatically receives the shared boards. If it already has boards,
     choose a copy only after backing up each one.
   - Edit a note on either device and wait a few seconds. The other device
     receives updates automatically when not actively editing. Close/deselect
     an open note editor to receive incoming changes, or use Sync Now.
   - The access code is saved on that browser until Disconnect. Don't share it.

5. OFFLINE / CONFLICTS / BACKUPS
   - Open pages can be edited while disconnected. Local browser storage saves
     changes, which are offered to the server upon reconnection. A full offline
     reload of the HTTP LAN website is not guaranteed; no service worker is used.
   - If two devices edit independently from the same revision, the server rejects
     stale writes. Device Sync shows a conflict, with a choice of the server's
     copy or this device's copy. Export both backups before choosing. This is
     whole-board synchronization, not live collaborative character-level merging.
   - The server retains the latest four saved snapshots in SQLite. A separate
     downloadable backup is recommended. Back up private-sync-data with server
     stopped; the folder contains your notes, images and access code.
   - Each sync/backup supports up to 128 MiB of JSON including base64 image data;
     actual media capacity is smaller. Browser storage limits can be lower.
   - Layout coordinates are preserved; different screen sizes may show only a
     portion of a large board. Use existing zoom controls. Zoom is device-local.
   - No internet access is required after installing Python, but devices must be
     able to reach the laptop on the same LAN. Guest Wi-Fi isolation may block it.
   - Laptop must be awake and server running. Stop via Ctrl+C. Restarting retains
     the same data/code. If IP changes, use the new address on your phone.
   - HTTP is unencrypted. Only use trusted private Wi-Fi, not public networks.
     The server is not designed for internet hosting. No external sync or relay.
     Keep private-sync-data and JSON backups out of GitHub and public folders.

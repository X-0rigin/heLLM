# Local managed-policy testing (macOS)

Test managed enrolment against a local backend, without a Web Store listing or an MDM.
This file is for contributors. It uses Google Chrome stable on macOS.

## Dev extension ID

```
jepdpmnmkjmfelcpekkpomedmmhgalio
```

`npm run dev` in `extension/` prints this ID. It comes from the public key in
`extension/dev-key.mjs`, which `build.mjs` adds to `dist-dev/manifest.json` in dev builds
only. Production builds carry no key, so the Web Store assigns the real ID.

## 1. Build and load the extension

```bash
cd extension && npm run dev
```

Open `chrome://extensions`, turn on Developer mode, and remove any earlier unpacked
copy. Choose **Load unpacked**, select `extension/dist-dev`, and check that the card shows
the ID above. The ID change means a new, empty extension storage.

## 2. Start the backend and create a key

Run `npm run dev` in `backend/` and `dashboard/`. Sign in at `http://localhost:5173` as
an admin, open **Settings**, then **Enrolment**, and create a key. It is shown once.

Your Chrome profile's email must belong to an active user in that org. Add it under
**Users** if needed. Enrolled sessions cannot open the console, so if that email is your
admin account, keep using your password there.

## 3. Write the managed policy

Chrome reads an extension's policy from a preference domain named after its ID. It only
treats the values as managed when they are in the system's Managed Preferences folder,
which needs `sudo`.

```bash
EXT_ID=jepdpmnmkjmfelcpekkpomedmmhgalio
ENROLMENT_KEY='paste-the-key-here'
PLIST="/Library/Managed Preferences/$USER/com.google.Chrome.extensions.$EXT_ID.plist"

sudo mkdir -p "/Library/Managed Preferences/$USER"
sudo tee "$PLIST" >/dev/null <<PLIST_EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>enrolment_key</key>
  <string>$ENROLMENT_KEY</string>
  <key>api_base</key>
  <string>http://localhost:3000/api</string>
</dict>
</plist>
PLIST_EOF
sudo chown root:wheel "$PLIST"
sudo chmod 644 "$PLIST"
plutil -lint "$PLIST"
sudo killall cfprefsd
```

Quit Chrome fully with Cmd+Q and reopen it. macOS can remove files from this folder on
restart or when an MDM profile syncs, so rerun this step if the policy disappears.

## 4. Confirm it

1. Open `chrome://policy` and select **Reload policies**.
2. Find the section for heLLM Guard, or for the ID above. It should list `enrolment_key`
   and `api_base` with status OK. The page shows the key in plain text, so don't share
   screenshots of it.
3. On `chrome://extensions`, open the extension's **service worker** console and run:

   ```js
   await chrome.storage.managed.get()
   await chrome.storage.local.get(['hellm_auth_kind', 'hellm_enrol_state'])
   ```

   The first call returns both values. The second should show `hellm_auth_kind: 'enrolled'`.
4. Open the extension popup. It should show your org and "Managed by your organisation",
   with no Sign Out or Change Password.

## Troubleshooting

| Symptom | Check |
|---|---|
| No section in `chrome://policy` | The ID on the extension card must match the file name. Rerun `sudo killall cfprefsd` and fully restart Chrome. |
| `hellm_enrol_state` has `blocked_code: enrol_unknown_email` | The profile email is not an active user in the key's org. |
| `blocked_code: enrol_invalid_key` | The key was revoked or mistyped. |
| `blocked_code: no_profile_email` | Chrome has no signed-in profile. Sign in, then restart Chrome. |
| `attempts` keeps rising | The backend is not reachable on port 3000. |

A refused enrolment is retried on the next Chrome startup or policy change.

## Remove it

```bash
sudo rm "/Library/Managed Preferences/$USER/com.google.Chrome.extensions.jepdpmnmkjmfelcpekkpomedmmhgalio.plist"
sudo killall cfprefsd
```

Then restart Chrome.

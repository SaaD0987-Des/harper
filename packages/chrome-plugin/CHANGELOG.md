# CHANGELOG

```txt
Summary
  1. document grouping follow 'SemVer2.0' protocol
  2. use 'PATCH' as a minimum granularity
  3. use concise descriptions
  4. type: feat \ fix \ update \ perf \ remove \ docs \ chore
  5. version timestamp follow the yyyy.MM.dd format
```

## 3.4.11 [2026.12.24]

- fix: attach the suggestion popup inside a modal dialog when the text box is inside one (LinkedIn composer), so clicks are not blocked by the dialog; move the popup when the attachment target changes

## 3.4.10 [2026.12.24]

- fix: if an editor prevents beforeinput but does not change the text (LinkedIn/Quill), fall back to execCommand insertText and direct range replacement, verifying the text actually changed

## 3.4.9 [2026.12.24]

- fix: Quill editors (LinkedIn post composer) apply fixes through beforeinput insertReplacementText like Slate/CKEditor; generic contenteditable tries beforeinput first

## 3.4.8 [2026.12.24]

- fix: extension CSP connect-src now allows GitHub/jsDelivr so the update check and download are not blocked

## 3.4.7 [2026.12.24]

- fix: update check shows installed version immediately, falls back to jsDelivr mirror, and shows the real error

## 3.4.6 [2026.12.24]

- fix: suggestion rows and popup buttons (Dismiss, Use rewrite, Fix All) act on mousedown before any popup close can swallow the click

## 3.4.5 [2026.12.24]

- feat: in-extension update in Harper settings (Check for update / Update now) downloads the latest fork build from GitHub Releases and installs it into the extension folder, then reloads; folder choice is remembered after the first time

## 3.4.4 [2026.12.24]

- feat: unpacked installs check the SaaDi fork on GitHub for a newer version and show a NEW badge on the Harper icon (unpacked extensions never auto-update; download the new build, replace folder files, Reload)

## 3.4.3 [2026.12.24]

- fix: applying a suggestion / Use rewrite / Fix All in rich editors such as LinkedIn create-post now uses a real editing operation on the selected span, focusing the editable root, instead of direct DOM text mutation the editor reverts

## 3.4.2 [2026.12.24]

- fix: shadow-DOM fields (e.g. Reddit search) are no longer discarded after detection; highlights render above search overlays/modals
- fix: every typing/search box is auto-detected on focus, click, keystroke and paste, and the focused field is re-checked every second

## 3.4.1 [2026.12.24]

- feat: enabled by default on every site; search/text/email/url/tel inputs, combobox/textbox fields, spellcheck=false fields and shadow-DOM fields are scanned
- feat: grammar, spelling, punctuation and clarity rule groups enabled in the fresh-install default config
- feat: suggestion popup shows the full corrected sentence with one-click "Use rewrite" and "Fix All"

## 0.0.0 [2025.04.07]

- feat: initial
- feat: generator by ![create-chrome-ext](https://github.com/guocaoyi/create-chrome-ext)

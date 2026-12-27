# Working on Folio

## What is where

| Path | Content |
| --- | --- |
| `windows/` | The desktop app for Windows and Ubuntu. `src/` is the window (React), `desktop/` the part that runs in Electron |
| `iphone/` | The web app for the iPhone (React) |
| `android/` | The Android app. `app/` is its part in Java, `web/` has the few files of the window that differ from the iPhone app |
| `examples/` | A small paper for the tests and the script that makes it |
| `docs/` | This page and the pictures of the README |
| `pc.mjs` | Runs the common steps for all apps |

The desktop app and the iPhone app grew from the same source. They differ in storage, sound, library and packaging, so they are separate projects. Some files are the same in both, see [Shared files](#shared-files). The Android app shows the window of the iPhone app. So a change in `iphone/src/` often changes both.

## Set up, run and build

Install Node.js 22.13 or newer with npm. Keep a few GB free for packages, Electron and builds. Then run these commands in the main folder.

| Command | What it does |
| --- | --- |
| `node pc.mjs setup` | Installs the npm packages |
| `node pc.mjs test` | Runs the unit tests and builds the desktop app and the iPhone app |
| `node pc.mjs desktop` | Starts the desktop app with a separate library in `.dev-data/` |
| `node pc.mjs web` | Starts the iPhone app at `http://127.0.0.1:5173/` and reloads it after changes |
| `node pc.mjs build-web` | Builds the iPhone app in `iphone/dist/` |
| `node pc.mjs preview` | Shows this build at `http://127.0.0.1:4437/` |
| `node pc.mjs package` | Makes the Windows installer and ZIP in `windows/release/` |
| `node pc.mjs package-ubuntu` | Makes the Ubuntu package there, also on Windows |
| `node pc.mjs android` | Installs a test version of the Android app on a connected phone or an emulated one. It is called Folio Test and has its own library |
| `node pc.mjs package-android` | Makes the Android package in `android/release/` |

The first build downloads the voices from Hugging Face into `.cache/` and compares them with fixed checksums. Voice files in a folder `models/` next to `pc.mjs` are used instead if they are there. Close the test app before you build again, because it keeps files open.

The two commands for Android also need a JDK, version 17 or newer, and the [command line tools of the Android SDK](https://developer.android.com/studio#command-line-tools-only) with these packages: `platform-tools`, `platforms;android-37.0` and `build-tools;37.0.0`. Set `JAVA_HOME` and `ANDROID_HOME` to the two folders. Gradle and the libraries are downloaded by the first build.

If you use npm directly, set `ONNXRUNTIME_NODE_INSTALL=skip` before you install the packages in `windows/desktop`, which avoids a large download for graphics cards. `ELECTRON_RUN_AS_NODE` must not be set. `pc.mjs` takes care of both. The version of the desktop app is in `windows/desktop/package.json`. The one in `windows/package.json` has no meaning.

Connect the test app only to a folder for testing. It changes the files in a real library like any other Folio.

## Code

| Topic | Files in `windows/` and in `iphone/` |
| --- | --- |
| Window, navigation | `src/main.jsx`, `src/style.css` |
| Open papers, tabs and full screen | `src/Tabs.jsx`, `src/tabs.css`, `src/Pages.jsx` |
| Reader and PDF view | `src/Reading.jsx`, `src/Pages.jsx` |
| Text of a paper and what is read aloud | `src/library.js`, `src/paper.js`, `src/paragraphs.js` |
| Link between shown text and saved numbers | `src/places.js` |
| Titles and names of papers | `src/titles.js` |
| Highlights and positions of several devices | `src/records.js` |
| Player and sentences | `src/Narrator.jsx`, `src/audio.js`, `src/passages.js` |

| Only in the desktop app | Files in `windows/` |
| --- | --- |
| Program window and file access | `desktop/main.cjs`, `desktop/preload.cjs`, `desktop/library-ipc.cjs`, `desktop/library.cjs` |
| Library | `src/LibraryDialog.jsx`, `src/shelf.js`, `src/shelf.css` |
| What is different on Ubuntu | `desktop/system.cjs`, and `ubuntu` in `src/desktop.js` |
| Google Drive on Ubuntu | `desktop/google.cjs`, `desktop/google/`, `src/GoogleSetup.jsx` |
| Narrator | `desktop/narrator.cjs`, `desktop/engine.cjs`, `desktop/speech-text.cjs`, `desktop/models.json`, `scripts/desktop-voice.mjs` |
| Packages | `desktop/electron-builder.yml`, `desktop/verify.cjs`, `scripts/ubuntu.mjs`, `desktop/ubuntu/` |

| Only in the iPhone app | Files in `iphone/` |
| --- | --- |
| Library and sync | `src/Library.jsx`, `src/books.css`, `src/cloud.js`, `src/sync.js`, `src/names.js`, `src/storage.js` |
| Google Drive | `src/google.js`, `public/auth.html`, `public/auth.js` |
| OneDrive | `src/drive.js`, `public/auth.html` |
| Voices | `src/voice.worker.js`, `src/voices.js`, `src/pronunciation.js`, `src/kokoro.json`, `src/voice.json` |
| Listening with the screen locked | `src/background.js` |
| What the Android app replaces | `src/platform.js` (sharing, saving, media buttons, fonts), `src/store.js` (PDFs), `src/engine.js` and `src/voices.js` (speech), `src/microsoft.js` (sign-in), `src/guides.jsx` (texts) |
| Offline use | `scripts/assets.mjs`, `scripts/offline.mjs`, `scripts/sw.js`, `public/manifest.webmanifest` |

| Only in the Android app | Files in `android/` |
| --- | --- |
| Window, back button, keyboard, choosing and saving files | `MainActivity.java` |
| The files of the page, links | `Site.java` |
| The connection between the page and Java | `Bridge.java`, `Folio.java`, `web/native.js`, `web/platform.js` |
| PDFs, also from and for other apps | `Papers.java`, `OpenActivity.java`, `Outgoing.java`, `web/store.js` |
| Voices | `Speech.java`, `Voices.java`, `DeviceVoices.java`, `VoicePack.java`, `web/engine.js`, `web/voices.js` |
| Listening with the screen off, media buttons | `Narration.java` |
| Sign-in to Google and Microsoft | `SignIn.java`, `Waiting.java`, `web/signin.js`, `web/microsoft.js` |
| Texts | `web/guides.jsx` |
| Package | `app/build.gradle`, `app/src/main/AndroidManifest.xml`, `web/vite.config.mjs`, `scripts/` |

The Java files are in `app/src/main/java/io/github/asifsiddique64/folio/`.

A file in `android/web/` replaces the one with the same name in `iphone/src/`. `vite.config.mjs` does that for everything that a file of the iPhone app imports. Both have to offer the same functions, so change them together.

### Shared files

These files have to be the same in `windows/` and `iphone/`, because both apps read each other's highlights and positions:

- in `src/`: `paper.js`, `paragraphs.js`, `places.js`, `records.js`, `passages.js`, `titles.js`, `Reading.jsx`, `Pages.jsx`, `Tabs.jsx`, `tabs.css`
- in `tests/`: `paragraphs.test.js`, `titles.test.js`, `tapping.js`, `paging.js`

`windows/desktop/google/google.js`, `windows/desktop/google/names.js` and `windows/tests/google-fake.js` are copies of files in `iphone/`. A unit test compares them. Change the original, then copy it.

## Rules that protect people's papers

An update must never lose papers, highlights or positions.

- **Names.** Keep the product name `Folio`, the app ID `app.folio.paperreader`, the address `folio://reader/`, the data folders and `deleteAppDataOnUninstall: false`. On Ubuntu keep the package name `folio-paper-reader`, the folder `/opt/Folio` and `folio.desktop`, which is also the `desktopName` in `desktop/package.json`. In the iPhone app keep the manifest ID `/`. In the Android app keep the application ID `io.github.asifsiddique64.folio`, the address `https://appassets.androidplatform.net/` and the key that signs the package. With another ID or key Android does not accept a package as an update, and with another address the page starts with an empty storage.
- **Browser storage.** Papers are in the IndexedDB `folio-papers`, store `files`, with the SHA-256 digest of the PDF as key. Local storage has `folio:list`, `folio:folders`, `folio:last`, `folio:settings`, `folio:drive`, `folio:google`, `folio:google-request` and one entry for each paper. A `folio:drive` without `provider` is OneDrive. On Android the local storage is the same, with `folio:microsoft` for the sign-in to OneDrive. The PDFs are files of the app there, `files/papers/<SHA-256 of the PDF>.pdf`.
- **Reading data.** `_Folio/Reading/<SHA-256 of the PDF>/<device>.json` has a record of version 1. It holds the position (`index`, `page`, `anchor`, `at`, and since 1.3 `place`) and the marks (`id`, `start`, `end`, `color`, `at`). The newest time counts for each mark and for the position. The color `null` is a removal. Keep removals, or an old device brings the mark back.
- **Numbers.** A mark is saved as the number of a paragraph with two character offsets, the position as a number in the list of spoken sentences. `extract` in `paper.js` therefore returns two readings of the same lines. `source` has the paragraphs exactly as versions 1.0 to 1.2 numbered them, and all saved numbers refer to it. `blocks` has the better paragraphs for Reader, search and narrator. `places.js` converts between them.
  - Do not change what `getRows`, `getLines`, `order` and `parsePages` return for `source`. Improve the display in `paragraphs.js`.
  - The test *the numbering of saved highlights is the one of Folio 1.0 to 1.2* compares fixed digests. If it fails, correct the code and not the digests.
- **Ubuntu, not sent yet.** `~/.config/Folio/Google` has a folder for each library. Everything in its `uploads/` and `reading/` exists only on that computer.

Never put a client ID, a secret, a token, a signing key or the address of a private site into the source, a test or a document.

## How things work

**Google Drive.** On Windows, Folio only sees a folder. On Ubuntu and the iPhone it uses the Drive API with a client that belongs to the user, so there is no shared key in the source. The type is *Desktop app* on Ubuntu, because only this type accepts an address on the own computer with any port, and *Web application* on the iPhone. Google asks for the client secret in both cases. It is typed in by the user and stays on the device. The scope is `https://www.googleapis.com/auth/drive`. With the narrower `drive.file`, Folio could not see PDFs that Google Drive for desktop has uploaded. The iPhone app leaves for Google and comes back through `auth.html`, because an installed web app cannot use a popup.

- Two files in one place can have the same name in Google Drive, for example when two devices create `_Folio` while offline. The app reads all of them and writes to the oldest. Windows shows the second one as `_Folio (1)`, and Folio reads that too.
- A file that is replaced by renaming another one over it gets a new identity. In Google Drive the Windows app therefore writes its record in place. Everywhere else it replaces the file in one step.
- On Ubuntu, `GoogleLibrary` in `google.cjs` offers the same actions as `Library`. Papers and reading data are saved on the computer first and then sent. Files are written and removed strictly in order (`inOrder`), or tidying up could remove a paper that is just being added. Every request has a time limit (`limited`).

**OneDrive.** On Windows it is a folder as well. The iPhone app uses Microsoft Graph with an app registration that belongs to the user, with the permission `Files.ReadWrite`. This needs no secret.

**Clicks in the text.** `trackAt` in `passages.js` finds the sentence for a place in the text. `useTap` in `Reading.jsx` decides which clicks are meant for the narrator. A click that removes a selection or brings the window to the front is not. With a mouse it waits 250 ms, because a double click selects a word. In the PDF view, text that is not read aloud lies below the other lines, or a small exponent could catch the clicks for its line.

**Pages of the PDF view.** `Pages.jsx` has a frame for every page and fills only those near the view. `showPage` scrolls to a page or a paragraph, and exactly this place is saved. After other scrolling it is the page that shows the largest part of itself. `corner` is the place that stays when the pages change their size. The browser can report a movement before the new size is known, so `scrolled` compares the size first. Phones hide scroll bars, so `SideBar` draws one for the sideways direction.

**Open papers.** `usePapers` queues file imports and keeps one tab per reading record. Only the active tab mounts a workspace. Switching releases the narrator and canvases, and closing a tab releases the PDF.js document. Each tab keeps its view in memory for the session. Only the active paper is reopened after a restart. Full screen keeps the same scroll container and asks the browser or Android to hide system controls where possible.

**Names of papers.** `findTitle` in `titles.js` looks for the largest text on the first three pages. Names of journals, labels and cover pages are left out. The title stored in the PDF is used if the page shows it, too. `fileName` makes a name that Windows and both cloud services accept.

**Narrator on the computer.** Kokoro runs in a separate Electron process with ONNX Runtime, or with WebAssembly if that does not start. The model, its tokenizer and the voices are fixed in `desktop/models.json`.

**Narrator on the iPhone.** Speech is made in a web worker. `audio.js` prepares up to 90 seconds ahead, also during a pause, and keeps the last few sentences. Each sentence is scheduled on the clock of the audio system before the current one ends. The audio session `playback` keeps the mute switch of the phone from silencing it. With a locked screen, Safari stops scripts. `background.js` therefore joins the rest of the paper into one WAV file, which an ordinary audio element plays. The position follows from the time of this element.

**Offline start of the iPhone app.** `offline.mjs` lists the files for `sw.js`, which keeps them in the cache under a name made from their content. Some hosts redirect `/index.html` to `/`, and a browser does not accept a redirected answer from the cache when it opens a page. So `/` is stored directly, `auth.html` is not stored, and redirected answers are never used.

**Android app.** The page runs in Android System WebView, which Android updates like an app. PDF.js needs version 118 or newer, and `MainActivity.java` asks for an update if the phone has an older one. Android may end the process of the page when memory is short. `MainActivity.java` then builds the page again, and if it stops twice in a row, without the last paper. `Site.java` answers all requests to `https://appassets.androidplatform.net/` from the package. Google keeps this address free for such uses, so nothing there reaches the internet. The page may ask cloud services, but it cannot load code from them.

The page asks Java through `folioNative`. Answers that can take a while come later with the number of the question. This connection only takes text, so a file goes to Java in pieces. PDFs and speech come back as the content of an address, such as `/papers/…` or `/voice/…`.

WebView never tells the page that another app or the lock screen covers it, and it does not slow the page down. The narrator depends on that. `platform.js` sets `document.hidden` itself, so that syncing pauses meanwhile and looks for changes when the reader comes back.

**Narrator on Android.** The worker of the iPhone app turns the text into the sounds of the voices. ONNX Runtime then calculates the speech in Java, where it can use several cores. The voices of the phone write their speech to a file. The page plays all of it in the same way as on the iPhone, but it needs no `background.js`. `Narration.java` is a foreground service of the type `mediaPlayback`, which lets the page go on with the screen off. It ends nine minutes after a pause, because Android 17 does not let the sound start again in the background after ten.

ONNX Runtime stays at the version of the other apps. Version 1.32 starts a part that reports to Microsoft how it is used. Look for such parts in the manifest of the finished package before you choose another version.

**Sign-in on Android.** Google and Microsoft do not allow their sign-in inside of an app. `SignIn.java` waits at a free port of the phone itself, opens the browser above Folio and takes only the answer that has the right `state`. The Google client has the type *Desktop app*, because only this type accepts such an address. Microsoft gives the tokens of such a client only to a request that does not come from a web page, so Java sends it.

## Tests

`node pc.mjs test` runs all unit tests. The following ones use a real window or browser. No account is needed, because Google and Microsoft are simulated.

**Desktop app**, in `windows/` after `node pc.mjs test`:

```
node tests/desktop.mjs          reader, library, highlights
node tests/cloud.mjs            two computers with one shared folder
node tests/google.mjs           Google Drive for desktop and the switch from OneDrive, only on Windows
node tests/ubuntu.mjs           Google Drive on Ubuntu, also on Windows
node tests/tap.mjs              clicks on sentences, highlights and lines
node tests/pages.mjs            scrolling, zooming and turning pages
node tests/tabs.mjs             tabs, full screen, shortcuts, multi-file launch and drop
node tests/voices.mjs           the voices
node tests/listen-desktop.mjs   the whole sample paper
```

On Windows these windows are silent and stay off the screen, see `tests/quiet.cjs`. On Ubuntu they are visible. Set `DESKTOP_ENTRY` to the `app.asar` of a finished package to test that, or `FOLIO` to an installed program such as `/opt/Folio/folio`. `TEST_PDF` selects another paper.

**iPhone app**, in `iphone/` while `node pc.mjs preview` runs in another terminal. The tests use Chrome with the screen of a phone. Set `WEBKIT` to the program of Playwright's WebKit to use the engine of Safari. On Windows this engine has no sound, so `browser` and `listen` need Chrome there.

```
URL=http://127.0.0.1:4437/ TEST_PDF=../examples/Test-paper.pdf node tests/browser.mjs
```

In PowerShell, set the two values first with `$env:URL = "…"` and `$env:TEST_PDF = "…"`.

The others are `tap`, `pages`, `tabs` (tabs and full screen), `mobile` (library), `google`, `drive` (OneDrive), `pack` (downloads the voices), `listen` (the whole sample paper) and `upgrade`. The last one needs an older build of the app in `PREVIOUS_DIST` and compares it with `dist`, or with the build in `DIST`.

**Android app**, on an emulated phone that is already running. Take a system image with Google APIs, because the tests use its browser and voices. It can run without a window: `emulator -avd NAME -no-window -no-audio`. The tests delete the library of Folio Test and therefore refuse a real phone. Install it first with `node pc.mjs android`.

Test on older versions of Android too. Some things only show up there, for example Android 10 handles the space for the bars of the system in its own way. The WebView in their images is too old for Folio, and their browser can crash on an emulated phone. Copy `com.google.android.trichromelibrary`, `com.google.android.webview` and `com.android.chrome` from a phone with a newer image, for example Android 15, and install them in this order.

```
node android/tests/reader.mjs     taps, pages, turning the phone, back button, keyboard
node android/tests/library.mjs    PDFs from the phone and from other apps, folders, saving, sharing, crashes
node android/tests/cloud.mjs      Google Drive and OneDrive with the sign-in in the browser
node android/tests/narrator.mjs   buttons, headset, other sounds, the voices of the phone
```

The name of a part after the command runs only this part, for example `reader.mjs pages`. Two parts of `narrator.mjs` take longer and run only this way: `whole` plays the sample paper with the screen off, and `pack` downloads the US voices. `PHONE` selects one of several phones, such as `emulator-5580`.

`node scripts/check-paper.mjs paper.pdf` in `windows/` or `iphone/` prints the outline of a paper and what the narrator says at its beginning and end.

## Make a release

1. Change the version in `windows/desktop/package.json` and `iphone/package.json`, for example with `npm --prefix desktop version 1.5.1 --no-git-tag-version` in `windows/`. Change it in `android/app/build.gradle` as well, where `versionCode` must grow with every package. Update the file names in the README, `desktop/Windows.txt`, `desktop/Ubuntu.txt` and `android/README.md`, and the version that **Using Folio** shows on phones, in both files `guides.jsx`.
2. Run the tests, then `node pc.mjs package`, `node pc.mjs package-ubuntu` and `node pc.mjs package-android`. They check the finished files with `desktop/verify.cjs` and `android/scripts/release.mjs`. The packages for computers are not signed.
3. Test the update from the previous version with highlights and a position.
4. A finished app contains eSpeak NG and therefore has to come with its source code. Publish the source code and the packages together, and keep `NOTICE.txt` and the license files in them.

About the Android package:

- Android installs only signed packages, and an update only with the key of the installed app. The key of Folio is not in this repository. `app/build.gradle` looks for `keys/android.properties` next to `pc.mjs`, with the lines `file` (the name of the key store in the same folder), `alias` and `password`. Without it the package gets the key for tests of your computer.
- For a package of your own, make a key with `keytool` and choose another `applicationId`. Android then treats it as another app. Keep a copy of the key in a safe place. Without it nobody can make an update.
- The package has the code for ARM phones with 64 and 32 bits and for emulated phones. The voice LJ must not be compressed in it, because Folio reads it directly from there.

About the Ubuntu package:

- `scripts/ubuntu.mjs` writes the `.deb` file by itself, so it can be made on Windows.
- Ubuntu 24.04 and later block the way in which Chromium normally isolates its pages. The helper `chrome-sandbox` must belong to root and have the mode 4755, which the package sets. The unpacked folder alone does not start for this reason. Do not get around this with `--no-sandbox`.
- The dependencies are in `desktop/ubuntu/control`. `ldd` does not show all of them, for example `libX11-xcb`, which is loaded later. Check a new version of Electron on a minimal Ubuntu that has only this package.
- Wayland does not draw a hidden window, so `ready-to-show` never comes. `main.cjs` shows the window when the page has loaded. A window only comes to the front with a token from the program that started Folio. `StartupNotify` in `folio.desktop` asks for it.

# Folio

**A PDF reader for research papers, on Windows, Ubuntu, iPhone and Android.**

Folio is a multi-platform PDF reader with a particular focus on reading research papers. It turns a paper into comfortable text, reads it aloud with natural voices and keeps your highlights. Link your own Google Drive or OneDrive, and your papers, highlights and reading position are the same on all your devices.

There is no Folio account and no Folio server.

![Folio on a computer. The narrator reads a sentence aloud, and another one is highlighted.](docs/images/desktop-reader.png)

## What it does

- **Reader.** The columns of a paper become one text that fits your screen, in the right order and with a list of its sections.
- **PDF.** The original pages with all figures and tables are one click away. Highlights show up in both views. Use the diagonal arrows next to Zoom in to go full screen. The arrows at the top right bring the controls back. Where the browser keeps its own bars, the PDF fills the available space.
- **Tabs.** Choose several files with Open PDF or open papers one at a time from My library. Swipe across the tabs on a phone to see more. Switching tabs pauses narration and keeps each paper’s view, zoom and position. Closing a tab leaves the paper in the library. Folio reopens the last active paper on startup.
- **Narrator.** Four English voices read the paper aloud on your own device, also without internet. The narrator leaves out citation numbers, running heads, tables and the reference list. Click a sentence, and it goes on from there.
- **Highlights.** Mark sentences or passages in four colors and export them as text. Your PDF files stay unchanged.
- **Library.** Folders, subfolders and search. A new paper is named after its title, not `1234.56789v3.pdf`.
- **Phones.** Listen with the screen locked. On an iPhone, Folio first prepares the rest of the paper for that. On Android you just lock the phone.

| Original pages | Library in Google Drive |
| --- | --- |
| ![A paper in its original layout](docs/images/desktop-pdf.png) | ![The library with folders in Google Drive](docs/images/desktop-library.png) |

| Reading on an iPhone | Listening with the screen locked | Library |
| --- | --- | --- |
| ![Reader on an iPhone](docs/images/iphone-reader.png) | ![Narrator settings with background play](docs/images/iphone-listen.png) | ![Library on an iPhone](docs/images/iphone-library.png) |

| Reading on an Android phone | Listening with the screen locked | Original pages |
| --- | --- | --- |
| ![Reader on an Android phone](docs/images/android-reader.png) | ![The narrator on the lock screen](docs/images/android-listen.png) | ![A paper in its original layout on an Android phone](docs/images/android-pdf.png) |

## Get Folio

**Windows 10 and 11.** Download `Folio-Setup-1.6.0-x64.exe` from the [releases](../../releases) and run it. It is not signed, so Windows may show a warning. Choose **More info → Run anyway**. The ZIP file has the same program without an installer.

**Ubuntu 22.04, 24.04 and 26.04.** Download `Folio-1.6.0-Ubuntu-x64.deb` from the [releases](../../releases). Open a terminal in the folder that has it and run:

```
sudo apt install ./Folio-1.6.0-Ubuntu-x64.deb
```

The Windows and Ubuntu packages are for 64-bit Intel and AMD processors.

**Android 10 and newer.** Open the [releases](../../releases) on your phone and tap `Folio-1.6.0-Android.apk`. Choose **Download anyway**, then **Open**. The first time, your phone asks whether the browser may install apps. Allow it and choose **Install**. A newer version is installed in the same way and keeps your papers. The [Android guide](android/README.md) explains each step, also for Samsung phones that block the installation.

**iPhone.** Folio for iPhone is a web app and not in the App Store. Put a build of it on a web address of your own, open that in Safari and choose **Share → Add to Home Screen**. The [iPhone guide](iphone/README.md) explains it.

## Link your Google Drive or OneDrive

Folio works without any cloud. To use several devices, open **My library** and connect the same folder on each of them.

| | Google Drive | OneDrive |
| --- | --- | --- |
| **Windows** | Uses the folder of [Google Drive for desktop](https://www.google.com/drive/download/) | Uses the folder of the OneDrive app |
| **Ubuntu** | Signs in to Google | Uses a folder that another program keeps in sync |
| **iPhone** | Signs in to Google | Signs in to Microsoft |
| **Android** | Signs in to Google | Signs in to Microsoft |

On Windows you only choose the folder. Where Folio signs in by itself, you first create your own client ID at Google or Microsoft. This is needed once, and Folio shows the steps with links. Your files then travel only between your devices and your own cloud storage. The ID, its secret and the sign-in stay on your device.

Your PDFs remain ordinary files in that folder. Highlights and reading positions are small files next to them, in the subfolder `_Folio`.

Guides: [Windows](windows/desktop/Windows.txt) · [Ubuntu](windows/desktop/Ubuntu.txt) · [iPhone](iphone/README.md) · [Android](android/README.md)

## Good to know

- Folio finds the text of a paper by its layout. Unusual layouts, formulas and tables can go wrong, so check the PDF view when the exact wording matters.
- Scans without selectable text can be viewed, but not read aloud.
- Folio began as a personal project. Syncing is tested with simulated Google and Microsoft services, so try it with a copy of a few papers first and keep backups.

## Build it yourself

You need [Node.js](https://nodejs.org/) 22.13 or newer. Download this repository and run these commands in its folder. The first build also downloads the voices, about 310 MB.

```
node pc.mjs setup
node pc.mjs test
node pc.mjs desktop
```

The last one starts the desktop app with a separate library for testing. `node pc.mjs web` starts the iPhone app in a browser on your computer. [Working on Folio](docs/DEVELOPMENT.md) explains the code, the Android app, the tests and how to make the packages.

## License

Folio's own source code is under the [MIT License](LICENSE).

The finished apps also contain the work of others, listed in [NOTICE.txt](windows/desktop/NOTICE.txt). One part is eSpeak NG, which turns text into sounds for the voices. It is under the GNU General Public License, version 3 or later. If you pass on a finished app, that license applies to the app as a whole.

Folio is an independent project. Google and Microsoft have no part in it.

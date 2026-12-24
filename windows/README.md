# Folio for Windows and Ubuntu

The desktop app is one program for both systems. Text extraction and narration run on the computer. Papers can stay there, or in your own Google Drive or OneDrive.

How to install and use it is explained in [Windows.txt](desktop/Windows.txt) and [Ubuntu.txt](desktop/Ubuntu.txt). This page has the details behind it.

## Where your data is

| | Windows | Ubuntu |
| --- | --- | --- |
| Settings and local papers | `%APPDATA%\Folio` | `~/.config/Folio` |
| Library in the cloud | The folder that you connect | The folder in Google Drive, or a synced folder |

In a library, PDFs are ordinary files. `_Folio/Reading` holds the highlights and positions, with a separate file for each paper and device. They belong to the content of a PDF, so renaming and moving it keeps them. Identical PDFs share them. The newest change of each highlight and of the position counts, also when it is a removal, so keep the clocks of your devices right. Removed papers go to `_Folio/Trash` and can be moved back from there. Anyone who can open the folder can see the papers and the reading data.

Close Folio before you copy these folders for a backup, and include `_Folio`.

An update uses the new installer or package over the old one. It keeps the papers, highlights and positions of all earlier versions. Removing Folio leaves the data in place.

## Google Drive, OneDrive and folders

On Windows, Folio works on a folder that Google Drive for desktop or the OneDrive app keeps in sync. It needs no sign-in of its own. **Copy local library** adds your local papers, folders and highlights to that folder. **Use folder only** opens what is already there. **Disconnect** goes back to the local library and leaves the shared files in place.

A computer that is connected to OneDrive offers **Switch to Google Drive**. **Copy library** copies the papers with their reading data and leaves OneDrive as it is. Files that cannot be read are listed first. On the next computer, switch to the same folder with **Use folder only**. Reading data that it still holds is added when you open the paper.

Google has no Drive app for Ubuntu. Folio signs in to Google Drive there, with a client ID that belongs to you. Papers that you have opened stay on the computer. Without a connection, new papers and reading data wait there and are sent later. **Use a synced folder** works like on Windows, with any program that keeps a folder in sync.

A PDF that you add is named after the title of the paper, unless Folio finds no clear title. If the folder already has the same PDF, Folio opens that one. Files that you copy into the folder yourself keep their names.

## Narration

Sarah is the standard voice. Heart and Michael are alternatives. All three come from [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) in its [ONNX version](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX). LJ is a smaller voice from [Piper](https://huggingface.co/rhasspy/piper-voices). The voices are part of the app and work without internet. On Windows, the voices of the system can be used as well.

Before speaking, Folio spells out common abbreviations and units, and joins sentences that a page or column break has divided. Check technical terms, rare abbreviations and formulas against the PDF.

## Extraction limits

The PDF view keeps the original layout. Reader puts one or two columns in order, joins divided words, and recognizes section headings, references, figures, tables, small print and running heads. These are rules about layout and wording. Complex layouts, formulas, badly encoded text, unusual citations or tables without a caption can lead to missing, additional or misplaced text. Check the PDF view when the exact wording matters. Scans need text recognition by another program first. PDFs with a password have to be unlocked first.

## Build and test

The easiest way is `pc.mjs` in the main folder, see [Working on Folio](../docs/DEVELOPMENT.md). The commands below work in this folder.

1. Install Node.js 22.13 or newer. Run `npm ci` and `npm --prefix desktop ci`.
2. `npm run desktop` starts Folio from the source. It uses the normal data folder. `node pc.mjs desktop` in the main folder uses a separate one.
3. `npm test` runs the unit tests.
4. `npm run windows` makes the Windows installer and ZIP in `release/`. On Linux this needs Wine.
5. `npm run ubuntu` makes the Ubuntu package in `release/`, also on Windows.

The tests with a real window and the ways to test a finished package are described in [Working on Folio](../docs/DEVELOPMENT.md#tests).

## Sample paper

The sample about whale song is an original text for trying Folio. Its picture [whale.png](public/whale.png) was made with an AI image tool. `python3 scripts/sample.py` creates the PDF again with ReportLab.

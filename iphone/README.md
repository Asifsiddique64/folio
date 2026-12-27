# Folio for iPhone

Folio for iPhone is a web app for reading scientific papers. It is installed from Safari and not from the App Store. Text extraction and speech run on the device. Papers are stored locally by default. Syncing through Google Drive or OneDrive is optional and uses a sign-in directly from the browser. No speech API is required.

## Put Folio on the web

Folio needs a web address of its own. It consists of ordinary files, so any web host is suitable that

- serves the files at the root of the address, such as `https://folio.example.com/`, and not in a subfolder,
- uses HTTPS,
- sends JavaScript, WebAssembly and PDF files with their usual types.

Run `node pc.mjs setup` and `node pc.mjs build-web` in the main folder of this repository. Then upload everything in `iphone/dist`. Your papers never pass through this host.

For an update, upload a new build to the same address. At another address the iPhone treats Folio as a new app with an empty library. If other people use your copy, leave `NOTICE.txt` and the license files in place.

## On an iPhone

1. Open the address of your Folio in Safari.
2. Tap Share, Add to Home Screen, enable Open as Web App if offered, and tap Add. Launch Folio from its new icon before importing papers. Safari and the installed app may have separate libraries.
3. Tap the file with a plus at the top right, or open the menu and choose Open PDF. Select one or more PDFs from Files. Each opens in a tab. Swipe across the tabs to see more and tap a title to switch papers.
4. Use Reader for larger reflowed text or PDF to see the original pages. In PDF, swipe up to go through all pages. Zoom with two fingers or the buttons, then swipe to the side or drag the bar below the page. Use the highlighter to tap whole sentences in Reader or lines in PDF. For part of a sentence, select the text in Reader and choose a color. Tap a mark to change it, remove it or listen from there.
5. Open the menu and select Highlights to return to a passage or export quotes as a text file. Marks remain inside Folio. The original PDF stays unchanged.
6. Tap Play to hear the title and sections. The narrator reads in English and advances automatically. Tap a sentence in Reader or PDF to move the narrator there. When it is paused, the sentence is underlined and Play starts from it. Tap a section under Contents to start there. Use the sliders beside the play button to choose a voice, change speed, follow along and turn on figure titles.

In **PDF**, tap the diagonal arrows beside Zoom in for full screen. Tap the arrows at the top right to exit. If Safari keeps its bars visible, the PDF fills the space between them.

The first use of the lightweight LJ voice downloads around 75 MB, including a Piper model and ONNX Runtime. A local English device voice can be selected instead. Keep Folio visible for regular playback. The saved position is the current sentence. The timeline shows approximate time. On slower devices the voice can take time to prepare between passages.

### Listen with the screen locked

In **Narrator settings**, choose LJ, Sarah, Heart or Michael. Under **Background play**, tap **Prepare from here**. Folio pauses regular playback and prepares one continuous track from your position to the end of the paper. Keep the app visible during preparation. On supported devices Folio asks the screen to stay awake until preparation ends.

Tap **Play with screen off**, wait for narration to begin, then lock the phone. To listen sooner, **Play ready part** stops preparation and plays only the portion shown. When it ends you can prepare more from the next sentence. The track stays on the device for this session. Changing papers, voice or speed, leaving the prepared range, or quitting Folio clears it. Device voices work only with ordinary playback.

The browser caches the app and previously requested speech assets for offline use where supported. Initial site access requires a connection. Local browser data can be removed by clearing site data, private browsing or storage pressure. Keep original files and export important highlights.

## Updating, voices and folders

If already installed, keep the original icon and open it online. Give the update time to download, close Folio and reopen it. **Menu → Using Folio** then mentions Folio 1.6. Do not delete the app or clear site data to update. The original IndexedDB and local storage keys are retained.

In the library, choose a parent and tap **New folder**. Add a paper to the selected folder with **Add PDF**. It is named after its title. If Folio finds no clear title, the file keeps its name. Names that you type are kept. Use the three dots to rename, move, remove, or save a local copy to Files. Removing a local paper deletes its local highlights. Export any highlights you need to keep.

Choose **Narrator settings → Download US voices** for Sarah, Heart and Michael. The 178 MB model is downloaded once per browser profile from [the Kokoro ONNX project](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) and verified before being saved. The voice files are from the same model revision. See the Apache license in public/KOKORO-LICENSE.txt. Use Wi-Fi and keep Folio open during download and preparation. On a phone inference may take longer than the spoken passage. Use LJ or an installed device voice for faster listening. Local browser caches can be evicted under storage pressure.

## Google Drive

Google Drive is the first choice for syncing with Folio for Windows. Connect the folder on the PC first. See [the Windows guide](../windows/desktop/Windows.txt).

Folio has no server of its own. It signs in with a Google client that belongs to you. Set it up once, preferably on a computer.

1. Open [Google Cloud, Personal mode](https://console.cloud.google.com/auth/overview/personal) with the Google account that holds your papers and choose **Web application**.
2. Add the address of your Folio, such as `https://folio.example.com`, under **Authorized JavaScript origins**. Add the same address with `/auth.html` at the end under **Authorized redirect URIs**. Folio shows both exact addresses under **My library → Google Drive → One-time Google setup**. If a field is missing, add its address later under [Clients](https://console.cloud.google.com/auth/clients). Google can take from five minutes to a few hours to apply later changes.
3. Continue and copy the Client ID and the Client secret. Google shows the secret only once. Keep both in a safe place, such as a password manager, for your other devices.
4. Open the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com), check that the same project is selected, and choose **Enable**.
5. On the iPhone open **My library → Google Drive**. Enter the Client ID, the Client secret and the folder of the Windows library in My Drive, normally `Folio`. Choose **Sign in with Google**.

Only the Google account that created a client in Personal mode can sign in with it. Google does not have to review it. A school or work account may need the approval of its administrator. If Google does not open in the installed app or does not return to it, choose **Google did not open or did not return here?** in the same place. Open the link in Safari, sign in, copy the code shown at the end and paste it into Folio.

Google grants read and write access to all files in the account's Drive. Folio needs this to find PDFs that Google Drive for desktop has uploaded. It only uses the chosen folder. The Client ID, the secret and the sign-in are kept in the browser storage of this device and are only sent to Google. They are not part of the source or of the published site. **Disconnect** removes them from the device. To end the access of all devices, remove it in your [Google Account](https://myaccount.google.com/connections). Google ends a sign-in that was not used for six months. Folio then asks you to sign in again.

Each device uses one service at a time. To move from OneDrive, first choose **Switch to Google Drive** and **Copy library** in Folio for Windows. Then connect Google Drive here. Highlights and positions that this device still holds from OneDrive are added when you open the same paper. The rest of this section applies to both services.

Folio reads PDFs in the connected library and uses separate per-device files under `_Folio/Reading`, compatible with Windows. Access to the folder includes its annotations. Local papers remain separate. Copy individual local papers into the connected library using the three dots, then open the shared copy to sync future changes. **Upload PDF** names a paper after its title, too. If the folder already has the same PDF, Folio opens that one. Removing a shared item moves it to `_Folio/Trash`. Only previously opened documents can be available offline. Folder listings refresh while browsing. The active shared paper checks for updates while the app is open. Use Refresh before switching devices. Keep Folio open to finish pending writes. Sign in again when requested.

For simple copies without syncing, install the Google Drive or OneDrive app on the iPhone, sign in and enable it in **Files → Browse → More → Edit**. Open a PDF there from Folio. Choose **Save PDF to Files** on a local paper to export the PDF through the share sheet. These are independent copies.

## OneDrive

To sync with Windows through OneDrive, open **My library → OneDrive → One-time Microsoft setup**. This requires your own Microsoft Entra app registration, a delegated Microsoft Graph Files.ReadWrite permission, and a single-page application redirect URI, which is the address of your Folio with `/auth.html` at the end. Choose accounts in any organizational directory and personal Microsoft accounts. Enter only the application (client) ID in Folio. Use the same path as the Windows library, such as `Folio` or `Documents/Folio`. Sign in with the account that owns that folder. The permission covers the account's files, so use your own registration. Your administrator may restrict app registration or consent.

## Extraction limits

The PDF view retains the original layout. Reader reconstructs single and common double columns, rejoins split words, and detects section headers, references, figures, table blocks, small type and repeated running heads. A line inside a paragraph belongs to it by its position, also when it is stretched to the margin or full of numbers. The speech list uses the original prose with citation filtering. Optional figure titles use the caption's first sentence. These are layout and text heuristics. Complex layouts, formulas, poorly encoded text, unusual citations or unlabeled tables can cause omissions, extra speech or ordering errors. Check the PDF when exact wording matters. Image-only scans need OCR elsewhere before narration or text highlighting. Password-protected files require an unlocked copy.

## Local development

Use Node 22.13 or later and npm. Run `npm ci`, then `npm run dev`. For production run `npm run build`, then `npm run preview -- --host 127.0.0.1 --port 4335`. Serve the contents of `dist` at the root of an HTTPS origin for installation. Do not serve the source directory. The initial build downloads the pinned model and verifies its digest. Subsequent builds use the ignored .cache directory. The optional neural model download comes from Hugging Face. Requests go directly to Google or Microsoft when a library is connected.

- `npm test` exercises extraction and narration filters with a real sample and layout fixtures, titles and file names, and the Google Drive code with a simulated Google.
- `npm run test:browser` uses a running preview and Chrome. Set TEST_PDF to a selectable scientific paper with at least five headings and the word “model” to include the import tests. Set WEBKIT to the Playwright WebKit executable to use an iPhone viewport.
- `node tests/tap.mjs` taps sentences and highlights. `node tests/pages.mjs` scrolls, zooms and turns pages in the PDF view. Both use a phone with touch and a wide window with a mouse, or only the phone when WEBKIT is set.
- Use `node tests/mobile.mjs`, `node tests/google.mjs`, `node tests/drive.mjs` and `node tests/pack.mjs` against the preview at URL. Use `../examples/Test-paper.pdf` for TEST_PDF. The Google and OneDrive tests simulate the services and the sign-in. The voice test downloads the pack. Set PREVIOUS_DIST to a saved earlier build and run `node tests/upgrade.mjs` to check upgrades.
- `node tests/listen.mjs` plays the entire sample through the actual neural voice at 2× and checks the sequence through completion.
- `node scripts/check-paper.mjs path/to/file.pdf` reports the extracted outline and the first and last spoken passages. Run locally with your own papers.
- `python3 scripts/sample.py` regenerates the example PDF using ReportLab. It is already bundled.

## Sources and assets

PDF.js renders and extracts PDFs. A dedicated worker uses phonemizer, ONNX Runtime Web and the [Piper LJSpeech medium voice](https://huggingface.co/rhasspy/piper-voices/tree/97f2183611472245675bc257b5849a85ad0e853e/en/en_US/ljspeech/medium) trained on [LJ Speech](https://keithito.com/LJ-Speech-Dataset/). The model configuration is in src/voice.json. The React interface uses Lucide, DM Sans and Source Serif 4.

The bundled three-page sample is an original illustrative review for trying the reader. Its references link to [Garland et al. 2011](https://www.sciencedirect.com/science/article/pii/S0960982211002910) and [Garland et al. 2017](https://pmc.ncbi.nlm.nih.gov/articles/PMC5543391/). The sample artwork is in [public/whale.png](public/whale.png), generated with the built-in image tool. The prompt follows.

> A single museum-quality natural history plate for an article about humpback whale song. Extra wide horizontal panoramic banner composition 3.6:1 on pure white, no frame. One majestic anatomically accurate full length humpback whale in a dynamic elegant side profile, its enormous textured head on the left lifted slightly up, a long white ridged pectoral fin sweeping back below its body, its graceful tapering tail curving up to the right. Sculptural sense of depth. Rendered like a meticulous 19th century scientific engraved etching with very fine deep midnight blue hatching and stippling, subtle blue-grey watercolor, dark navy dorsal area, bright white belly. Beautiful delicate overlapping light teal ocean sound waves like sinuous flowing contour lines emerging from behind the whale and fanning into the white space at BOTH edges, sparse tiny turquoise ink flecks nearby. Contemporary editorial illustration with restrained graphic flourish. Entire whale visible at center, occupies 75 percent of the width. Keep all content within the central horizontal strip, generous pure white space above and below. No text, no labels, no letters, no axes, no borders, no other animals, no water surface, no scenery. Paper white background.

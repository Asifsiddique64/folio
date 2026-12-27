# Folio for Android

Folio for Android is an ordinary app for phones and tablets with Android 10 or newer. It reads your papers on the phone itself, aloud too, and can share a library with Folio on your other devices.

## Install and update

1. Open the [releases](../../../releases) on your phone and tap `Folio-1.6.0-Android.apk`. Chrome warns about every app that does not come from the Play Store. Choose **Download anyway**.
2. Tap **Open** when the download has finished. You also find the file in the menu of Chrome under **Downloads**.
3. The first time, your phone asks whether the browser may install apps. Choose **Only this time**. Older versions of Android show **Settings** instead. Tap it, switch on **Allow from this source** and go back.
4. Choose **Install**, then **Open**. If Google Play Protect offers to scan the app first, you can do that.

Newer Samsung phones may stop the installation with **Auto Blocker**. Switch it off under **Settings → Security and privacy → Auto Blocker**, install Folio and switch it on again. An update of Folio needs the same. [Samsung explains Auto Blocker here](https://www.samsung.com/us/support/answer/ANS10003636).

For a newer version, download and install it in the same way. Your papers, highlights and settings stay. Do not uninstall the old version first, because Android deletes everything that belongs to an app with it.

Folio is not in the Play Store. Google plans an extra step before phones install apps from developers who are not registered with Google. [Google explains the plan and its dates here](https://developer.android.com/developer-verification).

If Folio asks you to update Android System WebView, tap **Update**. This part of Android shows the pages of Folio and is updated like an app.

## Read

- Tap the file with a plus at the top right and choose one or more PDFs. Each opens in a tab. Swipe across the tabs to see more and tap a title to switch papers. You can also open or share a PDF in another app and pick Folio.
- In **PDF**, tap the diagonal arrows beside Zoom in for full screen. Use Back or the arrows at the top right to exit.
- **Reader** shows the text in a size that suits your screen. **PDF** shows the original pages. Zoom with two fingers there.
- Switch on the highlighter and tap a sentence. For a part of a sentence, select the text and choose a color.
- Tap a sentence to move the narrator there.
- **Menu → Using Folio** explains the rest.

## Listen

Tap **Play** and lock your phone. The narrator goes on. Pause it or go to another sentence from the lock screen, the notification or a headset. It pauses for calls, for other apps with sound and when you unplug the headset.

The voice LJ is part of the app. Sarah, Heart and Michael sound more natural. **Narrator settings → Download US voices** adds them once, about 178 MB. The English voices of your phone work, too. All of them speak without internet, and your papers are not sent anywhere for it.

## Google Drive

Folio has no server of its own. It signs in with a Google client that belongs to you. Set it up once, preferably on a computer.

1. Open [Google Cloud, Personal mode](https://console.cloud.google.com/auth/overview/personal) with the Google account that holds your papers and choose **Desktop app**. Google uses this type for every app that signs in with the browser.
2. Copy the Client ID and the Client secret. Google shows the secret only once. Keep both in a safe place, such as a password manager.
3. Open the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com), check that the same project is selected, and choose **Enable**.
4. On the phone open **My library → Google Drive**. Enter the Client ID, the Client secret and the folder that your other devices use, normally `Folio`. Tap **Sign in with Google**. The browser opens. Choose your account, allow the access and go back to Folio.

The ID and secret of Folio for Ubuntu work here, too. Those of the iPhone app do not, but you can add a client of the type **Desktop app** to the same project under [Clients](https://console.cloud.google.com/auth/clients).

Google grants access to your whole Drive. Folio only uses the folder that you chose. The ID, the secret and the sign-in stay on the phone and are only sent to Google. **Disconnect** removes them.

## OneDrive

1. In [Microsoft Entra](https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade) open **App registrations** and choose **New registration**. Select organizational directories and personal Microsoft accounts.
2. Under **Redirect URI** choose **Public client/native (mobile & desktop)** and enter `http://localhost`.
3. Under **API permissions** add Microsoft Graph, Delegated permissions, **Files.ReadWrite**.
4. Copy the Application (client) ID. On the phone open **My library → OneDrive**, enter the ID and the path that Folio for Windows uses, such as `Documents/Folio`, and sign in.

You can also use the registration of the iPhone app. Add `http://localhost` on its **Authentication** page under **Mobile and desktop applications**.

## Good to know

- Highlights and reading positions sync while Folio is open. After you come back to Folio, it looks for changes right away.
- Papers that you have opened stay on the phone and can be read and heard without internet.
- Folio does not put your papers into the backup of your Google account. When you set up a new phone, Android can copy them directly from the old one. A connected library also has them in Google Drive or OneDrive.
- Scans without selectable text can be viewed, but not read aloud.
- Folio for Android was tested on emulated phones with Android 10, 12, 15 and 17.

[Working on Folio](../docs/DEVELOPMENT.md) explains the code and how to build the app.

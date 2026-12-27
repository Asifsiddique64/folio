// Texts and buttons for Android, in place of guides.jsx of the iPhone app.
import React from 'react'
import { Save, Share2 } from 'lucide-react'
import { redirectUri } from './microsoft.js'
import { download, share } from './platform.js'

const Go = ({ to, children }) => (
  <a href={to} target="_blank" rel="noreferrer">
    {children}
  </a>
)

// Library
export const emptyLibrary = 'No papers here yet. Add a PDF.'
export const GoogleSteps = () => (
  <ol>
    <li>
      This is easiest on a computer. Open{' '}
      <Go to="https://console.cloud.google.com/auth/overview/personal">Google Cloud, Personal mode</Go>{' '}
      with the Google account that holds your papers. Choose Desktop app.
    </li>
    <li>
      Copy the Client ID and the Client secret. Google shows the secret only once. Keep both for your
      other devices.
    </li>
    <li>
      Open the{' '}
      <Go to="https://console.cloud.google.com/apis/library/drive.googleapis.com">Google Drive API</Go>{' '}
      page, check that the same project is selected, and choose Enable.
    </li>
    <li>
      Have you set up Google for Folio before? The ID and secret of Folio for Ubuntu work here, too.
      Those of the iPhone app do not. Open{' '}
      <Go to="https://console.cloud.google.com/auth/clients">Clients</Go> in the same project, choose
      Create client and then Desktop app.
    </li>
    <li>For a school or work account, your administrator may need to approve this.</li>
  </ol>
)
// `to` is the address of the sign-in that was started.
export const GoogleAgain = ({ to }) => (
  <p className="note">
    Open the <Go to={to}>Google sign-in in the browser</Go> again. If it ends with a page that cannot be
    reached, copy the address of that page, return to Folio and paste it here.
  </p>
)
export const MicrosoftSteps = () => (
  <ol>
    <li>
      In{' '}
      <Go to="https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade">
        Microsoft Entra
      </Go>
      , open App registrations and choose New registration. Name it Folio. Select organizational
      directories and personal Microsoft accounts.
    </li>
    <li>
      Under Redirect URI choose Public client/native (mobile &amp; desktop) and enter this address.{' '}
      <code>{redirectUri}</code> If you use the registration of the iPhone app, open its
      Authentication page and add the address under Mobile and desktop applications.
    </li>
    <li>
      Under API permissions, add Microsoft Graph, Delegated permissions, Files.ReadWrite. Copy the
      Application (client) ID from Overview. Never enter a secret.
    </li>
    <li>For a work account, your administrator may need to approve the registration.</li>
  </ol>
)
export const CopyOnly = ({ service, choose }) => (
  <>
    <h3>Only copy a PDF</h3>
    <p className="note">
      Install the {service} app and sign in there. Then choose a PDF here, or open it in that app and
      send it to Folio with Open with or Send a copy. This option does not sync highlights.
    </p>
    <button className="row" onClick={choose}>
      Choose a PDF
    </button>
  </>
)
// `send` gives the PDF to a function of platform.js.
export const FileButtons = ({ send }) => (
  <>
    <button type="button" className="row" onClick={() => send(download)}>
      <span>
        <Save />
        Save a copy of the PDF
      </span>
    </button>
    <button type="button" className="row" onClick={() => send(share)}>
      <span>
        <Share2 />
        Share the PDF
      </span>
    </button>
  </>
)

// Narrator settings
export const packReady =
  'They also read without internet. If your phone needs pauses to prepare them, let Folio get ahead: tap Play, then Pause, and wait while the time marked “ready” grows. LJ and device voices start faster.'
export const packOffer =
  'Get Sarah, Heart and Michael for on-device narration. The 178 MB download comes from Hugging Face. Your papers stay on your phone unless you choose to sync.'
export const classicNote = 'LJ is the lightweight AI voice. It is part of the app.'

// Using Folio
export const OpenHelp = () => (
  <p>
    Choose Open PDF. You can also open or share a PDF in another app and pick Folio. A new paper is named
    after its title. Reader adapts text to your screen. PDF keeps the original figures and tables.
  </p>
)
export const MoreHelp = () => (
  <>
    <h3>Listen with the screen off</h3>
    <p>
      Tap Play and lock your phone. The narrator goes on. Pause it or go to another sentence from the lock
      screen, the notification or a headset. It stops for calls and when you unplug the headset.
    </p>
    <h3>Folio 1.6 · Library and voices</h3>
    <p>
      Open My library to create folders or connect Google Drive or OneDrive. Tap the three dots beside a
      paper to move, rename or share it. Local edits stay on this phone. For cross-device reading, open a
      paper in the connected library.
    </p>
    <p>
      In Narrator settings, choose Download US voices. Sarah is the neutral US voice. Use LJ or a device
      voice if playback pauses while preparing longer sentences.
    </p>
    <h3>New versions</h3>
    <p>
      Folio is not in the Play Store. Look for a newer version on the{' '}
      <Go to="https://github.com/Asifsiddique64/folio/releases">page of Folio</Go> and install it over
      this one. You also find the source code and the licenses of all parts there.
    </p>
    <h3>On your phone</h3>
    <p>
      Papers and highlights are inside the app. Android deletes them when you uninstall Folio, but not
      when you install a newer version over it. A connected library also has them in Google Drive or
      OneDrive.
    </p>
  </>
)

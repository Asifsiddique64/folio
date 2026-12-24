// Texts and buttons that depend on the device. The Android app has its own in android/web.
import React from 'react'
import { Share } from 'lucide-react'
import { redirectUri } from './microsoft.js'
import { share } from './platform.js'

const Go = ({ to, children }) => (
  <a href={to} target="_blank" rel="noreferrer">
    {children}
  </a>
)

// Library
export const emptyLibrary = 'No papers here yet. Add a PDF from Files.'
export const GoogleSteps = () => (
  <ol>
    <li>
      This is easiest on a computer. Open{' '}
      <Go to="https://console.cloud.google.com/auth/overview/personal">Google Cloud, Personal mode</Go>{' '}
      with the Google account that holds your papers. Choose Web application.
    </li>
    <li>
      Add this exact address under Authorized JavaScript origins. <code>{location.origin}</code> Add
      this one under Authorized redirect URIs. <code>{redirectUri}</code> If a field is missing, add its
      address later under <Go to="https://console.cloud.google.com/auth/clients">Clients</Go>.
    </li>
    <li>
      Continue, then copy the Client ID and the Client secret. Google shows the secret only once. Keep
      both for your other devices.
    </li>
    <li>
      Open the{' '}
      <Go to="https://console.cloud.google.com/apis/library/drive.googleapis.com">Google Drive API</Go>{' '}
      page, check that the same project is selected, and choose Enable.
    </li>
    <li>For a school or work account, your administrator may need to approve this.</li>
  </ol>
)
// `to` is the address of the sign-in that was started.
export const GoogleAgain = ({ to }) => (
  <p className="note">
    Open the <Go to={to}>Google sign-in in the browser</Go>. At the end, copy the code shown there,
    return to Folio and paste it.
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
      Add this exact redirect URI under Single-page application. <code>{redirectUri}</code>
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
      Install the {service} app on your iPhone and sign in. In Files, open Browse, tap the More menu,
      then Edit and enable {service}. Choose a PDF from Files to save a local copy. This option does not
      sync highlights.
    </p>
    <button className="row" onClick={choose}>
      Choose from Files
    </button>
  </>
)
// `send` gives the PDF to a function of platform.js.
export const FileButtons = ({ send }) => (
  <button type="button" className="row" onClick={() => send(share)}>
    <span>
      <Share />
      Save PDF to Files
    </span>
  </button>
)

// Narrator settings
export const packReady =
  'For fewer pauses, tap Play, then Pause. Keep Folio open while the time marked “ready” grows. Tap Play again to listen. LJ and device voices start faster.'
export const packOffer =
  'Get Sarah, Heart and Michael for on-device narration. The 178 MB download comes from Hugging Face. Your papers stay on your device unless you choose to sync.'
export const classicNote = 'LJ is the lightweight AI voice. First play downloads about 75 MB.'

// Using Folio
export const OpenHelp = () => (
  <p>
    Choose Open PDF to import from Files. A new paper is named after its title. Reader adapts text to
    your screen. PDF keeps the original figures and tables.
  </p>
)
export const MoreHelp = () => (
  <>
    <h3>Listen with the screen locked</h3>
    <p>
      In Narrator settings, choose LJ, Sarah, Heart or Michael. Under Background play, tap Prepare from
      here. Keep Folio visible until ready, then tap Play with screen off and lock your phone. Play
      ready part stops preparation early. Changing papers, voice or speed clears the prepared track.
    </p>
    <h3>Folio 1.5 · Library and voices</h3>
    <p>
      Open My library to create folders or connect Google Drive or OneDrive. Tap the three dots beside a
      paper to move, rename or share it. Local edits stay on this device. For cross-device reading, open
      a paper in the connected library.
    </p>
    <p>
      In Narrator settings, choose Download US voices. Sarah is the neutral US voice. Use LJ or a device
      voice if playback pauses while preparing longer sentences.
    </p>
    <h3>On your iPhone</h3>
    <p>
      In Safari, use Share, then Add to Home Screen. Open Folio from that icon before importing papers so
      your library stays together.
    </p>
  </>
)

// Connecting Google Drive on Ubuntu, where Folio signs in by itself. See desktop/google.cjs.
import React, { useEffect, useState } from 'react'
import { Cloud, LoaderCircle, X } from 'lucide-react'
import { library } from './shelf'

const Go = ({ page, children }) => (
  <a href={'https://console.cloud.google.com/' + page} target="_blank" rel="noreferrer">
    {children}
  </a>
)

export function GoogleSetup({ papers, progress, toast, close, done }) {
  const [form, change] = useState(null)
  const [waiting, wait] = useState(false)
  useEffect(() => {
    library('form').then(({ secret, ...saved }) =>
      change({ ...saved, secret: '', kept: secret, fresh: !saved.clientId, copy: papers > 0 }),
    )
    return () => library('cancel')
  }, [])
  async function submit(e) {
    e.preventDefault()
    wait(true)
    try {
      const { clientId, secret, folder, copy } = form
      const next = await library('sign-in', { clientId, secret, folder, copy })
      if (next) await done(next)
    } catch (e) {
      toast(e.message)
    } finally {
      wait(false)
    }
  }
  async function copyLink() {
    await library('link')
    toast('Link copied. Open it in a browser on this computer.')
  }
  const type = (name) => (e) => change({ ...form, [name]: e.target.value })
  if (!form) return null
  return (
    <div className="editorShade">
      <form className="shelfEditor googleSetup" onSubmit={submit}>
        <header>
          <h2>Connect Google Drive</h2>
          <button type="button" aria-label="Cancel" onClick={close}>
            <X />
          </button>
        </header>
        <details open={form.fresh}>
          <summary>One-time Google setup</summary>
          <ol>
            <li>
              If Google is already set up for the iPhone app, open{' '}
              <Go page="auth/clients">Clients</Go> in the same project. Choose Create client and then
              Desktop app.
            </li>
            <li>
              Otherwise open <Go page="auth/overview/personal">Google Cloud, Personal mode</Go> with the
              Google account that holds your papers. Choose Desktop app.
            </li>
            <li>
              Copy the Client ID and the Client secret into the fields below. Google shows the secret only
              once. Keep both, because your other Ubuntu computers can use them too.
            </li>
            <li>
              Open the <Go page="apis/library/drive.googleapis.com">Google Drive API</Go> page, check that
              the same project is selected, and choose Enable. Once for all devices is enough.
            </li>
            <li>For a school or work account, your administrator may need to approve this.</li>
          </ol>
        </details>
        <label>
          Client ID
          <input
            required
            spellCheck={false}
            autoComplete="off"
            placeholder="….apps.googleusercontent.com"
            value={form.clientId}
            onChange={type('clientId')}
          />
        </label>
        <label>
          Client secret
          <input
            type="password"
            autoComplete="off"
            placeholder={form.kept ? 'Saved on this computer' : ''}
            value={form.secret}
            onChange={type('secret')}
          />
        </label>
        <label>
          Folder in My Drive
          <input required spellCheck={false} value={form.folder} onChange={type('folder')} />
        </label>
        {papers > 0 && (
          <label className="check">
            <input
              type="checkbox"
              checked={form.copy}
              onChange={(e) => change({ ...form, copy: e.target.checked })}
            />
            Copy the papers, highlights and progress of this library to Google Drive
          </label>
        )}
        <p>
          Use the same folder as on your other devices, such as Folio. Folio creates missing folders. Google
          grants read and write access to your Drive. Folio only uses this folder. The ID, secret and
          sign-in stay on this computer.
        </p>
        <div className="actions">
          {waiting && (
            <span role="status">{progress || 'Continue in your browser. Folio waits for Google.'}</span>
          )}
          {waiting && !progress && (
            <button type="button" onClick={copyLink}>
              Copy link
            </button>
          )}
          <button type="button" onClick={waiting ? () => library('cancel') : close}>
            Cancel
          </button>
          {!waiting && (
            <button type="submit" className="primary">
              <Cloud />
              Sign in with Google
            </button>
          )}
          {waiting && <LoaderCircle className="spin" />}
        </div>
      </form>
    </div>
  )
}

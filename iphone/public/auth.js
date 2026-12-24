// Sign-in pages return here. Microsoft answers in the hash of a popup, which Folio reads itself.
// Google answers in the query, normally in the window of Folio. See src/google.js.
const answer = location.search
const state = new URLSearchParams(answer).get('state')
function handOver() {
  try {
    const name = 'folio:google-request'
    const asked = JSON.parse(localStorage.getItem(name))
    if (asked?.state !== state) return false
    localStorage.setItem(name, JSON.stringify({ ...asked, answer }))
    return true
  } catch {
    return false
  }
}
if (state) {
  if (handOver()) location.replace('/')
  else {
    // An installed iPhone app has its own storage. In another window the code is copied by hand.
    const code = document.getElementById('code')
    code.value = answer
    document.getElementById('wait').hidden = true
    document.getElementById('copy').hidden = false
    document.getElementById('take').onclick = async (e) => {
      const button = e.currentTarget
      code.select()
      await navigator.clipboard.writeText(answer).catch(() => document.execCommand('copy'))
      button.textContent = 'Copied'
    }
  }
}

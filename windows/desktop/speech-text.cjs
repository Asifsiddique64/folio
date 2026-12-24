// Text preparation is for speech only. It never alters a paper or a highlight's offsets.
const units = {
  ms: 'milliseconds',
  μs: 'microseconds',
  µs: 'microseconds',
  ns: 'nanoseconds',
  Hz: 'hertz',
  kHz: 'kilohertz',
  MHz: 'megahertz',
  GHz: 'gigahertz',
  mm: 'millimeters',
  cm: 'centimeters',
  km: 'kilometers',
  kg: 'kilograms',
  mg: 'milligrams',
  'm/s': 'meters per second',
  'km/h': 'kilometers per hour',
  '°C': 'degrees Celsius',
  '°F': 'degrees Fahrenheit',
  dB: 'decibels',
  mL: 'milliliters',
  GB: 'gigabytes',
  MB: 'megabytes',
}
function normalize(text) {
  return text
    .normalize('NFC')
    .replace(/[“”"]/g, '')
    .replace(/[’‘]/g, "'")
    .replace(/[\u00ad\u200b]/g, '')
    .replace(/\be\.\s*g\./gi, 'for example')
    .replace(/\bi\.\s*e\./gi, 'that is')
    .replace(/\bet al\./gi, 'and colleagues')
    .replace(/\bvs\./gi, 'versus')
    .replace(/\bFig\.\s*(?=\d)/gi, 'Figure ')
    .replace(/\bEq\.\s*(?=\d)/gi, 'Equation ')
    .replace(/\bDr\.(?=\s+[A-Z])/g, 'Doctor')
    .replace(/\bU\.S\.(?:A\.)?/g, 'US')
    .replace(/(\d)(?:,)(?=\d{3}\b)/g, '$1')
    .replace(/(\d)\s*[–-]\s*(?=\d)/g, '$1 to ')
    .replace(/(?<!\w)[−-](?=\d)/g, 'minus ')
    .replace(/(\d+(?:\.\d+)?)\s*(m\/s|km\/h|°C|°F|[a-zA-Zμµ]+)\b/g, (match, n, u) => {
      const full = Object.hasOwn(units, u) ? units[u] : null
      return full
        ? n +
            ' ' +
            (n === '1' && !/hertz|per |Celsius|Fahrenheit/.test(full) ? full.replace(/s$/, '') : full)
        : match
    })
    .replace(/%/g, ' percent ')
    .replace(/±/g, ' plus or minus ')
    .replace(/×/g, ' times ')
    .replace(/≤/g, ' less than or equal to ')
    .replace(/≥/g, ' greater than or equal to ')
    .replace(/&/g, ' and ')
    .replace(
      /(\d*)\.(\d+)/g,
      (_, whole, fraction) => (whole || '0') + ' point ' + [...fraction].join(' '),
    )
    .replace(/\b(\d+)\s*([Dd])\b/g, '$1 D')
    .replace(/[–—]/g, ' — ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,:;!?])/g, '$1')
    .trim()
}
const letterNames = [
  'eɪ',
  'biː',
  'siː',
  'diː',
  'iː',
  'ɛf',
  'dʒiː',
  'eɪtʃ',
  'aɪ',
  'dʒeɪ',
  'keɪ',
  'ɛl',
  'ɛm',
  'ɛn',
  'oʊ',
  'piː',
  'kjuː',
  'ɑːɹ',
  'ɛs',
  'tiː',
  'juː',
  'viː',
  'dʌbəljuː',
  'ɛks',
  'waɪ',
  'ziː',
]
const initialism =
  /\b(?:AI|ML|CNN|RNN|LLM|GPT|NLP|DNN|UAV|VLA|GPS|IMU|RGB|PDF|URL|DNA|RNA|MRI|CT|EEG|ECG|GPU|CPU|API|US|UK|IEEE|RGBD|LSTM|SVM|MSE|RMSE|IoU|SD|CI|PCA|ROC|AUC|IoT)s?\b/
async function phones(text, phonemize) {
  const parts = normalize(text).split(new RegExp('(' + initialism.source + '|[.,;:!?()…—]+)', 'g'))
  let result = ''
  for (const piece of parts) {
    if (!piece) continue
    if (initialism.test(piece)) {
      const plural = piece.endsWith('s')
      const letters = (plural ? piece.slice(0, -1) : piece).toUpperCase()
      result +=
        ' ' +
        Array.from(
          letters,
          (letter, i) => (i === letters.length - 1 ? 'ˈ' : 'ˌ') + letterNames[letter.charCodeAt(0) - 65],
        ).join(' ') +
        (plural ? 'z' : '') +
        ' '
    } else if (/^[.,;:!?()…—]+$/.test(piece)) {
      result = result.trimEnd() + piece + ' '
    } else if (piece.trim()) {
      const segments = await phonemize(piece.trim(), 'en-us')
      result += segments
        .join(' ')
        .replace(/r/g, 'ɹ')
        .replace(/x/g, 'k')
        .replace(/ʲ/g, 'j')
        .replace(/ɬ/g, 'l')
    }
  }
  result = result
    .replace(/(^| )hɐz(?= |[,.!?]|$)/g, '$1hæz')
    .replace(/\s+/g, ' ')
    .trim()
  if (result && !/[.!?…]$/.test(result)) result = result.replace(/[,;:]$/, '') + '.'
  return result
}
// The model accepts up to 510 symbols. Prefer complete clauses and never truncate a long sentence.
function phrases(raw, max = 440) {
  const parts = []
  let tail = raw.trim()
  while (tail.length > max) {
    let end = 0
    for (const m of tail.slice(0, max).matchAll(/[,;:—.!?]\s/g))
      if (m.index >= max * 0.42) end = m.index + 1
    if (!end) end = tail.lastIndexOf(' ', max - 1)
    if (end < 1) end = max - 1
    const part = tail.slice(0, end).trim()
    parts.push(/[,;:—.!?]$/.test(part) ? part : part + ',')
    tail = tail.slice(end).trim()
  }
  if (tail) parts.push(tail)
  return parts
}
module.exports = { normalize, phones, phrases }

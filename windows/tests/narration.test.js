import test from 'node:test'
import assert from 'node:assert/strict'
import { phonemize } from 'phonemizer'
import { normalize, phones, phrases } from '../desktop/speech-text.cjs'
import { joinSentences, restoreTrack, trackAt } from '../src/passages.js'
import { playlist } from '../src/paper.js'

test('Speak decimals, measurements, initialisms and punctuation in context', async () => {
  assert.equal(
    normalize('The error was 1.25% at 10–15 km/h.'),
    'The error was 1 point 2 5 percent at 10 to 15 kilometers per hour.',
  )
  assert.equal(
    normalize('1,200 images, 1 ms, 12 ms and 1.05 kg.'),
    '1200 images, 1 millisecond, 12 milliseconds and 1 point 0 5 kilograms.',
  )
  const sound = await phones('Is the GPU faster? Yes, in this case.', phonemize)
  assert.ok(sound.includes('dʒiː ˌpiː ˈjuː'))
  assert.match(sound, /\? .+, .+\.$/)
  assert.match(await phones('Why does it matter?', phonemize), /\?$/)
})
test('Long sentences are joined for speech while legacy listening positions still address the same text', () => {
  const sentence =
    'We compared the measurements with the expected values, '.repeat(5) + 'and confirmed the result.'
  const blocks = [
    { id: 1, page: 1, kind: 'heading', text: 'Introduction' },
    { id: 2, kind: 'body', page: 1, text: sentence + ' Next trial.' },
  ]
  const source = playlist(blocks)
  assert.ok(source.length > 3)
  const combined = joinSentences(source)
  assert.equal(combined.length, 3)
  assert.equal(combined[1].text, sentence)
  assert.equal(combined[2].text, 'Next trial.')
  assert.equal(combined[2].sourceIndex, source.length - 1)
  assert.equal(restoreTrack(combined, source.length - 1), 2)
  assert.equal(restoreTrack(combined, 2), 1)
  assert.deepEqual(
    combined.map((t) => t.pause),
    ['section', 'sentence', 'paragraph'],
  )
  for (const [idx, original] of source.entries()) {
    const t = combined[restoreTrack(combined, idx)]
    assert.equal(t.id, original.id)
    assert.ok(t.start <= original.start && t.end >= original.end)
  }
})
test('A tap leads to the start of its sentence, and nowhere in text that is not read aloud', () => {
  const long =
    'We compared the measurements with the expected values, '.repeat(9) + 'and confirmed the result.'
  const text = '[4] First of all. ' + long + ' [12] Next trial [3, 4]. The end.'
  const blocks = [
    { id: 0, page: 1, kind: 'title', text: 'A short title' },
    { id: 1, page: 1, kind: 'body', text },
    { id: 2, page: 1, kind: 'figure', text: 'Figure 1. A boat. It is blue.' },
    { id: 3, page: 2, kind: 'reference', text: '[1] A. Author. A paper.' },
    { id: 4, page: 2, kind: 'body', text: 'Thanks to all. Really.', silent: true },
    { id: 5, page: 2, kind: 'body', text: 'After that.' },
  ]
  const source = playlist(blocks)
  assert.ok(source.filter((t) => t.continued).length > 1)
  for (const tracks of [source, joinSentences(source)]) {
    const at = (id, word) => tracks[trackAt(tracks, id, blocks[id].text.indexOf(word))]
    for (const sentence of ['First of all.', long, 'Next trial', 'The end.']) {
      const from = text.indexOf(sentence)
      const first = trackAt(tracks, 1, from)
      assert.ok(tracks[first].start <= from && sentence.startsWith(tracks[first].text.slice(0, 9)))
      // Every character of the sentence, and the gap after it, leads to the same place.
      for (let i = 0; i <= sentence.length; i++) assert.equal(trackAt(tracks, 1, from + i), first)
    }
    assert.equal(at(1, '[4]').text, 'First of all.')
    assert.equal(tracks[trackAt(tracks, 1, text.length)].text, 'The end.')
    assert.equal(at(0, 'title').text, 'A short title')
    assert.equal(at(5, 'that').text, 'After that.')
    for (const id of [2, 3, 4]) assert.equal(trackAt(tracks, id, 3), -1)
  }
  const captions = playlist(blocks, true)
  for (const offset of [0, 14, 25]) {
    assert.equal(captions[trackAt(captions, 2, offset)].text, 'Figure. A boat.')
  }
  assert.equal(trackAt([], 0, 0), -1)
})
test('Long utterances prefer clause boundaries without silently dropping words', () => {
  const long = 'the longer first clause, the next clause is a little longer still and comes to a stop.'
  const pieces = phrases(long, 42)
  assert.ok(pieces.every((p) => p.length <= 42))
  assert.equal(pieces[0], 'the longer first clause,')
  assert.equal(pieces.join(' ').replaceAll(',', ''), long.replaceAll(',', ''))
})

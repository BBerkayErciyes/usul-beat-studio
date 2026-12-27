/** What the page needs from a MIDI file. Ticks count from the start of the file. */
export type MidiBeat = {
  ticksPerQuarter: number
  meter: readonly [number, number]
  totalTicks: number
  notes: readonly { tick: number; note: number; velocity: number }[]
}

export class MidiError extends Error {
  override name = 'MidiError'
}

const META = 0xff
const END_OF_TRACK = 0x2f
const TIME_SIGNATURE = 0x58
const NOTE_ON = 0x9
/** Data bytes of the channel messages 0x8 to 0xe. */
const DATA_BYTES = [2, 2, 2, 2, 1, 1, 2]

/** Reads the files of our own writer: metrical time, one meter for the whole file. */
export function parseMidi(data: ArrayBuffer): MidiBeat {
  try {
    return parse(new DataView(data))
  } catch (error) {
    if (error instanceof RangeError) throw new MidiError('The file ends too early')
    throw error
  }
}

function parse(view: DataView): MidiBeat {
  if (view.getUint32(0) !== 0x4d546864) throw new MidiError('Not a MIDI file') // "MThd"
  const tracks = view.getUint16(10)
  const ticksPerQuarter = view.getUint16(12)
  if (ticksPerQuarter === 0 || ticksPerQuarter & 0x8000) throw new MidiError('Unsupported time division')

  let meter: MidiBeat['meter'] = [4, 4]
  let totalTicks = 0
  const notes: { tick: number; note: number; velocity: number }[] = []

  let position = 8 + view.getUint32(4)
  const byte = () => view.getUint8(position++)
  const variableLength = () => {
    let value = 0
    for (let next = 0x80; next & 0x80; ) {
      next = byte()
      value = value * 128 + (next & 0x7f)
    }
    return value
  }

  for (let track = 0; track < tracks; track++) {
    if (view.getUint32(position) !== 0x4d54726b) throw new MidiError('Track expected') // "MTrk"
    const end = position + 8 + view.getUint32(position + 4)
    position += 8
    let tick = 0
    let status = 0
    while (position < end) {
      tick += variableLength()
      // Running status: a message without a status byte repeats the last one.
      if (view.getUint8(position) & 0x80) status = byte()
      if (status === META) {
        const type = byte()
        const length = variableLength()
        if (type === TIME_SIGNATURE) meter = [view.getUint8(position), 2 ** view.getUint8(position + 1)]
        if (type === END_OF_TRACK) totalTicks = Math.max(totalTicks, tick)
        position += length
      } else if (status >= 0xf0) {
        position += variableLength()
      } else if (status >= 0x80) {
        const first = byte()
        const second = DATA_BYTES[(status >> 4) - 8] === 2 ? byte() : 0
        if (status >> 4 === NOTE_ON && second > 0) notes.push({ tick, note: first, velocity: second })
      } else {
        throw new MidiError('Status byte expected')
      }
    }
    position = end
  }
  if (totalTicks === 0) throw new MidiError('The file has no length')
  return { ticksPerQuarter, meter, totalTicks, notes }
}

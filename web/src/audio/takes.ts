/** Which take each hit of a stroke uses: a layer and a take. The same rules as worker/src/usul_worker/takes.py. */
export type Choice = readonly [layer: number, take: number]

/** Kit format 1: every layer uses its takes in turn. `takes` counts them per layer. */
export function inTurn(layers: readonly number[], takes: readonly number[]): Choice[] {
  const turns = takes.map(() => 0)
  return layers.map((layer) => [layer, turns[layer]++ % takes[layer]])
}

/**
 * Kit format 2: in turn, but never the same recording twice in a row, also from the end of the loop to its beginning.
 * `recordings` has the number of the recording behind every take of every layer. The reasons are in takes.py.
 */
export function withoutRepeats(layers: readonly number[], recordings: readonly (readonly number[])[]): Choice[] {
  const count = layers.length
  const change = layers.findIndex((layer, i) => layer !== layers[(i + count - 1) % count])
  const first = Math.max(0, change)
  const turns = recordings.map(() => 0)
  const chosen = new Array<Choice>(count)
  let last: number | undefined
  let opening: number | undefined
  for (let step = 0; step < count; step++) {
    const hit = (first + step) % count
    const layer = layers[hit]
    const own = recordings[layer]
    const isFree = (number: number) => number !== last && !(step === count - 1 && number === opening)
    const order = own.map((_, skip) => (turns[layer] + skip) % own.length)
    const take = order.find((each) => isFree(own[each]))
    const borrowed = take === undefined && own.length > 1 ? findTake(recordings, isFree) : undefined
    const choice: Choice = borrowed ?? [layer, take ?? order[0]]
    chosen[hit] = choice
    if (choice[0] === layer) turns[layer] = choice[1] + 1
    last = recordings[choice[0]][choice[1]]
    if (step === 0) opening = last
  }
  return chosen
}

function findTake(
  recordings: readonly (readonly number[])[],
  isFree: (number: number) => boolean,
): Choice | undefined {
  for (const [layer, numbers] of recordings.entries()) {
    const take = numbers.findIndex(isFree)
    if (take >= 0) return [layer, take]
  }
  return undefined
}

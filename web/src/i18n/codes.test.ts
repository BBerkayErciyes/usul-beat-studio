/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { en } from './en.ts'
import { tr } from './tr.ts'

const BACKEND = '../backend/src/main/java'
const WORKER = '../worker/src/usul_worker/job.py'
const CODE = /"([A-Z]+(?:_[A-Z]+)+)"/g

/** The page cannot send these, or the general text says all there is to say. */
const NOT_FOR_PEOPLE = ['RANGE_NOT_SATISFIABLE', 'INVALID_PAGE', 'INVALID_IDEMPOTENCY_KEY', 'IDEMPOTENCY_KEY_REUSED', 'INTERNAL_ERROR']

const codesIn = (text: string) => [...text.matchAll(CODE)].map(([, code]) => code)

test('every reason that the server or the worker can give has a text in both languages', () => {
  const java = readdirSync(BACKEND, { recursive: true, encoding: 'utf-8' })
    .filter((file) => file.endsWith('.java'))
    .flatMap((file) => codesIn(readFileSync(join(BACKEND, file), 'utf-8')))
  const codes = new Set([...java, ...codesIn(readFileSync(WORKER, 'utf-8'))])
  expect(codes.size).toBeGreaterThan(20)
  for (const texts of [en, tr]) {
    const known = [...Object.keys(texts.problems), ...Object.keys(texts.failures)]
    expect([...codes].filter((code) => !known.includes(code) && !NOT_FOR_PEOPLE.includes(code))).toEqual([])
  }
})

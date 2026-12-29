// Local observation only. Run after the test suite, outside CI.
import { prepare } from '@nubbist/expressions'
import { context, schema } from './examples.ts'

for (const source of [
  'record.durationSeconds > DURATION(8, 0, 0)',
  'SUM(enrolments.lookupRecords({course_id:record.id}), "durationSeconds") / 60',
]) {
  const run = prepare(source, schema)
  const expected = run(context)
  for (const [label, evaluate] of [
    ['prepare + run', () => prepare(source, schema)(context)],
    ['reuse', () => run(context)],
  ] as const) {
    const samples = []
    for (let trial = 0; trial < 6; trial++) {
      const start = performance.now()
      for (let i = 0; i < 10000; i++) {
        if (evaluate() !== expected) throw new Error('Unstable result')
      }
      if (trial) samples.push((performance.now() - start) / 10)
    }
    console.log(source, label, samples.sort((a, b) => a - b)[2].toFixed(2), 'µs per call')
  }
}

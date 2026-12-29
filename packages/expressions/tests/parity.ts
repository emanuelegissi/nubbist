// Fixed test entry bundled for Chromium and executed directly by Node.
import { errors, examples, outcome } from './examples.ts'

const results = [...examples, ...errors].map(([source]) => outcome(source))
console.log(JSON.stringify(results))

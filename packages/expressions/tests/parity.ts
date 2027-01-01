// Fixed test entry bundled for Chromium and executed directly by Node.
import { preparePolicy } from '@nubbist/expressions'
import {
  errors,
  examples,
  outcome,
  pageOutcome,
  pagePolicies,
  policies,
  styleOutcome,
  styles,
} from './examples.ts'

const results = [...examples, ...errors].map(([source]) => outcome(source))
console.log(
  JSON.stringify([
    ...results,
    ...policies.map(([source]) => outcome(source, preparePolicy)),
    ...styles.map(([source]) => styleOutcome(source)),
    ...pagePolicies.map(([source]) => pageOutcome(source)),
  ]),
)

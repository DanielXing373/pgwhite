import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { importInviteCodes, isValidImportInvite } from '../../server/utils/importInvite'

describe('import invite gate', () => {
  it('no configured codes: everything is rejected', () => {
    const codes = importInviteCodes({})
    assert.deepEqual(codes, [])
    assert.equal(isValidImportInvite('anything-at-all', codes), false)
    assert.equal(isValidImportInvite('', codes), false)
  })
  it('accepts only a configured code; ignores codes shorter than 8 characters', () => {
    const codes = importInviteCodes({ IMPORT_INVITE_CODES: ' short , pgw-test-code-1234 ' })
    assert.deepEqual(codes, ['pgw-test-code-1234'])
    assert.equal(isValidImportInvite('pgw-test-code-1234', codes), true)
    assert.equal(isValidImportInvite(' pgw-test-code-1234 ', codes), true)
    assert.equal(isValidImportInvite('pgw-test-code-123', codes), false)
    assert.equal(isValidImportInvite('short', codes), false)
    assert.equal(isValidImportInvite(undefined, codes), false)
  })
})

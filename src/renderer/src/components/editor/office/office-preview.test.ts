import { expect, it } from 'vitest'
import { officeFileKey } from './office-preview'

it('only accepts a single resource-service file key, never a caller-selected download target', () => {
  const key = '0123456789abcdef0123456789abcdef.bin'
  const url = `http://fangzhen.thinkgs.cn/download?file=${key}`
  expect(officeFileKey([{ url }])).toBe(key)
  expect(officeFileKey([{ url: `https://elsewhere.invalid/download?file=${key}` }])).toBeNull()
  expect(officeFileKey([{ url: `${url}&file=${key}` }])).toBeNull()
  expect(officeFileKey([{ url }, { url }])).toBeNull()
  expect(officeFileKey([{ url: '/download?file=../private.bin' }])).toBeNull()
})

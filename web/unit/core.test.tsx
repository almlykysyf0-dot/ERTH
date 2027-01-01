import React from 'react'
import { expect, it } from 'vitest'
import { render, fireEvent, screen } from '@testing-library/react'
import { Comparison, step, err, lang } from '../app/common'
import { ordered } from '../app/graph'
import { multiply } from '../app/science'
it('allows a keyboard-operable image comparison', () => {
  render(<Comparison before="/old" after="/new" />)
  const range = screen.getByRole('slider') as HTMLInputElement
  fireEvent.change(range, { target: { value: 74 } })
  expect(range.value).toEqual('74')
})
it('switches direction and messages', () => {
  lang(true)
  expect(document.documentElement.dir).toEqual('ltr')
  expect(err('denied')).toMatch(/denied/)
  lang(false)
  expect(document.documentElement.dir).toEqual('rtl')
  expect(err('denied')).toMatch(/صلاحية/)
})
it('validates topology and types', () => {
  const nodes = ['in', 'gray', 'out'].map((id) => ({
    id,
    position: { x: 1, y: 1 },
    data: id === 'gray' ? { step: step(id) } : {},
  }))
  const edges = [
    { source: 'in', target: 'gray' },
    { source: 'gray', target: 'out' },
  ]
  expect(ordered(nodes, edges, 'image')).toHaveLength(1)
  expect(() => ordered(nodes, edges, 'audio')).toThrow()
  expect(() => ordered(nodes, [edges[0], { source: 'gray', target: 'gray' }], 'image')).toThrow()
})
it('computes a mean kernel and preserves constant fields', () => {
  expect(multiply([1, 2, 3, 4, 5, 6, 7, 8, 9], 0)).toBe(5)
  expect(multiply(Array(9).fill(127), 1)).toBe(127)
  expect(multiply(Array(9).fill(127), 2)).toBe(0)
})

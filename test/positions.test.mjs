// Postes de chaque champion (depuis le 28 décembre 2026) : parties à chaque poste, pour que l'app
// attribue les postes des deux équipes dès la sélection.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { POSITION_ROLES, buildPositions, emptyState } from '../src/aggregate.mjs'

const stateWith = (champs) => ({ ...emptyState('16.24', 0), champs })

test('postes : parties de chaque champion à chaque poste, colonnes dans l’ordre', () => {
  const states = {
    jungle: stateWith({ Trundle: { g: 4002.4, w: 2000 }, Warwick: { g: 17246, w: 8800 } }),
    top: stateWith({ Trundle: { g: 9000, w: 4500 }, Yorick: { g: 16000, w: 8000 } }),
    support: stateWith({ Trundle: { g: 87, w: 40 } }),
    mid: stateWith({}),
    bot: stateWith({ Rare: { g: 3, w: 1 } })
  }
  const p = buildPositions(states)
  assert.deepEqual(p.roles, POSITION_ROLES)
  assert.deepEqual(p.champs.Trundle, [9000, 4002, 0, 0, 87])
  assert.deepEqual(p.champs.Yorick, [16000, 0, 0, 0, 0])
  assert.deepEqual(p.champs.Warwick, [0, 17246, 0, 0, 0])
  // Moins de 20 parties en tout : écarté.
  assert.equal(p.champs.Rare, undefined)
})

test('postes : seulement ceux collectés (variable ROLES)', () => {
  const p = buildPositions({ jungle: stateWith({ Trundle: { g: 400, w: 200 } }) })
  assert.deepEqual(p.roles, ['jungle'])
  assert.deepEqual(p.champs.Trundle, [400])
})

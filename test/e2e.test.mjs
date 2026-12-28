// Test de bout en bout : la collecte complète (deux niveaux de jeu) sur de faux serveurs Riot.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const out = mkdtempSync(join(tmpdir(), 'tactique-e2e-'))
const run = (env = {}) =>
  spawnSync(
    process.execPath,
    ['--import', './test/e2e/mock-fetch.mjs', 'src/run.mjs', '--minutes', '1', '--regions', 'euw1', '--gold-regions', 'euw1', '--min-games', '5', '--out', out],
    { encoding: 'utf-8', env: { ...process.env, RIOT_API_KEY: 'RGAPI-test', ...env }, timeout: 120000 }
  )

test('collecte complète : Master+ et Or à Émeraude, puis réglage le lendemain', () => {
  const first = run()
  assert.equal(first.status, 0, first.stdout + first.stderr)
  assert.match(first.stdout, /clé production/) // limites lues dans les en-têtes du faux serveur
  const master = JSON.parse(readFileSync(join(out, 'meta.json'), 'utf-8'))
  const gold = JSON.parse(readFileSync(join(out, 'meta-gold.json'), 'utf-8'))
  assert.equal(master.bracket, 'master')
  assert.equal(gold.bracket, 'gold')
  assert.ok(master.builds.some((b) => b.id === 'LeeSin'))
  // Départs courants avec leur part (ici tous les joueurs commencent par le familier).
  const lee = master.builds.find((b) => b.id === 'LeeSin')
  assert.deepEqual(lee.startOptions[0].items, ['Scorchclaw Pup'])
  assert.equal(lee.startOptions[0].share, 1)
  assert.ok(gold.sampleGames > 0)
  // Taux de victoire selon la composition adverse, et taux de bannissement.
  assert.equal(master.junglers.Viego.banRate, 1)
  assert.equal(master.junglers.LeeSin.banRate, 0)
  assert.ok(existsSync(join(out, 'state', '16.21.json')))
  assert.ok(existsSync(join(out, 'state', 'gold', '16.21.json')))
  // Une méta par poste, pour chaque niveau (la jungle garde meta.json).
  for (const role of ['top', 'mid', 'bot', 'support']) {
    const m = JSON.parse(readFileSync(join(out, `meta-${role}.json`), 'utf-8'))
    assert.equal(m.role, role)
    assert.ok(m.builds.length > 0 && m.builds.every((b) => b.pet === null))
    assert.ok(Object.keys(m.profiles).length > 0) // profils repris de la jungle
    assert.ok(existsSync(join(out, `meta-gold-${role}.json`)))
    assert.ok(existsSync(join(out, 'state', role, '16.21.json')))
  }
  assert.equal(master.role, 'jungle')
  // Postes de chaque champion, les mêmes dans toutes les métas d'un niveau (depuis le 28/12/2026).
  assert.deepEqual(master.positions.roles, ['top', 'jungle', 'mid', 'bot', 'support'])
  assert.ok(master.positions.champs.LeeSin[1] > 0)
  assert.deepEqual(
    JSON.parse(readFileSync(join(out, 'meta-top.json'), 'utf-8')).positions,
    master.positions
  )

  // Classé seulement (depuis le 3 décembre 2026) : ni ARAM, ni modes, ni augments.
  for (const f of ['meta-aram.json', 'meta-urf.json', 'meta-mayhem.json', 'meta-augments.json'])
    assert.ok(!existsSync(join(out, f)), f)
  assert.ok(!existsSync(join(out, 'state', 'modes')))
  assert.doesNotMatch(first.stdout, /ARAM|Augments|Modes/)
  assert.doesNotMatch(first.stderr, /hors classé/)

  // Objet suivant (4e et 5e objets) : mesures publiées et courbe de victoire selon l'avance.
  const lee2 = master.builds.find((b) => b.id === 'LeeSin')
  assert.ok(Object.keys(lee2.next.base).includes('Guardian Angel'), JSON.stringify(lee2.next))
  assert.ok(lee2.next.after['Guardian Angel'] || lee2.next.after['Edge of Night'])
  assert.equal(master.lead.p['3'].length, 7)
  assert.equal(master.nextModel.measured, false)

  // Le lendemain (mêmes parties déjà vues) : la méta de la veille sert au backtest et au réglage.
  const second = run({ MOCK_DAY: '2' })
  assert.equal(second.status, 0, second.stdout + second.stderr)
  assert.match(second.stdout, /\[Master\+\] réglage du moteur : 1200 parties/)
  assert.match(second.stdout, /\[Master\+ · top\] réglage du moteur : 1200 parties/)
  assert.match(second.stdout, /\[Or à Émeraude\] réglage du moteur : 400 parties/)
  assert.match(second.stdout, /\[Master\+\] backtest/)
  // Conseils d'objet suivant de la veille jugés sur les parties du jour.
  const day2 = JSON.parse(readFileSync(join(out, 'meta.json'), 'utf-8'))
  assert.ok(day2.backtest.next.decisions > 0, JSON.stringify(day2.backtest))
  assert.equal(day2.backtest.next.gammas.length, 5)
  // Variantes du conseil jugées sur les mêmes achats, et conseil de l'app publié dans chaque méta.
  assert.equal(day2.backtest.next.variants.ref, 'complet')
  assert.ok(day2.backtest.next.variants.vs.brut.decisions > 0, JSON.stringify(day2.backtest.next.variants))
  assert.equal(day2.advice.variant, 'complet')
  assert.equal(JSON.parse(readFileSync(join(out, 'meta-gold-top.json'), 'utf-8')).advice.variant, 'complet')
  assert.match(second.stdout, /Conseil de l'app : complet/)
  // Les parties déjà vues ne sont pas recomptées.
  const third = run({ MOCK_DAY: '2' })
  assert.match(third.stdout, /\[Master\+\] terminé : 0 nouvelles parties/)
})

test('format des réponses changé : rien n’est publié', () => {
  const before = readFileSync(join(out, 'meta.json'), 'utf-8')
  const broken = run({ MOCK_BROKEN: '1', MOCK_DAY: '3' })
  assert.equal(broken.status, 1)
  assert.match(broken.stderr, /Données Riot inattendues/)
  assert.equal(readFileSync(join(out, 'meta.json'), 'utf-8'), before)
  rmSync(out, { recursive: true, force: true })
})

import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { expect, test, type Page } from '@playwright/test'
import type { Tournament } from '../src/lib/tournamentsApi'
import { expectAdminActionLayout, expectMatchingAdminLayout, expectMatchingControlHeights, expectMatchingDivisionWidths, expectSingleRowNavigation } from './form-control-checks'

const captureUiScreenshots = process.env.CAPTURE_UI_SCREENSHOTS === '1'
const currentDirectory = path.dirname(fileURLToPath(import.meta.url))

function sanitizePathSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'local'
}

function getBranchName(): string {
  try {
    const branchName = execSync('git rev-parse --abbrev-ref HEAD', {
      cwd: path.resolve(currentDirectory, '..', '..'),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()

    if (!branchName || branchName === 'HEAD') {
      return 'local'
    }

    return sanitizePathSegment(branchName)
  } catch {
    return 'local'
  }
}

const screenshotDirectory = path.resolve(currentDirectory, '..', '..', 'docs', 'pr-screenshots', getBranchName())

async function captureScreenshot(page: Page, fileName: string) {
  if (!captureUiScreenshots) {
    return
  }

  await mkdir(screenshotDirectory, { recursive: true })
  await page.screenshot({ path: path.join(screenshotDirectory, fileName), fullPage: true })
}

test('register, assign divisions, start season, enter result, and view division standings', async ({ page, browser }) => {
  const leagueName = 'Cardiff Premier League'
  await page.goto('/')
  const brandIcon = page.getByRole('link', { name: 'Go to home page' }).locator('img')
  await expect(brandIcon).toHaveJSProperty('naturalWidth', 96)
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.png')
  const homeLeague = page.getByRole('region', { name: 'League matches' })
  const homeTournaments = page.getByRole('region', { name: 'Tournaments' })
  const homeToolbar = page.getByRole('navigation', { name: 'Primary' })
  await expect(homeToolbar.getByRole('link')).toHaveText(['League', 'Tournaments', 'Player stats', 'Records'], { useInnerText: true })
  await expect(homeToolbar.getByRole('link', { name: 'Records' })).toHaveAttribute('href', '/players/records')
  await expect(page.getByRole('banner').getByRole('link', { name: 'Admin', exact: true })).toHaveAttribute('href', '/admin')
  await expect(homeTournaments.getByRole('link', { name: 'Browse tournaments' })).toHaveAttribute('href', '/tournaments')
  await expect(homeLeague.getByRole('link', { name: 'Browse divisions' })).toHaveAttribute('href', '/divisions')
  await expect(homeLeague.getByRole('link', { name: 'Register for the league' })).toBeVisible()
  await expect(homeTournaments.getByText('No tournaments are accepting entries right now.')).toBeVisible()
  await captureScreenshot(page, 'home-competitions.png')
  await page.setViewportSize({ width: 320, height: 850 })
  await expectSingleRowNavigation(page, 4)
  await page.setViewportSize({ width: 375, height: 850 })
  await expectSingleRowNavigation(page, 4)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await captureScreenshot(page, 'home-competitions-mobile.png')
  await page.setViewportSize({ width: 1280, height: 720 })
  await homeLeague.getByRole('link', { name: 'Browse divisions' }).click()
  await expect(page).toHaveURL(/\/divisions$/)
  await expect(page.getByRole('heading', { name: 'League divisions', level: 1 })).toBeVisible()
  await captureScreenshot(page, 'league-divisions.png')
  const leagueNavigation = page.getByRole('navigation', { name: 'Primary' })
  await expect(leagueNavigation.getByRole('link', { name: 'League' })).toHaveAttribute('aria-current', 'page')
  await expect(leagueNavigation.getByRole('link', { name: 'Tournaments', exact: true })).toHaveAttribute('href', '/tournaments')
  const registerAction = page.locator('.hero-actions').first().getByRole('link', { name: 'Register', exact: true })
  await expect(registerAction).toHaveAttribute('href', '/register')
  await expect(registerAction).toHaveCSS('background-image', /linear-gradient/)
  const players = [
    ['Luke Humphries', 'The Freeze'],
    ['Michael Smith', 'Bully Boy'],
    ['Gerwyn Price', 'The Iceman'],
    ['Peter Wright', 'Snakebite'],
    ['Nathan Aspinall', 'The Asp'],
    ['Rob Cross', 'Voltage'],
    ['Jonny Clayton', 'The Ferret'],
    ['Damon Heta', 'The Heat'],
  ]

  await page.goto('/register')
  await expect(page.getByText('No previous players are available to enter this competition.')).toBeVisible()
  await expect(page.getByLabel('Full name')).toHaveCount(0)
  await captureScreenshot(page, 'register-open.png')
  await page.getByRole('link', { name: 'Sign up as a new player' }).click()
  const registrationRequests: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/players/register')) registrationRequests.push(request.url())
  })
  await expect(page.getByLabel('Full name')).toBeEnabled()
  await page.getByLabel('Full name').fill('a'.repeat(61))
  await page.getByLabel('Nickname').fill('b'.repeat(31))
  await page.getByRole('button', { name: /register for the league/i }).click()
  await expect(page.getByLabel('Full name')).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByLabel('Nickname')).toHaveAttribute('aria-invalid', 'true')
  expect(registrationRequests).toHaveLength(0)

  for (const [displayName, nickname] of players) {
    await page.goto('/register?new=1')
    await expect(page.getByLabel('Full name')).toBeEnabled()
    await page.getByLabel('Full name').fill(displayName)
    await page.getByLabel('Nickname').fill(nickname)
    await page.getByRole('button', { name: /register for the league/i }).click()
    await expect(page.getByText(new RegExp(`${nickname} is registered and waiting for division assignment`, 'i'))).toBeVisible()
  }

  await captureScreenshot(page, 'league-new-player.png')
  await page.setViewportSize({ width: 375, height: 850 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await captureScreenshot(page, 'league-register-mobile.png')
  await page.setViewportSize({ width: 1280, height: 720 })
  await expectMatchingControlHeights(page)

  await page.goto('/admin')
  await page.getByLabel('Username').fill('admin')
  await page.getByLabel('Password').fill('change-me')
  await expectMatchingControlHeights(page)
  await page.getByRole('button', { name: /unlock admin tools/i }).click()

  await expect(page.getByRole('heading', { name: /league settings/i })).toBeVisible()
  await expectMatchingControlHeights(page)
  await expectMatchingAdminLayout(page)
  await page.getByLabel('League name').fill(leagueName)
  await page.getByRole('button', { name: /save config/i }).click()
  await expect(page.getByText(leagueName, { exact: true })).toBeVisible()

  await page.getByLabel('Division count').fill('2')
  await page.getByRole('button', { name: /create divisions/i }).click()

  const divisionNameInputs = page.getByLabel('Division name')
  await expect(divisionNameInputs.first()).toBeVisible()
  await divisionNameInputs.nth(0).fill('Premier Division')
  await page.getByLabel('Slack public channel').nth(0).fill('CPREMIER')
  await page.getByRole('button', { name: /save division/i }).nth(0).click()

  await divisionNameInputs.nth(1).fill('Challenger Division')
  await page.getByLabel('Slack public channel').nth(1).fill('CCHALLENGER')
  await page.getByRole('button', { name: /save division/i }).nth(1).click()

  const divisionSelects = page.locator('select[aria-label$=" division"]')
  for (let index = 0; index < 4; index++) {
    await divisionSelects.nth(index).selectOption({ label: 'Premier Division' })
  }
  for (let index = 4; index < 8; index++) {
    await divisionSelects.nth(index).selectOption({ label: 'Challenger Division' })
  }

  await captureScreenshot(page, 'admin-pre-start.png')
  await expectMatchingControlHeights(page)
  await expectAdminActionLayout(page)
  await expectMatchingDivisionWidths(page)

  await page.getByRole('button', { name: /start season/i }).click()
  await expect(page.getByText(/registration is locked/i)).toBeVisible()
  await expect(page.getByRole('button', { name: /start season/i })).toHaveCount(0)
  const unavailableClose = page.getByRole('button', { name: 'Close league', exact: true })
  await expect(unavailableClose).toBeDisabled()
  await expect(unavailableClose).toHaveCSS('background-image', 'none')
  await expect(unavailableClose).toHaveCSS('cursor', 'not-allowed')
  const closeWidth = await unavailableClose.evaluate((button) => button.getBoundingClientRect().width / parseFloat(getComputedStyle(document.documentElement).fontSize))
  expect(closeWidth).toBeGreaterThanOrEqual(12)
  const adminCards = page.locator('.admin-settings-grid > article').evaluateAll((cards) => cards.slice(0, 2).map(card => card.getBoundingClientRect().height))
  const [settingsHeight, divisionsHeight] = await adminCards
  expect(settingsHeight).toBeCloseTo(divisionsHeight)
  const mappings = page.getByRole('region', { name: 'Autodarts mappings' })
  const mappingPlayer = mappings.getByRole('combobox', { name: 'Player', exact: true })
  const mappingUsername = mappings.getByLabel('Autodarts username')
  const mappingOption = mappingPlayer.getByRole('option', { name: /Luke Humphries/ })
  const mappingLabel = (await mappingOption.textContent())!
  await mappingPlayer.selectOption({ label: mappingLabel })
  await mappingUsername.fill('smoke-luke')
  await mappings.getByRole('button', { name: 'Save mapping' }).click()
  const savedMappings = mappings.getByRole('list', { name: 'Mapped players' })
  await expect(savedMappings.getByText('smoke-luke', { exact: true })).toBeVisible()
  await expect(mappingOption).toHaveCount(0)
  if (captureUiScreenshots) {
    await mkdir(screenshotDirectory, { recursive: true })
    await mappings.screenshot({ path: path.join(screenshotDirectory, 'autodarts-mappings.png') })
  }
  await savedMappings.getByRole('button', { name: /Edit mapping for .*Luke Humphries/ }).click()
  await expect(mappingUsername).toBeFocused()
  await expect(mappingUsername).toHaveValue('smoke-luke')
  await mappingUsername.fill('smoke-luke-edited')
  await mappings.getByRole('button', { name: 'Save mapping' }).click()
  await expect(savedMappings.getByText('smoke-luke-edited', { exact: true })).toBeVisible()
  await savedMappings.getByRole('button', { name: /Remove mapping for .*Luke Humphries/ }).click()
  await expect(mappingOption).toHaveCount(1)
  await captureScreenshot(page, 'admin-post-start.png')

  await page.goto('/divisions')
  const deadline = page.getByRole('region', { name: 'Final week and catch-up deadline' })
  await expect(deadline.getByText('Finish outstanding fixtures by')).toBeVisible()
  await expect(deadline.locator('time')).toHaveText([/09:00 UK time/, /09:00 UK time/])
  await expect(deadline.getByText(/autodarts bots to represent both players/i)).toBeVisible()
  await page.setViewportSize({ width: 375, height: 650 })
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await page.getByRole('link', { name: 'View fixtures', exact: true }).last().click()
  await expect(page).toHaveURL(/\/divisions\/division-2$/)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await page.setViewportSize({ width: 1280, height: 720 })


  await page.goto('/admin/divisions/division-1')
  await expect(page.getByRole('heading', { name: /premier division/i })).toBeVisible()
  const editedFixture = page.locator('#p1-1').locator('xpath=ancestor::article[1]')
  await page.locator('#p1-1').fill('3')
  await page.locator('#p2-1').fill('1')
  await page.locator('#a1-1').fill('96.4')
  await page.locator('#a2-1').fill('89.1')
  await editedFixture.getByRole('button', { name: /save score/i }).click()
  await expect(page.getByText(/score saved/i)).toBeVisible()

  await page.route('**/api/divisions/division-1/fixtures', async (route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        current_week: 1,
        weeks: [
          {
            week_number: 1,
            status: 'unlocked',
            reveal_at: '2026-03-23T09:00:00Z',
            fixtures: [
              {
                id: 1,
                player_one: 'The Freeze (Luke Humphries)',
                player_two: 'Bully Boy (Michael Smith)',
                scheduled_at: '2026-03-24T19:30:00Z',
                game_variant: '501',
                legs_to_win: 3,
                result: { player_one_legs: 3, player_two_legs: 1, player_one_average: 96.4, player_two_average: 89.1, winner_id: 1 },
              },
            ],
          },
          {
            week_number: 2,
            status: 'locked',
            reveal_at: '2026-03-30T09:00:00Z',
            fixtures: [{ id: 2, player_one: 'I knew you\'d look', player_two: 'Nothing to see here' }],
          },
        ],
      }),
    })
  })

  await page.goto('/divisions/division-1')
  await expect(page.getByRole('heading', { name: 'Premier Division' })).toBeVisible()
  await expect(page.getByText(/every unlocked fixture in this division has been played so far/i)).toBeVisible()
  const recordedResults = page.getByRole('region', { name: 'Recorded results' })
  const recordedWeek = recordedResults.getByRole('button', { name: 'Week 1', exact: true })
  await expect(recordedWeek).toHaveAttribute('aria-expanded', 'false')
  const fixtureSearch = page.getByRole('combobox', { name: "Find a player's games" })
  await fixtureSearch.fill('luke')
  await expect(recordedWeek).toHaveAttribute('aria-expanded', 'true')
  await expect(recordedResults.getByRole('link', { name: /view match: the freeze/i })).toBeVisible()
  await fixtureSearch.clear()
  await fixtureSearch.blur()
  await expect(recordedWeek).toHaveAttribute('aria-expanded', 'false')
  await captureScreenshot(page, 'public-post-start.png')

  const divisionNavigation = page.getByRole('navigation', { name: 'Division' })
  await expect(divisionNavigation.getByRole('link', { name: 'Fixtures' })).toHaveAttribute('aria-current', 'page')
  await divisionNavigation.getByRole('link', { name: 'Standings' }).click()
  await expect(divisionNavigation.getByRole('link', { name: 'Standings' })).toHaveAttribute('aria-current', 'page')
  await expect(leagueNavigation.getByRole('link', { name: 'Tournaments', exact: true })).toBeVisible()
  await expect(leagueNavigation.getByRole('link', { name: 'Register', exact: true })).toHaveCount(0)
  await expect(page.getByText('The Freeze')).toBeVisible()
  await expect(page.getByText('Luke Humphries')).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'LW' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'LL' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Division movement' })).toHaveCount(0)
  await captureScreenshot(page, 'standings-post-start.png')

  await leagueNavigation.getByRole('link', { name: 'Player stats' }).click()
  await expect(page.getByRole('heading', { name: 'Player stats', exact: true })).toBeVisible()
  await expect(page.getByRole('status')).toHaveText('8 profiles')
  await captureScreenshot(page, 'player-directory.png')
  const playerSearch = page.getByRole('searchbox', { name: 'Search by player name' })
  await playerSearch.fill('lUkE   hUm')
  await expect(page.getByRole('status')).toHaveText('1 profile')
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 850 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    if (width === 375) await captureScreenshot(page, 'player-directory-mobile.png')
  }
  await playerSearch.fill('no such player')
  await expect(page.getByRole('status')).toHaveText('No players match your search.')
  await playerSearch.fill('freeze')
  await page.getByRole('link', { name: /The Freeze/ }).click()
  await expect(page).toHaveURL(/\/players\/\d+$/)
  const career = page.getByRole('region', { name: 'Player career statistics' })
  await expect(career.getByRole('heading', { name: 'The Freeze', exact: true })).toBeVisible()
  await expect(career.getByRole('region', { name: 'Competitions' }).getByRole('link', { name: /Cardiff Premier League/ })).toBeVisible()
  await expect(career.getByRole('region', { name: 'Match history' })).toHaveCount(0)
  await expect(page.locator('.player-display-name')).toHaveText('Luke Humphries')
  const bestPlacements = page.getByRole('region', { name: 'Best placements' })
  await expect(bestPlacements.getByText('No final league placement yet.')).toBeVisible()
  await expect(bestPlacements.getByText('No recorded tournament finish yet.')).toBeVisible()
  await captureScreenshot(page, 'player-career.png')
  const profile = new URL(page.url()).pathname
  const visitor = await browser.newPage({ baseURL: new URL(page.url()).origin })
  try {
    await visitor.goto(profile)
    const photo = visitor.getByRole('img', { name: "The Freeze's profile photo" })
    await expect(photo).toBeHidden()
    const editor = visitor.getByRole('dialog', { name: 'Crop profile photo' })
    await visitor.getByRole('button', { name: 'Upload photo' }).click()
    await expect(editor).toBeVisible()
    await visitor.keyboard.press('Escape')
    await expect(editor).toBeHidden()
    await expect(visitor.getByRole('button', { name: 'Upload photo' })).toBeFocused()
    await visitor.getByRole('button', { name: 'Upload photo' }).click()
    const picker = editor.locator('input[type=file]')
    await picker.setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('invalid image') })
    await expect(editor.getByRole('alert')).toHaveText('This photo could not be opened.')

    const testPhoto = await visitor.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 480
      canvas.height = 240
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#ff0000'
      ctx.fillRect(0, 0, 240, 240)
      ctx.fillStyle = '#0000ff'
      ctx.fillRect(240, 0, 240, 240)
      return canvas.toDataURL('image/png').split(',')[1]
    })
    await picker.setInputFiles({ name: 'landscape.png', mimeType: 'image/png', buffer: Buffer.from(testPhoto, 'base64') })
    await expect(editor.getByRole('img', { name: 'Photo to crop' })).toBeVisible()
    await expect(photo).toBeHidden()
    const frame = editor.getByRole('group', { name: /crop selection area/i })
    await expect(frame).toBeVisible()
    const initialFrame = (await frame.boundingBox())!
    const corner = editor.getByRole('button', { name: /south east drag handle/i })
    const handle = (await corner.boundingBox())!
    await visitor.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
    await visitor.mouse.down()
    await visitor.mouse.move(handle.x + handle.width / 2 - 28, handle.y + handle.height / 2 - 28, { steps: 5 })
    await visitor.mouse.up()
    const resizedFrame = (await frame.boundingBox())!
    expect(resizedFrame.width).toBeLessThan(initialFrame.width)
    expect(Math.abs(resizedFrame.width - resizedFrame.height)).toBeLessThan(1)
    const frameCenter = resizedFrame.x + resizedFrame.width / 2
    await visitor.mouse.move(frameCenter, resizedFrame.y + resizedFrame.height / 2)
    await visitor.mouse.down()
    await visitor.mouse.move(frameCenter - 130, resizedFrame.y + resizedFrame.height / 2, { steps: 5 })
    await visitor.mouse.up()
    const movedFrame = (await frame.boundingBox())!
    expect(movedFrame.x).toBeLessThan(resizedFrame.x)
    await frame.press('ArrowRight')
    expect((await frame.boundingBox())!.x).toBeGreaterThan(movedFrame.x)

    const savePhoto = editor.getByRole('button', { name: 'Save photo' })
    await expect(savePhoto).toHaveCSS('background-image', /linear-gradient/)
    await expect(editor.getByRole('button', { name: 'Cancel' })).toHaveCSS('height', await savePhoto.evaluate(button => getComputedStyle(button).height))
    await savePhoto.click()
    await expect(editor).toBeHidden()
    await expect(visitor.getByText('Profile photo saved.')).toBeVisible()
    await expect(photo).toHaveJSProperty('naturalWidth', 256)
    expect(await photo.evaluate(image => {
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(image as HTMLImageElement, 0, 0)
      return ctx.getImageData(128, 128, 1, 1).data[0]
    })).toBeGreaterThan(245)
    await visitor.reload()
    await expect(photo).toBeVisible()
    await visitor.setViewportSize({ width: 375, height: 850 })
    expect(await visitor.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await expect(visitor.locator('.player-photo-frame')).toHaveCSS('width', '165px')
    const titleBox = await visitor.getByRole('heading', { name: 'The Freeze', exact: true }).boundingBox()
    const photoBox = await photo.boundingBox()
    expect(photoBox!.x).toBeGreaterThan(titleBox!.x)
    await captureScreenshot(visitor, 'player-photo-mobile.png')
    const resetPhoto = visitor.getByRole('button', { name: 'Reset to default' })
    const uploadPhoto = visitor.getByRole('button', { name: 'Upload photo' })
    await expect(uploadPhoto).toHaveCSS('background-image', /linear-gradient/)
    const uploadBox = await uploadPhoto.boundingBox()
    expect(uploadBox!.x).toBeLessThan(photoBox!.x)
    await expect(resetPhoto).toHaveCSS('width', await uploadPhoto.evaluate(button => getComputedStyle(button).width))
    await expect(resetPhoto).toHaveCSS('height', await uploadPhoto.evaluate(button => getComputedStyle(button).height))
    await resetPhoto.click()
    await captureScreenshot(visitor, 'player-photo-public-reset.png')
    await visitor.getByRole('button', { name: 'Remove photo' }).click()
    await expect(visitor.getByText('Default photo restored.')).toBeVisible()
    await visitor.reload()
    await expect(visitor.getByRole('button', { name: 'Upload photo' })).toBeVisible()
    await expect(photo).toBeHidden()
  } finally {
    await visitor.close()
  }

  await page.goto('/register')
  await expect(page.getByText(/registration closed/i)).toBeVisible()
  await expect(page.getByText(/the active season has already started/i)).toBeVisible()

  await page.unroute('**/api/divisions/division-1/fixtures')
  const standingsBefore: string[] = []
  for (const division of ['division-1', 'division-2']) {
    await page.goto(`/admin/divisions/${division}`)
    await expect(page.locator('.admin-fixture-card')).toHaveCount(6)
    const remaining = page.locator('.admin-fixture-card:not(.recorded)')
    while (await remaining.count() > 0) {
      const count = await remaining.count()
      await remaining.first().locator('input[id^="p1-"]').fill('3')
      await remaining.first().locator('input[id^="p2-"]').fill('1')
      await remaining.first().getByRole('button', { name: 'Save score' }).click()
      await expect(remaining).toHaveCount(count - 1)
    }
    await page.goto(`/divisions/${division}/standings`)
    await expect(page.locator('tbody tr')).toHaveCount(4)
    standingsBefore.push(await page.locator('tbody').innerText())
    if (division === 'division-1') {
      await page.goto('/admin')
      await expect(page.getByRole('button', { name: 'Close league' })).toBeDisabled()
    }
  }
  await page.goto('/admin')
  await expect(page.getByRole('button', { name: 'Close league' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Close league' })).toHaveCSS('background-image', /linear-gradient/)
  const closeBounds = await page.getByRole('button', { name: 'Close league' }).boundingBox()
  const helpBounds = await page.locator('#close-league-help').boundingBox()
  if (!closeBounds || !helpBounds) throw new Error('Close controls must be visible')
  expect(closeBounds.x).toBeGreaterThanOrEqual(helpBounds.x + helpBounds.width)
  const lifecycleGaps = await page.getByRole('region', { name: 'Season lifecycle' }).evaluate((card) => {
    const previous = card.previousElementSibling
    const next = card.nextElementSibling
    if (!previous || !next) throw new Error('Expected surrounding admin sections')
    return {
      above: card.getBoundingClientRect().top - previous.getBoundingClientRect().bottom,
      below: next.getBoundingClientRect().top - card.getBoundingClientRect().bottom,
    }
  })
  expect(lifecycleGaps.below).toBeGreaterThan(0)
  expect(lifecycleGaps.above).toBeCloseTo(lifecycleGaps.below)
  page.once('dialog', (dialog) => dialog.dismiss())
  await page.getByRole('button', { name: 'Close league' }).click()
  await expect(page.getByRole('button', { name: 'Close league' })).toBeEnabled()
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Close league' }).click()
  await expect(page.getByRole('heading', { name: 'League completed' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'League completed' })).toBeVisible()
  const lockedRoster = page.locator('.locked-roster')
  await expect(lockedRoster).not.toHaveAttribute('open', '')
  await expect(lockedRoster.getByText('The Freeze (Luke Humphries)', { exact: true })).toBeHidden()
  await lockedRoster.locator('summary').click()
  await expect(lockedRoster.getByText('The Freeze (Luke Humphries)', { exact: true })).toBeVisible()
  await lockedRoster.locator('summary').click()
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    const nextName = await page.getByLabel('Next league name').boundingBox()
    const openRegistration = await page.getByRole('button', { name: 'Open next season registration' }).boundingBox()
    if (!nextName || !openRegistration) throw new Error('Next-season controls must be visible')
    expect(Math.abs(openRegistration.height - nextName.height)).toBeLessThan(1)
    expect(Math.abs(openRegistration.width - nextName.width)).toBeLessThan(1)
    await captureScreenshot(page, `admin-completed-${width}.png`)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  }
  for (const [index, division] of ['division-1', 'division-2'].entries()) {
    await page.goto(`/admin/divisions/${division}`)
    await expect(page.locator('.admin-fixture-card')).toHaveCount(6)
    await expect(page.getByRole('button', { name: 'Save score' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Undo result' })).toHaveCount(0)
    await expect(page.locator('input[id^="p1-"]').first()).toHaveAttribute('readonly', '')
    await page.goto(`/divisions/${division}/standings`)
    await expect(page.locator('tbody')).toHaveText(standingsBefore[index].replace(/\s+/g, ' ').trim(), { useInnerText: true })
    if (index === 0) {
      for (const width of [375, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 })
        await captureScreenshot(page, `standings-completed-${width}.png`)
      }
    }
  }
  await page.goto('/divisions')
  await expect(page.getByText('League completed. Final results remain available.')).toBeVisible()
  await expect(page.getByRole('heading', { name: "View the previous league's scores here" })).toBeVisible()
  await expect(page.getByText('Monday 09:00 unlocks')).toHaveCount(0)
  await page.goto('/admin')
  await page.getByLabel('Next league name').fill('Next League')
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Open next season registration' }).click()
  await expect(page.getByRole('button', { name: 'Start season' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start season' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Start season' })).toHaveCSS('background-image', 'none')
  await expect(page.getByRole('button', { name: 'Start season' })).toHaveCSS('cursor', 'not-allowed')
  await expect(page.getByText(/no players registered yet/i)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open scoring page' })).toHaveCount(0)
  await page.goto('/register')
  const newLeaguePlayer = page.getByRole('link', { name: 'Sign up as a new player' })
  await expect(page.getByLabel('Previous player profile')).toBeVisible()
  await expect(page.getByLabel('Full name')).toHaveCount(0)
  await expect(newLeaguePlayer).toHaveCSS('color', 'rgb(246, 241, 235)')
  await newLeaguePlayer.hover()
  await expect(newLeaguePlayer).toHaveCSS('color', 'rgb(246, 241, 235)')
  await expect(page.getByRole('button', { name: 'Register for the league' })).toBeDisabled()
  await expect(page.getByRole('searchbox')).toHaveCount(0)
  await expect(page.getByLabel('Previous player profile').getByRole('option', { name: /The Freeze/ })).toHaveCount(1)
  await page.getByLabel('Previous player profile').selectOption({ label: `The Freeze / ${leagueName}` })
  const returningIdentity = Number(await page.getByLabel('Previous player profile').inputValue())
  await captureScreenshot(page, 'returning-league.png')
  await page.setViewportSize({ width: 375, height: 900 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await captureScreenshot(page, 'returning-league-mobile.png')
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.getByRole('button', { name: 'Register for the league' }).click()
  await expect(page.getByText('The Freeze is registered and waiting for division assignment.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sign up as a new player' })).toHaveCount(0)
  await captureScreenshot(page, 'league-signup-success.png')
  await page.reload()
  const eligibleLeaguePlayers = page.getByLabel('Previous player profile')
  await expect(eligibleLeaguePlayers.getByRole('option', { name: /The Iceman/ })).toHaveCount(1)
  await expect(eligibleLeaguePlayers.getByRole('option', { name: /The Freeze/ })).toHaveCount(0)
  await page.goto('/divisions')
  await expect(page.getByText(/no divisions have been created yet/i)).toBeVisible()
  await page.goto('/register')
  await page.getByRole('link', { name: 'Sign up as a new player' }).click()
  await page.getByLabel('Full name').fill('Michael Smith')
  await page.getByLabel('Nickname').fill('Bully Boy')
  await page.getByRole('button', { name: 'Register for the league' }).click()
  await expect(page.getByText('Bully Boy is registered and waiting for division assignment.')).toBeVisible()
  await page.goto('/admin')
  await page.getByLabel('Division count').fill('1')
  await page.getByRole('button', { name: 'Create divisions' }).click()
  await expect(page.getByLabel('Division name')).toHaveValue('Division 1')
  const newAssignments = page.locator('select[aria-label$=" division"]')
  await expect(newAssignments).toHaveCount(2)
  for (let index = 0; index < 2; index++) await newAssignments.nth(index).selectOption({ label: 'Division 1' })
  await page.getByRole('button', { name: 'Start season' }).click()
  await expect(page.getByRole('button', { name: 'Close league' })).toBeDisabled()
  await page.goto('/admin/divisions/division-1')
  await expect(page.locator('.admin-fixture-card')).toHaveCount(1)
  await expect(page.locator('.admin-fixture-card.recorded')).toHaveCount(0)
  await expect(page.locator('input[id^="p1-"]')).toHaveValue('')
  const profiles = await (await page.request.get('/api/players')).json()
  const freeze = profiles.filter((profile: { name: string }) => profile.name === 'The Freeze')
  expect(freeze).toEqual([expect.objectContaining({ identity_id: returningIdentity, competition: 'Next League' })])
  await page.goto('/players?q=freeze')
  await page.getByRole('link', { name: /The Freeze/ }).click()
  const careerCompetitions = page.getByRole('region', { name: 'Competitions' })
  await expect(careerCompetitions.getByRole('link', { name: /Next League/ })).toBeVisible()
  await expect(careerCompetitions.getByRole('link', { name: new RegExp(leagueName) })).toBeVisible()
  await careerCompetitions.getByRole('link', { name: /Next League/ }).click()
  const seasons = page.getByRole('navigation', { name: 'League seasons' })
  const current = seasons.getByRole('link', { name: 'Next League' })
  const earlier = seasons.getByRole('link', { name: leagueName })
  await expect(seasons.getByRole('link').first()).toHaveAccessibleName(leagueName)
  await expect(seasons.getByRole('link').last()).toHaveAccessibleName('Next League')
  await expect(current).toHaveAttribute('aria-current', 'page')
  await expect(current.getByText('Viewing')).toBeVisible()
  await captureScreenshot(page, 'player-season-navigation.png')
  await earlier.click()
  await expect(earlier).toHaveAttribute('aria-current', 'page')
  await expect(earlier.getByText('Viewing')).toBeVisible()
  await expect(current.getByText('Viewing')).toHaveCount(0)
  await expect(page).toHaveURL(/\/seasons\/1\/players\//)
  await expect(page.getByRole('region', { name: 'Match history' })).toBeVisible()
  await page.setViewportSize({ width: 375, height: 900 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await captureScreenshot(page, 'player-season-navigation-mobile.png')
  await current.click()
  await expect(current).toHaveAttribute('aria-current', 'page')

  const leader = { profile: freeze[0], rank: 1, value: 3, played: 4, known_matches: 2 }
  const recordRows = [freeze[0], ...profiles.filter((profile: { name: string }) => profile.name !== 'The Freeze')].slice(0, 7)
    .map((profile, index) => ({ ...leader, profile, rank: index + 1, value: 7 - index }))
  await page.route('**/api/players/records', route => route.fulfill({
    json: {
      total_180: recordRows,
      highest_finish: recordRows.map((row, index) => ({ ...row, value: 170 - index * 10 })),
      bullseyes: [{ ...leader, value: 1 }],
      match_average: [{ ...leader, value: 96.4 }],
      best_leg: [],
      wins: recordRows.slice(0, 5).map(row => ({ ...row, known_matches: 4 })),
    },
  }))
  await homeToolbar.getByRole('link', { name: 'Player stats', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Overall records' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Go to home page' }).click()
  await homeToolbar.getByRole('link', { name: 'Records', exact: true }).click()
  await expect(homeToolbar.getByRole('link', { name: 'Records' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('heading', { name: 'Overall records' })).toBeVisible()
  const most180s = page.getByRole('region', { name: 'Most 180s' })
  const highestCheckout = page.getByRole('region', { name: 'Highest checkout' })
  await expect(highestCheckout.getByText('170')).toBeVisible()
  await expect(most180s.getByRole('listitem')).toHaveCount(5)
  await expect(highestCheckout.getByRole('listitem')).toHaveCount(5)
  await expect(page.getByRole('region', { name: 'Most match wins' }).getByRole('button')).toHaveCount(0)
  const toggle = most180s.getByRole('button')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.press('Enter')
  await expect(toggle).toHaveText('Show top 5')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(most180s.getByRole('listitem')).toHaveCount(7)
  await expect(highestCheckout.getByRole('listitem')).toHaveCount(5)
  await captureScreenshot(page, 'player-records-expanded-mobile.png')
  await toggle.click()
  await expect(toggle).toHaveText('Show all 7')
  await expect(most180s.getByRole('listitem')).toHaveCount(5)
  await expect(page.getByRole('region', { name: 'Highest match average' }).getByText('96.40')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Recorded bullseyes' }).getByText('2 of 4 matches with data')).toBeVisible()
  await expect(page.getByText('No complete winning legs have been recorded.')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await captureScreenshot(page, 'player-records-mobile.png')
  await page.setViewportSize({ width: 1280, height: 900 })
  await captureScreenshot(page, 'player-records.png')
  await page.getByRole('region', { name: 'Most 180s' }).getByRole('link', { name: 'The Freeze' }).click()
  await expect(page.getByRole('heading', { name: 'The Freeze' })).toBeVisible()
})

test('middle division shows both movement zones and links to neighboring tables', async ({ page }) => {
  const divisions = [
    { id: 3, name: 'Challenger Division', slug: 'challenger', position: 3 },
    { id: 1, name: 'Premier Division', slug: 'premier', position: 1 },
    { id: 2, name: 'Championship Division', slug: 'championship', position: 2 },
  ]
  const standings = ['The Freeze', 'The Ferret', 'Voltage', 'Snakebite', 'The Asp', 'Hollywood'].map((player, index) => ({
    player, display_name: player, played: 5, won: 5 - index, lost: index,
    legs_for: 15 - index, legs_against: 5 + index, leg_difference: 10 - index * 2, points: (5 - index) * 2,
  }))
  await page.route('**/api/divisions', route => route.fulfill({ json: { divisions } }))
  await page.route('**/api/divisions/*/standings', route => route.fulfill({ json: { standings } }))
  await page.goto('/divisions/championship/standings')
  const table = page.getByRole('table')
  const zone = page.getByRole('group', { name: 'Division movement' })
  await expect(table.getByRole('row', { name: /The Freeze/ })).toContainText('Promotion')
  await expect(table.getByRole('row', { name: /The Ferret/ })).toContainText('Promotion')
  await expect(table.getByRole('row', { name: /Voltage|Snakebite/ }).getByText(/Promotion|Relegation/)).toHaveCount(0)
  await expect(table.getByRole('row', { name: /The Asp/ })).toContainText('Relegation')
  await expect(table.getByRole('row', { name: /Hollywood/ })).toContainText('Relegation')
  await expect(zone.getByText('Provisional until the league ends.')).toBeVisible()
  await expect(zone.getByRole('link', { name: 'Challenger Division' })).toHaveAttribute('href', '/divisions/challenger/standings')
  await page.setViewportSize({ width: 1280, height: 900 })
  await captureScreenshot(page, 'division-movement.png')
  await page.setViewportSize({ width: 375, height: 900 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await captureScreenshot(page, 'division-movement-mobile.png')
  await zone.getByRole('link', { name: 'Premier Division' }).click()
  await expect(page).toHaveURL(/\/premier\/standings$/)
  await expect(table.getByText(/Promotion/)).toHaveCount(0)
  await expect(table.getByText(/Relegation/)).toHaveCount(2)
  await zone.getByRole('link', { name: 'Championship Division' }).click()
  await zone.getByRole('link', { name: 'Challenger Division' }).click()
  await expect(table.getByText(/Promotion/)).toHaveCount(2)
  await expect(table.getByText(/Relegation/)).toHaveCount(0)
})

test('public navigation fits on one line and exposes Admin on mobile', async ({ page }) => {
  await page.route('**/api/season', route => route.fulfill({ json: { registration_open: true, status: 'registration_open' } }))
  await page.goto('/divisions/premier')
  const nav = page.getByRole('navigation', { name: 'Primary' })
  const admin = page.getByRole('link', { name: 'Admin', exact: true })
  const more = page.locator('summary').filter({ hasText: /^More$/ })
  for (const width of [320, 375, 480, 481, 640, 641, 768, 1181, 1280]) {
    await page.setViewportSize({ width, height: 850 })
    await expectSingleRowNavigation(page, 4)
    const adminControl = width <= 640 ? more : admin
    await expect(adminControl).toBeVisible()
    const adminHeight = await adminControl.evaluate(control => control.getBoundingClientRect().height)
    const navHeight = await nav.getByRole('link', { name: 'League', exact: true })
      .evaluate(link => link.getBoundingClientRect().height)
    expect(adminHeight, `Admin control height at ${width}px`).toBe(navHeight)
  }
  await page.setViewportSize({ width: 375, height: 850 })
  await expect(admin).toBeHidden()
  await more.focus()
  await more.press('Enter')
  await expect(admin).toBeVisible()
  await captureScreenshot(page, 'public-admin-menu-mobile.png')
  await admin.focus()
  await admin.press('Escape')
  await expect(admin).toBeHidden()
  await expect(more).toBeFocused()
})

test('admins open a tournament and manage public entries independently of the league', async ({ page, browser }) => {
  const eventName = 'Cardiff Winter Knockout'
  const eventPath = '/tournaments/cardiff-winter-knockout'
  const leagueBefore = await (await page.request.get('/api/season')).json()

  await page.goto('/admin/tournaments')
  await expect(page.getByRole('link', { name: 'Log in to manage tournaments' })).toBeVisible()
  await page.getByRole('link', { name: 'Log in to manage tournaments' }).click()
  await page.getByLabel('Username').fill('admin')
  await page.getByLabel('Password').fill('change-me')
  await page.getByRole('button', { name: 'Unlock admin tools' }).click()
  await page.getByRole('navigation', { name: 'Administration' }).getByRole('link', { name: 'Manage tournaments' }).click()
  await expect(page.getByRole('heading', { name: 'Create tournament' })).toBeVisible()
  const adminNav = page.getByRole('navigation', { name: 'Administration' })
  await expect(adminNav.getByRole('link', { name: 'Manage tournaments' })).toHaveAttribute('aria-current', 'page')
  await expect(adminNav.getByRole('link', { name: 'Pending results' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Records' })).toHaveAttribute('href', '/players/records')
  await captureScreenshot(page, 'tournament-admin-create.png')
  await page.getByLabel('Tournament name').fill(eventName)
  await page.getByLabel('Start date').fill('2027-02-06')
  await page.getByLabel('End date (optional)').fill('2027-02-16')
  await expect(page.getByLabel('Event link slug')).toHaveCount(0)
  await page.getByLabel('Game variant').selectOption('301')
  await page.getByLabel('First to (legs)').fill('5')
  await page.getByRole('button', { name: 'Create tournament' }).click()
  await expect(page).toHaveURL(/\/admin\/tournaments\/cardiff-winter-knockout$/)
  await expect(page.getByRole('heading', { name: eventName })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Public sign-up page' })).toHaveAttribute('href', eventPath)
  await expect(page.getByRole('heading', { name: 'Registration closed' })).toBeVisible()

  const publicPage = await browser.newPage({ baseURL: new URL(page.url()).origin })
  try {
    await publicPage.goto('/')
    const navigation = publicPage.getByRole('navigation', { name: 'Primary' })
    await publicPage.getByRole('link', { name: 'Browse tournaments', exact: true }).click()
    const directory = publicPage.getByRole('region', { name: 'Tournament directory' })
    const signupLink = directory.getByRole('link', { name: `Sign up for ${eventName}`, exact: true })
    await expect(navigation.getByRole('link')).toHaveText(['League', 'Tournaments', 'Player stats', 'Records'], { useInnerText: true })
    await expect(navigation.getByRole('link', { name: 'Tournaments' })).toHaveAttribute('aria-current', 'page')
    await navigation.getByRole('link', { name: 'League', exact: true }).click()
    await expect(publicPage).toHaveURL(/\/divisions$/)
    await navigation.getByRole('link', { name: 'Tournaments', exact: true }).click()
    await expect(directory.getByRole('heading', { name: 'Public tournament boards' })).toBeVisible()
    await expect(directory.getByText(/registration closed/i)).toBeVisible()
    await expect(directory.getByText('16 February 2027')).toBeVisible()
    await expect(signupLink).toHaveCount(0)
    await directory.getByRole('link', { name: eventName, exact: true }).click()
    await expect(publicPage.getByRole('heading', { name: 'Registration closed' })).toBeVisible()
    await expect(navigation.getByRole('link', { name: 'Tournaments' })).toHaveAttribute('aria-current', 'location')
    const publicFormat = publicPage.getByRole('region', { name: 'Match format' })
    await expect(publicFormat.getByText('301, first to 5 legs', { exact: true })).toBeVisible()
    const rules = publicPage.getByRole('region', { name: 'Tournament rules' })
    await expect(rules.getByText('16 February 2027')).toBeVisible()
    await expect(rules.getByText(/organiser arranges Autodarts simulations/)).toBeVisible()
    await expect(rules.getByRole('list')).toHaveCSS('border-left-width', '2px')
    await expect(rules.getByRole('listitem').last()).toHaveCSS('border-left-width', '0px')

    await page.getByLabel('End date (optional)').fill('2027-02-18')
    await page.getByRole('button', { name: 'Save end date' }).click()
    await expect(page.getByText('End date saved.')).toBeVisible()
    await publicPage.reload()
    await expect(rules.getByText('18 February 2027')).toBeVisible()
    await page.getByLabel('Game variant').selectOption('501')
    await page.getByLabel('First to (legs)').fill('7')
    await page.getByRole('button', { name: 'Save match format' }).click()
    await expect(page.getByText('Match format saved.')).toBeVisible()
    await page.getByRole('button', { name: 'Open registration' }).click()
    await expect(page.getByRole('heading', { name: 'Registration open' })).toBeVisible()

    await publicPage.goto('/')
    const tournamentOverview = publicPage.getByRole('region', { name: 'Tournaments' })
    await expect(tournamentOverview.getByRole('link', { name: `Sign up for ${eventName}` })).toHaveAttribute('href', eventPath)
    await expect(tournamentOverview.getByRole('link', { name: eventName, exact: true })).toHaveCSS('color', 'rgb(255, 255, 255)')
    await captureScreenshot(publicPage, 'home-open-tournaments.png')
    await tournamentOverview.getByRole('link', { name: 'Browse tournaments', exact: true }).click()
    await expect(directory.getByText(/registration open/i)).toBeVisible()
    await expect(signupLink).toBeVisible()
    await captureScreenshot(publicPage, 'tournaments-directory.png')
    await publicPage.setViewportSize({ width: 375, height: 850 })
    expect(await publicPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await signupLink.click()
    await expect(publicPage.getByText('6 February 2027')).toBeVisible()
    await expect(publicFormat.getByText('501, first to 7 legs', { exact: true })).toBeVisible()
    const returningForm = publicPage.getByLabel('Previous player profile')
    const emptyDirectory = publicPage.getByText('No previous players are available to enter this competition.')
    await expect(returningForm.or(emptyDirectory)).toBeVisible()
    await expect(publicPage.getByLabel('Full name')).toHaveCount(0)
    await publicPage.setViewportSize({ width: 1280, height: 720 })
    await captureScreenshot(publicPage, 'tournament-signup-open.png')
    await publicPage.getByRole('link', { name: 'Sign up as a new player' }).click()
    await expect(publicPage.getByRole('button', { name: 'Enter tournament' })).toBeEnabled()
    await captureScreenshot(publicPage, 'tournament-new-player.png')
    await publicPage.setViewportSize({ width: 375, height: 850 })
    expect(await publicPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await expect(publicPage.getByRole('region', { name: 'Player sign-up' }).getByRole('button', { name: 'Enter tournament' })).toBeVisible()
    await captureScreenshot(publicPage, 'tournament-signup-mobile.png')
    await publicPage.getByLabel('Full name').fill('Luke Humphries')
    await publicPage.getByLabel('Nickname').fill('The Freeze')
    await publicPage.getByRole('button', { name: 'Enter tournament' }).click()
    await expect(publicPage.getByText('The Freeze is registered for Cardiff Winter Knockout.')).toBeVisible()

    await publicPage.getByLabel('Full name').fill('luke  HUMPHRIES')
    await publicPage.getByLabel('Nickname').fill('The Freeze')
    await publicPage.getByRole('button', { name: 'Enter tournament' }).click()
    await expect(publicPage.getByText('Full name is already registered for this tournament.')).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Entrants (1)' })).toBeVisible()
    await expect(page.getByText('The Freeze', { exact: true })).toBeVisible()
    await captureScreenshot(page, 'tournament-admin-roster.png')
    await page.setViewportSize({ width: 375, height: 850 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

    await page.getByRole('button', { name: 'Close registration' }).click()
    await expect(page.getByRole('heading', { name: 'Registration closed' })).toBeVisible()
    await publicPage.getByLabel('Full name').fill('Maya Evans')
    await publicPage.getByLabel('Nickname').fill('Sharp Shot')
    await publicPage.getByRole('button', { name: 'Enter tournament' }).click()
    await expect(publicPage.getByRole('heading', { name: 'Registration closed' })).toBeVisible()
    await publicPage.setViewportSize({ width: 1280, height: 720 })
    await captureScreenshot(publicPage, 'tournament-signup-closed.png')

    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Remove Luke Humphries' }).click()
    await expect(page.getByText('No entries yet.')).toBeVisible()
    await page.getByRole('button', { name: 'Open registration' }).click()
    await expect(page.getByRole('heading', { name: 'Registration open' })).toBeVisible()
    for (const [display_name, nickname] of [['Alex Morgan', ''], ['Sam Patel', ''], ['Maya Evans', 'Sharp Shot']]) {
      const response = await publicPage.request.post(`/api${eventPath}/entries`, { data: { display_name, nickname } })
      expect(response.status()).toBe(201)
    }
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Entrants (3)' })).toBeVisible()
    await page.getByRole('button', { name: 'Close registration' }).click()
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Start tournament' }).click()
    await expect(page.getByRole('heading', { name: 'Tournament started' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Open registration' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Save match format' })).toHaveCount(0)
    await page.getByRole('link', { name: 'View bracket' }).click()
    await expect(page.getByRole('heading', { name: 'Knockout bracket' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Match format' }).getByText('501, first to 7 legs', { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Final', exact: true })).toBeVisible()
    await expect(page.getByText('Bye', { exact: true })).toBeVisible()
    await captureScreenshot(page, 'tournament-bracket.png')
    await publicPage.getByRole('link', { name: 'All tournaments', exact: true }).click()
    await expect(directory.getByText(/tournament started/i)).toBeVisible()
    await expect(signupLink).toHaveCount(0)
    await directory.getByRole('link', { name: `View bracket for ${eventName}`, exact: true }).click()
    await expect(publicPage.getByRole('heading', { name: 'Knockout bracket' })).toBeVisible()
    const bracket = publicPage.getByRole('region', { name: 'Knockout rounds' })
    await expect(bracket.getByRole('link', { name: 'Alex Morgan', exact: true }).first()).toBeVisible()
    const sharpShot = bracket.getByRole('link', { name: 'Sharp Shot', exact: true }).first()
    await expect(sharpShot.locator('.player-avatar-board')).toBeVisible()
    await expect(sharpShot.locator('img')).toHaveCount(0)
    await sharpShot.click()
    await expect(publicPage.getByRole('heading', { name: 'Sharp Shot' })).toBeVisible()
    await expect(publicPage.locator('.player-display-name')).toHaveText('Maya Evans')
    await expect(publicPage.getByRole('region', { name: 'Best placements' })).toBeVisible()
    const uploadPhoto = publicPage.getByRole('button', { name: 'Upload photo' })
    await uploadPhoto.click()
    const chooser = publicPage.waitForEvent('filechooser')
    await publicPage.getByRole('button', { name: 'Choose photo', exact: true }).click()
    await (await chooser).setFiles(path.resolve(currentDirectory, '../public/favicon.png'))
    await expect(publicPage.getByRole('img', { name: 'Photo to crop' })).toBeVisible()
    await publicPage.getByRole('button', { name: 'Save photo' }).click()
    await expect(publicPage.getByText('Profile photo saved.')).toBeVisible()
    await publicPage.reload()
    await expect(publicPage.getByRole('img', { name: "Sharp Shot's profile photo" })).toBeVisible()
    await captureScreenshot(publicPage, 'tournament-player-profile.png')
    await publicPage.goto(eventPath)
    await expect(sharpShot.locator('img')).toHaveJSProperty('naturalWidth', 256)
    await expect(sharpShot.locator('img')).toHaveAttribute('alt', '')
    await expect(sharpShot.locator('.tournament-bracket-avatar')).toHaveCSS('width', '36px')
    await captureScreenshot(publicPage, 'tournament-bracket-avatar.png')
    await sharpShot.click()
    await publicPage.getByRole('button', { name: 'Reset to default' }).click()
    await publicPage.getByRole('button', { name: 'Remove photo' }).click()
    await expect(publicPage.getByText('Default photo restored.')).toBeVisible()
    const leagueAfter = await (await page.request.get('/api/season')).json()
    expect(leagueAfter).toEqual(leagueBefore)

    expect((await publicPage.request.get('/api/admin/player-identities')).status()).toBe(401)
    const secondCup = await page.request.post('/api/admin/tournaments', {
      data: { name: 'Cardiff Spring Knockout', starts_on: '2027-04-10', game_variant: '501', legs_to_win: 3 },
    })
    expect(secondCup.status()).toBe(201)
    const { slug: secondSlug } = await secondCup.json()
    expect((await page.request.put(`/api/admin/tournaments/${secondSlug}/registration`, { data: { registration_open: true } })).ok()).toBe(true)
    for (const display_name of ['Alex Morgan', 'Sam Patel']) {
      expect((await publicPage.request.post(`/api/tournaments/${secondSlug}/entries`, { data: { display_name } })).status()).toBe(201)
    }
    await publicPage.goto(`/tournaments/${secondSlug}`)
    const selection = publicPage.getByLabel('Previous player profile')
    await expect(selection).toBeVisible()
    await expect(publicPage.getByLabel('Full name')).toHaveCount(0)
    await publicPage.getByRole('link', { name: 'Sign up as a new player' }).click()
    await expect(publicPage.getByLabel('Full name')).toBeVisible()
    await publicPage.getByRole('link', { name: 'Returning player? Select your profile' }).click()
    await expect(publicPage).toHaveURL(new RegExp(`/tournaments/${secondSlug}$`))
    await expect(selection.getByRole('option', { name: /Sharp Shot/ })).toHaveCount(1)
    await expect(selection.getByRole('option', { name: /Alex Morgan|Sam Patel/ })).toHaveCount(0)
    await expect(publicPage.getByRole('searchbox')).toHaveCount(0)
    await selection.selectOption({ label: `Sharp Shot / ${eventName}` })
    await captureScreenshot(publicPage, 'returning-tournament.png')
    const identity_id = Number(await selection.inputValue())
    await publicPage.getByRole('button', { name: 'Enter tournament' }).click()
    await expect(publicPage.getByText('Sharp Shot is registered for Cardiff Spring Knockout.')).toBeVisible()
    await expect(publicPage.getByRole('link', { name: 'Sign up as a new player' })).toHaveCount(0)
    await captureScreenshot(publicPage, 'tournament-signup-success.png')
    expect((await publicPage.request.post(`/api/tournaments/${secondSlug}/returning-entry`, { data: { identity_id } })).status()).toBe(409)
    const eligible = await (await publicPage.request.get(`/api/tournaments/${secondSlug}/returning-entry`)).json()
    expect(eligible.map((profile: { identity_id: number }) => profile.identity_id)).not.toContain(identity_id)
    await publicPage.reload()
    await expect(publicPage.getByText('Loading previous players...')).toHaveCount(0)
    await expect(selection.getByRole('option', { name: /Sharp Shot/ })).toHaveCount(0)
    await page.goto('/admin')
    await page.getByRole('link', { name: 'Player identity review' }).click()
    const suggestions = page.getByRole('region', { name: 'Possible matches' })
    const alex = suggestions.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Link profiles' }) })
      .filter({ hasText: 'Alex Morgan' })
    const sam = suggestions.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Keep separate' }) })
      .filter({ hasText: 'Sam Patel' })
    const review = await (await page.request.get('/api/admin/player-identities')).json()
    expect(review.entries).toContainEqual(expect.objectContaining({
      identity_id, display_name: 'Maya Evans', competition: 'Cardiff Spring Knockout',
    }))
    await expect(suggestions.getByRole('listitem').filter({ hasText: 'Maya Evans' })).toHaveCount(0)
    await expect(alex).toContainText('Same display name')
    await expect(sam).toContainText(eventName)
    for (const width of [375, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      if (width !== 768) await captureScreenshot(page, `player-identity-review-${width}.png`)
    }
    page.once('dialog', dialog => dialog.accept())
    await alex.getByRole('button', { name: 'Link profiles' }).click()
    await expect(page.getByText('Player profiles linked.')).toBeVisible()
    await sam.getByRole('button', { name: 'Keep separate' }).click()
    await expect(page.getByText('Profiles marked as different people.')).toBeVisible()
    await page.reload()
    await expect(suggestions.getByRole('heading', { name: 'Possible matches' })).toBeVisible()
    await expect(alex).toHaveCount(0)
    await expect(sam).toHaveCount(0)

    const finished: Tournament = await (await page.request.get(`/api${eventPath}`)).json()
    const rounds = finished.bracket!
    const semiFinal = rounds[0].find(match => !match.slots.some(slot => slot.bye))!
    const final = rounds[1][0]
    const advanced = semiFinal.slots[0]
    semiFinal.legs = [7, 2]
    semiFinal.winner_id = advanced.entry_id
    final.slots = final.slots.map(slot => slot.winner_of === semiFinal.number ? { ...slot, ...advanced } : slot) as typeof final.slots
    await page.route('**/api/admin/tournaments', route => route.fulfill({ json: [finished] }))
    await page.goto(`/admin${eventPath}`)
    await expect(page.getByRole('heading', { name: 'Tournament started' })).toBeVisible()
    await expect(page.getByText('Event dates 6 February 2027 - 18 February 2027')).toBeVisible()
    final.legs = [7, 4]
    final.winner_id = final.slots[0].entry_id
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Tournament finished' })).toBeVisible()
    await expect(page.getByText('Event dates 6 February 2027 - 18 February 2027')).toBeVisible()
    await captureScreenshot(page, 'tournament-admin-finished.png')
    await page.getByRole('link', { name: 'All tournaments' }).click()
    const tournamentRow = page.getByRole('listitem').filter({ hasText: eventName })
    await expect(tournamentRow).toContainText('6 February 2027 - 18 February 2027 | Tournament finished')
    await captureScreenshot(page, 'tournament-admin-directory.png')
  } finally {
    await publicPage.close()
  }
})

test('an admin can confirm deletion of an open tournament and its entries', async ({ page }) => {
  const name = 'Short-lived Cup'
  const slug = 'short-lived-cup'
  const publicPath = `/tournaments/${slug}`

  await page.goto('/admin')
  await page.getByLabel('Username').fill('admin')
  await page.getByLabel('Password').fill('change-me')
  await page.getByRole('button', { name: 'Unlock admin tools' }).click()
  await page.getByRole('navigation', { name: 'Administration' }).getByRole('link', { name: 'Manage tournaments' }).click()
  await page.getByLabel('Tournament name').fill(name)
  await page.getByLabel('Start date').fill('2027-02-06')
  await page.getByRole('button', { name: 'Create tournament' }).click()
  await expect(page.getByRole('heading', { name })).toBeVisible()
  const deleteButton = page.getByRole('button', { name: 'Delete tournament' })
  await expect(deleteButton).toHaveCount(0)

  await page.getByRole('button', { name: 'Open registration' }).click()
  await expect(deleteButton).toBeVisible()
  const entry = await page.request.post(`/api${publicPath}/entries`, { data: { display_name: 'Temporary Entrant' } })
  expect(entry.status()).toBe(201)
  await page.reload()
  await expect(page.getByText('Temporary Entrant')).toBeVisible()
  await captureScreenshot(page, 'tournament-admin-delete.png')

  page.once('dialog', (dialog) => dialog.dismiss())
  await deleteButton.click()
  await expect(page.getByText('Temporary Entrant')).toBeVisible()

  page.once('dialog', (dialog) => dialog.accept())
  await deleteButton.click()
  await expect(page).toHaveURL(/\/admin\/tournaments$/)
  await expect(page.getByRole('heading', { name: 'Manage tournaments' })).toBeVisible()
  await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0)
  await page.goto('/tournaments')
  const directory = page.getByRole('region', { name: 'Tournament directory' })
  await expect(directory).toBeVisible()
  await expect(directory.getByRole('link', { name, exact: true })).toHaveCount(0)
  await page.goto(publicPath)
  await expect(page.getByText('Tournament was not found.')).toBeVisible()
})

test('two public entrants can register together in a manual doubles tournament', async ({ page, browser }) => {
  const slug = 'joint-entry-cup'
  const adminPath = `/api/admin/tournaments/${slug}`
  await page.goto('/admin')
  await page.getByLabel('Username').fill('admin')
  await page.getByLabel('Password').fill('change-me')
  await page.getByRole('button', { name: /unlock admin tools/i }).click()
  await expect(page.getByRole('heading', { name: /league settings/i })).toBeVisible()

  const previousSlug = 'previous-doubles-cup'
  const previousAdmin = `/api/admin/tournaments/${previousSlug}`
  const previousPublic = `/api/tournaments/${previousSlug}`
  expect((await page.request.post('/api/admin/tournaments', {
    data: { name: 'Previous Doubles Cup', starts_on: '2027-03-06', pairing: 'manual' },
  })).status()).toBe(201)
  expect((await page.request.put(`${previousAdmin}/registration`, { data: { registration_open: true } })).ok()).toBe(true)
  const existingProfiles = []
  for (const names of [
    [{ display_name: 'Alex Taylor' }, { display_name: 'Beth Parks', nickname: 'Bullseye' }],
    [{ display_name: 'Callum Reid' }, { display_name: 'Dana Ellis' }],
  ]) {
    const players = []
    for (const player of names) {
      const response = await page.request.post('/api/players/profiles', { data: player })
      expect(response.status()).toBe(201)
      players.push(await response.json())
    }
    existingProfiles.push(...players)
    expect((await page.request.post(`${previousPublic}/teams`, { data: { players } })).status()).toBe(201)
  }
  expect((await page.request.put(`${previousAdmin}/registration`, { data: { registration_open: false } })).ok()).toBe(true)
  expect((await page.request.post(`${previousAdmin}/start`)).ok()).toBe(true)

  expect((await page.request.post('/api/admin/tournaments', {
    data: { name: 'Joint Entry Cup', starts_on: '2027-03-20', pairing: 'manual' },
  })).status()).toBe(201)
  expect((await page.request.put(`${adminPath}/registration`, { data: { registration_open: true } })).ok()).toBe(true)

  const publicPage = await browser.newPage({ baseURL: page.url() })
  try {
    await publicPage.goto(`/tournaments/${slug}`)
    await expect(publicPage.getByRole('heading', { name: 'Team sign-up' })).toBeVisible()
    await expect(publicPage.getByLabel('Entry type')).toHaveCount(0)
    const individual = await publicPage.request.post(`/api/tournaments/${slug}/entries`, { data: { display_name: 'Solo Entrant' } })
    expect(individual.status()).toBe(409)
    expect((await individual.json()).error.code).toBe('team_registration_required')
    await expect(publicPage.getByRole('searchbox')).toHaveCount(0)
    await publicPage.getByLabel('First player', { exact: true }).selectOption({ label: 'Alex Taylor / Previous Doubles Cup' })
    await expect(publicPage.getByLabel('Partner', { exact: true }).getByRole('option', { name: 'Alex Taylor / Previous Doubles Cup' })).toHaveCount(0)
    await publicPage.getByLabel('Partner', { exact: true }).selectOption({ label: 'Bullseye / Previous Doubles Cup' })
    await expect(publicPage.getByLabel('Full name')).toHaveCount(0)
    await captureScreenshot(publicPage, 'doubles-team-signup.png')
    await publicPage.getByRole('button', { name: 'Enter team' }).click()
    await expect(publicPage.getByText('Alex Taylor & Bullseye are registered as a team for Joint Entry Cup.')).toBeVisible()

    await page.goto(`/admin/tournaments/${slug}`)
    await expect(page.getByRole('heading', { name: 'Entrants (2)' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Unpair Alex Taylor and Beth Parks' })).toBeVisible()
    await expect(page.getByText('0 of 2 entrants still need a partner.')).toBeVisible()

    const randomSlug = 'random-entry-cup'
    expect((await page.request.post('/api/admin/tournaments', {
      data: { name: 'Random Entry Cup', starts_on: '2027-03-20', pairing: 'random' },
    })).status()).toBe(201)
    expect((await page.request.put(`/api/admin/tournaments/${randomSlug}/registration`, { data: { registration_open: true } })).ok()).toBe(true)
    await publicPage.getByLabel('First player', { exact: true }).selectOption({ label: 'Callum Reid / Previous Doubles Cup' })
    await expect(publicPage.getByRole('button', { name: 'Enter team' })).toBeDisabled()
    await publicPage.getByRole('link', { name: 'Add a new player for partner' }).click()
    await expect(publicPage).toHaveURL(/\/players\/new\/partner$/)
    await expect(publicPage.getByRole('heading', { name: 'Add a new player' })).toBeVisible()
    await publicPage.getByLabel('Full name').fill('New Entrant')
    await publicPage.getByLabel('Nickname').fill('New Entrant')
    await captureScreenshot(publicPage, 'doubles-create-player.png')
    await publicPage.getByRole('button', { name: 'Save player profile' }).click()
    await expect(publicPage).toHaveURL(new RegExp(`/tournaments/${slug}$`))
    await expect(publicPage.getByLabel('First player', { exact: true })).toHaveValue(String(existingProfiles[2].identity_id))
    await expect(publicPage.getByLabel('Partner', { exact: true }).locator('option:checked')).toHaveText('New Entrant / Player profile')
    const stillTwoEntrants = await (await page.request.get(`${adminPath}/entries`)).json()
    expect(stillTwoEntrants).toHaveLength(2)
    const otherProfiles = await (await publicPage.request.get(`/api/tournaments/${randomSlug}/returning-entry`)).json()
    expect(otherProfiles).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'New Entrant' })]))
    expect((await publicPage.request.post('/api/players/profiles', { data: { display_name: ' new  entrant ' } })).status()).toBe(409)
    await publicPage.getByRole('button', { name: 'Enter team' }).click()
    await expect(publicPage.getByText('Callum Reid & New Entrant are registered as a team for Joint Entry Cup.')).toBeVisible()

    await publicPage.goto(`/tournaments/${randomSlug}`)
    await expect(publicPage.getByRole('heading', { name: 'Player sign-up' })).toBeVisible()
    await expect(publicPage.getByRole('button', { name: 'Enter team' })).toHaveCount(0)
    const team = await publicPage.request.post(`/api/tournaments/${randomSlug}/teams`, {
      data: { players: existingProfiles.slice(0, 2) },
    })
    expect(team.status()).toBe(409)
    expect((await publicPage.request.post(`/api/tournaments/${randomSlug}/entries`, { data: { display_name: 'Solo Entrant' } })).status()).toBe(201)

    expect((await page.request.put(`/api/admin/tournaments/${slug}/registration`, { data: { registration_open: false } })).ok()).toBe(true)
    expect((await page.request.post(`/api/admin/tournaments/${slug}/start`)).ok()).toBe(true)
    await publicPage.goto(`/tournaments/${slug}`)
    const knockout = publicPage.getByRole('region', { name: 'Knockout rounds' })
    const firstPlayer = knockout.getByRole('link', { name: 'Alex Taylor', exact: true })
    const secondPlayer = knockout.getByRole('link', { name: 'Bullseye', exact: true })
    await expect(firstPlayer).toBeVisible()
    await expect(secondPlayer).toBeVisible()
    expect(await firstPlayer.getAttribute('href')).not.toBe(await secondPlayer.getAttribute('href'))
    await expect(firstPlayer.locator('.tournament-bracket-avatar')).toBeVisible()
    await expect(secondPlayer.locator('.tournament-bracket-avatar')).toBeVisible()
    await captureScreenshot(publicPage, 'tournament-doubles-bracket-links.png')
    await secondPlayer.click()
    await expect(publicPage.locator('.player-display-name')).toHaveText('Beth Parks')

  } finally {
    await publicPage.close()
  }
})

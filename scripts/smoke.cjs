const { nativeTheme } = require('electron')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const { setTimeout: wait } = require('node:timers/promises')
module.exports = async (win) => {
  const web = win.webContents
  const js = (s) => web.executeJavaScript(s)
  const click = async (s) => {
    await js('document.querySelector(' + JSON.stringify(s) + ').click()')
    await wait(330)
  }
  async function screen(name) {
    await wait(400)
    const stats = await js(
      "Array.from(document.querySelectorAll('main,.app,aside,.content,.modal')).map(x=>[x.className,x.scrollWidth-x.clientWidth,x.scrollHeight-x.clientHeight])",
    )
    console.log(name, stats)
    for (const [, dx] of stats) assert(dx < 4)
    const shot = await web.capturePage()
    assert(!shot.isEmpty())
    fs.writeFileSync('.test-' + name + '.png', shot.resize({ width: win.getBounds().width }).toPNG())
  }
  nativeTheme.themeSource = 'light'
  // Screenshots may be published in the README. Keep the machine name private.
  await js(
    "window.campus.invoke('state').then(({config}) => window.campus.invoke('prefs', {...config, name: 'Campus Mac'}))",
  )
  await web.insertCSS('* { animation: none !important; transition: none !important }')
  await wait(900)
  assert((await js('document.querySelector(".identity").innerText')).includes('Campus Mac'))
  assert((await js('document.body.innerText')).includes('局域网快传'))
  await screen('home')
  await click('header button')
  await screen('visible')
  await click('.modal button')
  await click('[data-page="1"]')
  await click('main .empty button')
  await screen('host')
  await click('.modal button')
  await click('[data-page="2"]')
  await screen('share')
  await click('[data-page="3"]')
  await screen('history')
  await click('[data-page="4"]')
  await screen('settings')
  nativeTheme.themeSource = 'dark'
  win.setSize(900, 640)
  await click('[data-page="0"]')
  await screen('dark')
  await click('main .content>.line>.btn')
  await screen('manual')
}

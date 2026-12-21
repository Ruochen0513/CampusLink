const { app, BrowserWindow } = require('electron')
const fs = require('node:fs'),
  { execFileSync } = require('node:child_process')
const os = require('node:os'),
  path = require('node:path')
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'cl-art-')))
app
  .whenReady()
  .then(async () => {
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
    await win.loadURL('about:blank')
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-logo-')) + '/App.iconset'
    fs.mkdirSync(folder)
    fs.mkdirSync('assets', { recursive: true })
    const draw = (sz) => {
      const canvas = document.createElement('canvas')
      canvas.width = sz
      canvas.height = sz
      const ctx = canvas.getContext('2d')
      ctx.scale(sz / 1024, sz / 1024)
      const paint = ctx.createLinearGradient(140, 60, 740, 980)
      paint.addColorStop(0, '#9ceaff')
      paint.addColorStop(0.48, '#368aff')
      paint.addColorStop(1, '#4232d5')
      ctx.shadowColor = '#18398055'
      ctx.shadowBlur = sz * 0.04
      ctx.shadowOffsetY = sz * 0.02
      ctx.beginPath()
      ctx.roundRect(96, 96, 832, 832, 198)
      ctx.fillStyle = paint
      ctx.fill()
      ctx.shadowColor = 'transparent'
      const gloss = ctx.createLinearGradient(0, 92, 0, 922)
      gloss.addColorStop(0, '#fff9')
      gloss.addColorStop(0.32, '#fff1')
      gloss.addColorStop(1, '#18226736')
      ctx.strokeStyle = gloss
      ctx.lineWidth = 11
      ctx.stroke()
      ctx.translate(512, 512)
      ctx.rotate(-0.62)
      ctx.lineWidth = 70
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.strokeStyle = 'white'
      ctx.shadowColor = '#113bbb44'
      ctx.shadowBlur = sz * 0.017
      ctx.shadowOffsetY = sz * 0.015
      for (const sign of [-1, 1]) {
        ctx.rotate(Math.PI)
        ctx.beginPath()
        ctx.moveTo(-245, -96)
        ctx.lineTo(245, -96)
        ctx.lineTo(108, -233)
        ctx.stroke()
      }
      return canvas.toDataURL().split(',')[1]
    }
    for (const n of [16, 32, 128, 256, 512])
      for (const ratio of [1, 2]) {
        const png = Buffer.from(
          await win.webContents.executeJavaScript('(' + draw.toString() + ')(' + n * ratio + ')'),
          'base64',
        )
        fs.writeFileSync(folder + '/icon_' + n + 'x' + n + (ratio === 2 ? '@2x' : '') + '.png', png)
        if (n * ratio === 256) {
          fs.writeFileSync('assets/CampusLink.png', png)
          const head = Buffer.from('00000100010000000000010020000000000016000000', 'hex')
          head.writeUInt32LE(png.length, 14)
          fs.writeFileSync('assets/CampusLink.ico', Buffer.concat([head, png]))
        }
      }
    execFileSync('/usr/bin/iconutil', ['-c', 'icns', folder, '-o', 'assets/CampusLink.icns'])
    app.quit()
  })
  .catch((e) => {
    console.error(e)
    app.exit(1)
  })

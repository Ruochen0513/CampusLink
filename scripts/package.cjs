const { packager } = require('@electron/packager')
const { execFileSync } = require('node:child_process')
const platform = process.argv[2] || process.platform
const arch = process.argv[3] || process.arch
const checksums = require('electron/checksums.json')
packager({
  dir: '.',
  download: { checksums },
  name: 'CampusLink',
  appBundleId: 'com.campuslink.desktop',
  platform,
  arch,
  out: 'release',
  overwrite: true,
  asar: true,
  icon:
    platform === 'linux'
      ? undefined
      : platform === 'darwin'
        ? 'assets/CampusLink.icns'
        : 'assets/CampusLink.ico',
  ignore: [
    /(^|\/)(client_secret[^/]*|credentials)\.json$|(^|\/)\.env/i,
    /^\/(ui|tests|scripts|assets|release|docs|\.prettierrc|\.test-[^/]*|\.git[^/]*)(\/|$)/,
    /^\/node_modules\/(react|react-dom|scheduler|lucide-react)(\/|$)/,
  ],
  extendInfo: {
    NSLocalNetworkUsageDescription: '发现校园网中的设备，接收文件并提供临时下载链接。',
    NSBonjourServices: ['_campuslink._tcp'],
  },
})
  .then((dirs) => {
    for (const dir of dirs) {
      if (platform === 'darwin' && process.platform === 'darwin') {
        const file = dir + '/CampusLink.app'
        execFileSync('codesign', ['--force', '--deep', '--sign', '-', file], { stdio: 'inherit' })
        execFileSync('codesign', ['--verify', '--deep', '--strict', file], { stdio: 'inherit' })
      }
      console.log(dir)
    }
  })
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { version } = require('../package.json')

process.chdir(path.resolve(__dirname, '..'))
const targets = { amd64: ['x64', 62], arm64: ['arm64', 183] }
const requested = process.argv.slice(2)
const script = fs.readFileSync('scripts/build-deb.sh')
for (const arch of requested.length ? requested : ['amd64']) {
  if (!Object.hasOwn(targets, arch)) throw Error('请选择 amd64 或 arm64')
  const [electronArch, machine] = targets[arch]
  execFileSync(process.execPath, ['scripts/package.cjs', 'linux', electronArch], { stdio: 'inherit' })
  const src = path.resolve('release', 'CampusLink-linux-' + electronArch)
  const elf = fs.openSync(path.join(src, 'CampusLink'), 'r')
  const header = Buffer.alloc(20)
  fs.readSync(elf, header)
  fs.closeSync(elf)
  if (header.readUInt32BE() !== 0x7f454c46 || header.readUInt16LE(18) !== machine) {
    throw Error('Linux 可执行文件与软件包架构不一致')
  }

  // Stage on Linux so dpkg-deb owns the archive format, permissions and metadata.
  const out = path.resolve('release', 'campuslink_' + version + '_' + arch + '.deb')
  const assets = path.resolve('assets')
  const fd = fs.openSync(out + '.partial', 'w')
  const options = { input: script, stdio: ['pipe', fd, 'inherit'] }
  try {
    if (process.platform === 'linux') {
      execFileSync('sh', ['-s', '--', src, assets, arch, version], options)
    } else {
      execFileSync(
        'docker',
        [
          'run',
          '--rm',
          '--network',
          'none',
          '-i',
          '-v',
          src + ':/bundle:ro',
          '-v',
          assets + ':/assets:ro',
          'ubuntu:24.04',
          'sh',
          '-s',
          '--',
          '/bundle',
          '/assets',
          arch,
          version,
        ],
        options,
      )
    }
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(out + '.partial', out)
  console.log(out)
}

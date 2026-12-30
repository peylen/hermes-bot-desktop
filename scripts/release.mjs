import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { authenticate, digest, parseVersion } from '../electron/releases.ts'
const project = JSON.parse(readFileSync('package.json', 'utf8'))
const home = join(process.env.LOCALAPPDATA || '.', 'HermesBotPublisher')
const vault = join(home, 'release.dpapi')
const env = process.env
function dpapi(mode, bytes) {
  const cmd =
    'Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); [Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::' +
    mode +
    '($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)))'
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], {
    windowsHide: true,
    input: bytes.toString('base64'),
  })
  if (r.status !== 0 || !r.stdout?.length) throw Error('无法使用当前 Windows 用户的发布密钥')
  return Buffer.from(r.stdout.toString().trim(), 'base64')
}
export function init() {
  if (!env.LOCALAPPDATA) throw Error('需要 Windows 用户目录')
  if (existsSync(vault)) return
  mkdirSync(home, { recursive: true })
  const key = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'der' })
  writeFileSync(vault, dpapi('Protect', key), { flag: 'wx' })
  key.fill(0)
  console.log('已在本机发布者目录生成受 Windows 用户保护的更新签名密钥。')
}
export function signingKey() {
  if (env.HERMES_SIGNING_KEY_FILE) return createPrivateKey(readFileSync(env.HERMES_SIGNING_KEY_FILE))
  if (!existsSync(vault))
    throw Error('请先执行 npm run update:init，或设置 HERMES_SIGNING_KEY_FILE 指向原发布私钥。')
  return createPrivateKey({ key: dpapi('Unprotect', readFileSync(vault)), format: 'der', type: 'pkcs8' })
}
export function configure(key) {
  const config = {
    publicKey: createPublicKey(key).export({ type: 'spki', format: 'pem' }),
  }
  writeFileSync('build/update.json', JSON.stringify(config))
  const csc = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
  const r = spawnSync(
    csc,
    [
      '/nologo',
      '/target:winexe',
      '/optimize+',
      '/out:' + resolve('build', 'UpdateGuard.bin'),
      resolve('scripts', 'UpdateGuard.cs'),
    ],
    { stdio: 'inherit', windowsHide: true },
  )
  if (r.status !== 0) throw Error('无法编译 Windows 更新保护程序')
  return config
}
export async function manifest(key, config, exe) {
  const version = project.version
  if (parseVersion(version)[3] !== Infinity) throw Error('仅支持发布正式版本')
  const channel = 'stable'
  const notes = readFileSync('CHANGELOG.md', 'utf8')
    .split(/^## /m)
    .find((s) => s.split(/\s/)[0] === version)
    ?.split('\n')
    .slice(1)
    .join('\n')
    .trim()
  if (!notes) throw Error('请在 CHANGELOG.md 中填写 ' + version + ' 的更新内容')
  const payload = JSON.stringify({
    version,
    channel,
    notes,
    sha256: await digest(exe),
    size: statSync(exe).size,
    file: 'Hermes-Bot-Setup.exe',
  })
  const data = JSON.stringify({
    payload,
    signature: sign(null, Buffer.from(payload), key).toString('base64'),
  })
  authenticate(data, config.publicKey)
  return { channel, data }
}
if (process.argv[2] === 'init') init()

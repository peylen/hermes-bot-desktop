import { spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { digest } from '../electron/releases.ts'
import { existsSync, writeFileSync, readFileSync, rmSync, copyFileSync, mkdtempSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
const csc = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
const temp = mkdtempSync(join(tmpdir(), 'hermes-guard-test-'))
const file = (name) => join(temp, name)
function compile(source, name) {
  const result = spawnSync(csc, ['/nologo', '/target:winexe', '/out:' + file(name), source], {
    windowsHide: true,
    stdio: 'inherit',
  })
  assert.equal(result.status, 0)
}
try {
  writeFileSync(
    file('Mock.cs'),
    [
      'using System;using System.IO;using System.Threading;',
      'class Mock { static int Main(){',
      'var dir=AppDomain.CurrentDomain.BaseDirectory;',
      'var name=Path.GetFileNameWithoutExtension(Environment.GetCommandLineArgs()[0]);',
      'var mode=File.ReadAllText(Path.Combine(dir,"mode"));',
      'if(name=="next")return mode=="install-error"?2:0;',
      'if(name=="restore"){File.WriteAllText(Path.Combine(dir,"restored"),"ok");return 0;}',
      'string nonce=Environment.GetEnvironmentVariable("HERMES_BOOT_CHALLENGE");',
      'if(nonce==null||mode=="start-error")return 0;',
      'File.WriteAllText(Path.Combine(dir,"boot.ok"),nonce+":1.2.0");',
      'Thread.Sleep(mode=="early-exit"?500:8900);return 0;} }',
    ].join('\n'),
  )
  compile(join(process.cwd(), 'scripts', 'UpdateGuard.cs'), 'guard.exe')
  compile(file('Mock.cs'), 'product.exe')
  for (const target of ['restore.exe', 'next.exe']) copyFileSync(file('product.exe'), file(target))
  const hash = await digest(file('next.exe'))
  for (const mode of ['install-error', 'start-error', 'early-exit', 'success']) {
    for (const f of ['restored', 'result', 'armed', 'boot.ok']) rmSync(file(f), { force: true })
    writeFileSync(file('mode'), mode)
    const parent = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { windowsHide: true })
    const runner = spawn(
      file('guard.exe'),
      [String(parent.pid), file('product.exe'), hash, hash, randomUUID(), '1.2.0'],
      { windowsHide: true, cwd: temp },
    )
    const done = once(runner, 'exit')
    try {
      for (let j = 0; j < 100 && !existsSync(file('armed')); j++) await sleep(50)
      assert.ok(existsSync(file('armed')))
    } finally {
      parent.stdin.end()
    }
    const [status] = await done
    assert.equal(status, mode === 'success' ? 0 : 1)
    assert.equal(readFileSync(file('result'), 'utf8'), mode === 'success' ? 'success' : 'rollback')
    assert.equal(existsSync(file('restored')), mode !== 'success')
    console.log('Guard verified:', mode)
  }
} finally {
  await sleep(2600)
  rmSync(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 })
}

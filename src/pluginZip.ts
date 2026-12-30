import { strToU8, zipSync } from 'fflate'
import manifest from '../plugins/hermes-bot-settings/plugin.yaml?raw'
import python from '../plugins/hermes-bot-settings/__init__.py?raw'
import guide from '../plugins/hermes-bot-settings/README.md?raw'
import license from '../plugins/hermes-bot-settings/LICENSE?raw'

// Match the release ZIP's allowlist. Never collect local files from the plugin directory.
export function pluginZip() {
  const bytes = zipSync({
    'hermes-bot-settings/plugin.yaml': strToU8(manifest),
    'hermes-bot-settings/__init__.py': strToU8(python),
    'hermes-bot-settings/README.md': strToU8(guide),
    'hermes-bot-settings/LICENSE': strToU8(license),
  })
  return new Blob([new Uint8Array(bytes)], { type: 'application/zip' })
}

export function webUrl(input: unknown) {
  if (
    typeof input !== 'string' ||
    input.length > 8192 ||
    !/^(?:https?:\/\/|www\.)/i.test(input) ||
    /[\x00-\x1f\\]/.test(input)
  )
    return
  try {
    const url = new URL(/^www\./i.test(input) ? 'https://' + input : input)
    if (!url.hostname || url.username || url.password || !['http:', 'https:'].includes(url.protocol)) return
    return url
  } catch {
    return
  }
}
export function repoKey(url: URL) {
  if (!/^(www\.)?github\.com$/i.test(url.hostname) || url.port) return
  const [, owner, raw] = url.pathname.split('/')
  const repo = raw?.replace(/\.git$/i, '')
  if (!/^[a-z\d][a-z\d-]{0,38}$/i.test(owner) || !repo || !/^[a-z\d_.-]{1,100}$/i.test(repo) || /^\.+$/.test(repo))
    return
  if (
    /^(settings|orgs|users|features|marketplace|topics|sponsors|search|collections|enterprise|notifications|login|account|new|codespaces)$/i.test(
      owner,
    )
  )
    return
  return owner + '/' + repo
}
// GFM autolinks may swallow surrounding Chinese prose. Never alter explicitly labelled Markdown URLs.
export function bareAddress(text: string) {
  const head = text.split(/[，。！？；、：）】》”’「」【（]/, 1)[0]
  if (/^(?:https?:\/\/(?:www\.)?|www\.)github\.com\/[a-z\d-]+(?:\/[a-z\d_.-]+)?\p{Script=Han}/iu.test(head))
    return head.split(/\p{Script=Han}/u, 1)[0]
  return head.replace(/^((?:https?:\/\/|www\.)[a-z\d.-]+\.[a-z]{2,})([\p{Script=Han}]+.*)$/iu, '$1')
}

// Only classify short *public* pre-tool prose. Never inspect reasoning, tool
// arguments or final answers. Unknown text is a reply, not a status label.
const handoff =
  /[?？]|请你|請你|请先|請先|请在|請在|请确认|請確認|请提供|請提供|需要你|需要您|麻烦你|麻煩你|等你|由你|请接管|請接管|无法继续|不能继续|需要授权|需要授權|被拒绝|被拒絕|已阻止|被限制|无法登录|無法登入|無法繼續|已暂停|已暫停|需要人工|需要手动|需要手動|\b(?:please|your input|need you|waiting for you|cannot proceed|can't proceed)\b/i
const content =
  /[\r\n]|https?:\/\/|MEDIA:|::preview|<h-card|@(?:image|file):|\x60{3}|\*\*|\||\d\s*[%％]|已完成|已成功|已创建|已建立|已提交|已发送|已傳送|已發送|已保存|已儲存|已发布|已發佈|注册成功|註冊成功|验证成功|驗證成功|登录成功|登入成功|已登录|已登入|已通过|已通過|已生成|已查到|已核实|已核實|结论|結論|结果是|結果是|失败原因|失敗原因|发现|發現|查到|找到了|核对后|核對後|我(?:确认|確認|检查|檢查|核对|核對|查看|读取|讀取|用)(?:了|过|過)|无法|無法|不能|受阻|失败|失敗|需要(?:验证|驗證)|\b(?:found|confirmed|verified|completed|blocked|failed|unable|error)\b/i
const ack = /^(?:好[的呀]?|收到|明白了?|行|没问题|沒問題)[，,。！!\s]+/
const intent =
  /^(?:我(?:来|來|先|再|把|这就|這就|接着|接著|继续|繼續|现在|現在|将|將|正在|准备|準備|打算|试着|試著)|(?:我)?(?:接下来|接下來|现在先|現在先|继续尝试|繼續嘗試|下一步先))/
const operation =
  /^(?:正在|我|再|先|接着|接著|继续|繼續)(?:整理|点|點|按|填|输入|輸入|查看|检查|檢查|核对|核對|确认|確認|切换|切換|切回|关闭|關閉|打开|打開|重试|重試|尝试|嘗試|用|换用|換用|改用|等一|刷新|重新|提交|滚动|捲動|读取|讀取|搜索|搜尋)/
const browser =
  /^(?:邮[箱件]|郵[箱件]|电子邮箱|電子郵件|按钮|按鈕|页面|頁面|表单|表單|浏览器|瀏覽器|输入框|輸入框|焦点|焦點|标签页|分頁|弹窗|彈窗|窗口|視窗|提示|验证码页面|驗證碼頁面|Continue\b)/i
const english =
  /^(?:i(?:['’]ll| will|['’]m| am| can now)|let me|next,? i(?:['’]ll| will)|checking|clicking|opening|retrying|filling|switching|scrolling|waiting for)\s/i

// A heading can introduce a plan as well as a result. Only classify the
// action underneath it, leaving the original message and stream offsets intact.
const headings = ['先给结论', '先給結論', '调研结论', '調研結論', '结论', '結論']
const heading = new RegExp('^(?:\\*\\*)?(?:' + headings.join('|') + ')(?:\\*\\*)? *[:：]\\*{0,2} *')
const plannedCheck = /^(?:我(?:会|會)?(?:先|来|來)|先)(?:审阅|審閱|查看|核对|核對|检查|檢查|查阅|查閱|搜索|搜尋|对比|對比|整理|调研|調研)/
const earlyPrefix = /^(?:我.?|正在.?|正|再.?|先.?|接下?|继|繼|好|好的|收到?|明白?)?$/
const partialStart = new Set<string>()
for (const prefix of [
  ...headings,
  ...headings.map((title) => '**' + title + '**'),
  '邮箱',
  '邮件',
  '郵箱',
  '郵件',
  '电子邮箱',
  '電子郵件',
  '按钮',
  '按鈕',
  '页面',
  '頁面',
  '表单',
  '表單',
  '浏览器',
  '瀏覽器',
  '输入框',
  '輸入框',
  '焦点',
  '焦點',
  '标签页',
  '分頁',
  '弹窗',
  '彈窗',
  '窗口',
  '視窗',
  '提示',
  '验证码页面',
  '驗證碼頁面',
  'continue',
  "i'll",
  'i’m',
  "i'm",
  'i’ll',
  'i will',
  'i am',
  'let me',
  'checking',
  'clicking',
  'retrying',
  'opening',
  'filling',
  'switching',
  'scrolling',
  'waiting for',
]) {
  for (let i = 1; i <= prefix.length; i++) partialStart.add(prefix.slice(0, i))
}

export function requestedSteps(text: string) {
  if (
    /(?:不要|不用|别|別|无需|無需|don't|do not).{0,12}(?:每一步|逐步|每个操作|每個操作|every step|each step)/i.test(
      text,
    )
  )
    return false
  return /(?:每一步|每个操作|每個操作|逐步|一步一步).{0,10}(?:汇报|回报|回報|播报|報告|告诉我|告訴我|发给我|發給我)|(?:report|narrate|tell me about) (?:each|every) step/i.test(
    text,
  )
}

export function operationOnly(text: string, streaming = false) {
  if (!text || text.length > 200) return false
  const value = text.trim()
  if (!value || handoff.test(value)) return false
  const prose = value.replace(ack, '')
  const body = prose.replace(heading, '')

  // Hold an ambiguous prefix until it can be distinguished from a real answer.
  // This avoids flashing the first character of each "我来…" before a tool starts.
  if (streaming && (earlyPrefix.test(body) || partialStart.has(body.toLowerCase()) || /^我[会會]?[先来來].?$/.test(body))) return true
  if (content.test(body)) return false
  // Keep multi-sentence explanations and standalone findings, even if they
  // open with a plan. Only suppress UI observations paired with a next action.
  if (/[。！!；;]\s*\S|\.\s+[A-Z]/.test(body)) return false
  if (plannedCheck.test(body)) return !/建议|建議|更适合|更適合|已经|已經/.test(body)
  if (prose !== body) return false
  if (intent.test(body) || operation.test(body) || english.test(body)) return true
  if (!browser.test(body)) return false
  if (streaming && !/[。！!…]$/.test(body)) return true
  const next = body.split(/[，,]/).slice(1)
  return next.some((part) => intent.test(part.trim()) || operation.test(part.trim()))
}

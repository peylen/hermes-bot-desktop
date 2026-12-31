import { variants, ui, locale } from '../i18n/index.ts'
import { commands } from '../desktopPrefs.ts'
import { rules } from './settingActions.ts'
import { quickFields, sections } from './settings.ts'

type State = 'supported' | 'conditional' | 'unavailable'
type Guide = { title: string; path: string; state: State; terms: string; key?: string; field?: string }
export type RuntimeInfo = {
  version: string
  updates?:boolean
  minimize: boolean
  close: boolean
  groups?: string[]
  groupDriver?: boolean
  fields?: ReadonlySet<string>
}
const rows: Guide[] = []
function add(
  title: string,
  aliases: string,
  path: string,
  state: State = 'supported',
  key?: string,
  field?: string,
) {
  rows.push({ title, terms: [title, aliases, key].filter(Boolean).join('|'), path, state, key, field })
}
const optional = (name: string, terms: string, path: string) => add(name, terms, path, 'conditional')
const settings = '左下角头像 → 设置 → '
const layout = settings + '通用 → 启动与布局'
const gear = '单聊顶部名称 → 右侧齿轮 → 高级设置 → '
const here: Record<string, string> = {
  notifications: settings + '通知',
  general: settings + '通用',
  layout,
  appearance: settings + '通用 → 外观',
  chat: settings + '通用 → 聊天',
  input: settings + '通用 → 输入',
}
// Keep this list next to the operations. Both the plugin and api_text use this
// exact catalog. Never include configuration values, account or session data.
add(
  '最小化到系统托盘',
  '最小化|托盘|系統匣|系統托盤|system tray|minimize to tray|隐藏任务栏|后台运行|tray|托盘常驻|最小化到托盘|最小化至托盘',
  layout +
    ' → 最小化到系统托盘。开启后点窗口最小化隐藏窗口，单击托盘图标恢复，右键可显示全部窗口或退出。默认关闭。',
  'supported',
  'minimizeToTray',
)
add(
  '关闭时保留在托盘',
  '关闭到托盘|关闭到系统托盘|关闭窗口|关闭按钮|常驻|后台运行|点叉|退出软件|托盘退出|托盘|关掉窗口|点关闭',
  layout + ' → 关闭时保留在托盘。仅关闭最后一个窗口时隐藏，默认关闭。右键托盘图标 → 退出 Hermes Bot。',
  'supported',
  'closeToTray',
)
add(
  '界面语言',
  '语言|語言|language|语言设置|显示语言|切换语言|语言切换|跟随系统语言|繁体中文|简体中文|英语界面|language settings|display language|change language|language switch|system language|English interface|Traditional Chinese|Simplified Chinese|介面語言|設定語言|切換語言|顯示語言|繁體中文|簡體中文|英文介面',
  '登录页右下角，或设置 → 通用 → 外观 → 界面语言。默认跟随系统，可选简体中文、繁体中文或英语。',
)
add(
  '窗口操作',
  '最大化|还原窗口|全屏|恢复窗口|重新打开窗口',
  '右上角可最小化、最大化或还原、关闭。再次运行程序可恢复窗口。F11 切换全屏。',
)
add(
  '登录和账号',
  '密码登录|切换账户|切换账号|记住密码|保持登录|退出登录|网关地址|账号登录',
  '登录页填写 Hermes 网关地址、账号和密码，可保持登录。仅保存加密会话，不保存密码。左下角头像可退出登录或切换账户。',
)
add(
  '离线预览',
  '离线模式|离线聊天|本地模型',
  '正式安装版不提供离线预览。请登录 Hermes 网关。',
  'unavailable',
)
add(
  '个人中心',
  '设置入口|偏好设置|软件设置|客户端设置|快捷键|帮助中心|更新日志|反馈',
  '悬停或点击左下角头像 → 设置。更多里有更新日志、帮助中心、键盘快捷键、反馈和关于。默认 Ctrl+, 打开设置，Ctrl+/ 查看快捷键。',
)
add(
  '外观和布局',
  '强调色|主题|深色模式|浅色模式|字体|字号|跟随系统|缩放|动效|间距|消息摘要',
  settings + '通用 → 外观、聊天。支持主题、强调色、缩放、字号、间距、头像动效及减少动态效果。',
)
add(
  '调整分栏',
  '侧边栏|宽度|折叠|拖动分栏|紧凑|启动时打开|默认智能体',
  layout + '。拖动分隔线调宽，双击复位。可选启动 Bot、展开详情、紧凑侧栏或恢复默认栏宽。',
)
add(
  '桌面通知',
  '消息提醒|声音|通知|新消息|未读提醒',
  settings +
    '通知。分别设置桌面通知、通知声音、回复完成和审批提醒。应用无前台窗口时提醒，受 Windows 通知权限影响。',
  'supported',
  'notifications',
)
add(
  '输入偏好',
  '换行|发送快捷键|拼写检查|回车|enter发送|听写快捷键|退出电脑视图',
  settings + '通用 → 输入。可改拼写检查、Ctrl+Enter 发送、按住快捷键听写与退出电脑视图。',
)
add(
  '消息操作',
  '复制|引用|回复消息|消息id|请求id|右键|朗读|表情回应|表情反应',
  '悬停气泡或右键 → 回复、复制、朗读、复制可用 ID。可选中文字复制或引用。表情回应仅单聊且依赖网关。',
)
add(
  '可视化消息模式',
  '可视化|图表|柱状图|折线图|天气卡片|清单卡片|可视化消息',
  '输入框＋或' +
    settings +
    '通用 → 聊天。开关只影响新回复，旧卡片保留交互。单次可说“用可视化消息展示”。支持柱状图、折线图、表格、天气和清单。生成依赖模型。',
  'supported',
  'visual',
)
add(
  '富文本预览',
  'markdown|mermaid|数学公式|代码块|超链接|github|表格',
  '消息支持 Markdown、代码复制、公式、Mermaid、表格和网页链接。GitHub 链接预览可在通用设置开关。',
)
add(
  '自然分段回复',
  '分段回复|阶段性成果|分阶段回复|消息分段|边查边回|階段性成果|split replies',
  settings + '通用 → 聊天 → 自然分段回复。默认开启，单聊按阶段汇报已核实成果，常规操作收在工作状态中。可明确要求逐步汇报。',
  'supported',
  'natural',
)
add(
  '工作状态',
  '精细模式|智能模式|工作进度|思考过程|工具进度|任务步骤',
  settings + '通用 → 聊天 → 工作状态。精细或智能摘要，点进度查看网关提供的步骤和耗时。',
)
add(
  '本机聊天缓存',
  '聊天缓存|清空缓存|历史消息|清理缓存|缓存上限|聊天快取|chat cache',
  settings + '通用 → 聊天 → 本机聊天缓存。保持登录时加密保存近期消息预览，默认上限 32 MiB，可关闭。清空缓存只影响本机所有账号的预览，服务器记录不变。更早消息可上滑加载。',
)
add(
  '搜索',
  '查找消息|搜索记录|搜索对话|命令面板',
  '侧栏放大镜或默认 Ctrl+K 搜索 Bot、命令或消息。远程记录取决于网关。',
)
add(
  '会话分组',
  '侧栏分组|新建分组|创建分组|移至|拖拽排序|置顶|隐藏|标为未读|新窗口|复制对话',
  '右键会话可分组、置顶、标记已读或未读、隐藏、复制对话 ID 或用新窗口打开。拖动调整顺序。隐藏项可从个人中心的 Bot 页恢复。',
)
add(
  '附件与资料库',
  '文件|附件|图片|视频|资料库|文档|收藏|缩略图|pdf|xlsx|csv|压缩包',
  '输入框＋、粘贴或拖入添加附件，发送时上传。每次最多 8 个，单个上限 20 MiB，文件夹先打包。顶部名称 → 资料库，可按实际类型筛选、排序、搜索、预览、收藏、定位、下载。',
)
add(
  '分享聊天',
  '分享|导出聊天|导出会话|聊天记录导出|复制聊天记录',
  '单聊右上角分享 → 复制为文本。仅复制当前已加载的聊天记录到剪贴板。',
)
add(
  '公开分享链接',
  '生成分享链接|分享链接|公开链接|公开聊天',
  '分享聊天只复制文本，不能创建公开访问链接。',
  'unavailable',
)
add(
  '快捷键和导航',
  '修改快捷键|快捷键设置|切换bot|放大窗口|缩小窗口|恢复缩放|ctrl+f|ctrl+0',
  '个人中心 → 更多 → 键盘快捷键。点击可改的组合键再按新按键，Esc 取消。Ctrl+F 查找，Ctrl+1–9 转到 Bot，Ctrl+= 或 Ctrl+- 缩放，Ctrl+0 复位。',
)
add(
  '管理侧栏分组',
  '分组重命名|调整分组|删除分组|移动分组|分组排序|分组改名',
  '右键分组名称可重命名、上移、下移或删除。右键 Bot → 移至，可以移入分组或移出到未分组。',
)
add(
  '草稿附件',
  '拖入|粘贴文件|上传文件|文件夹|附件栏',
  '拖入、粘贴或点＋选择文件。先暂存在草稿，发送时上传。悬停附件可移除，文件夹需先压缩。',
)
add(
  '文件与媒体预览',
  '文件预览|复制图片|复制带标注的图片|图片标注|标注图片|保存标注|固定文件|固定到聊天|音频|倍速|视频播放|下载原文件',
  '点开支持的附件预览。右键聊天、草稿缩略图或大图可复制图片。大图可复制标注版、撤销标注或另存 PNG。图钉可固定到当前聊天。音频可调倍速。格式不支持时下载原文件。',
)
add(
  '表格和文档预览',
  '电子表格|工作簿|excel|xlsx|csv|tsv|pdf|html|源码|压缩包',
  'PDF 可翻页、缩放。XLSX、CSV、TSV 可只读预览、选区复制。HTML 附件支持静态预览与源码。压缩包下载后查看。',
)
add(
  '资料库收藏',
  '收藏|星标|复制链接|定位到消息|网页分类',
  '顶部名称 → 资料库。按会话内已有类型筛选，点星标在本机收藏。可定位原消息，网页可复制链接。',
)
add(
  '可视化卡片交互',
  '切换图表|天气卡片|表格排序|温度单位|清单详情',
  '图表可切换柱状、折线和表格，表格可排序、翻页、复制。天气可切日期和温标，清单可展开。交互不请求模型。',
)
optional(
  '对话设置卡片',
  '调整设置|设置卡片|指令设置|撤销修改|帮我打开',
  '普通单聊独立发送“打开通知设置”等指令可调出卡片，明确修改支持的本机选项后可撤销。插件提出修改需点击应用，不能直接放宽安全审批。',
)
optional(
  '语音转写',
  '语音输入|语音转文字|听写|按住说话|ctrl+d',
  '点击输入框麦克风录音后点方块结束，或启用快捷键后按住 Ctrl+D 说话，松开转写。Esc 取消，结果插入光标处，需麦克风权限和转写服务。',
)
optional(
  '通话引擎',
  '实时语音|实时通话|全双工|通话引擎|分轮|转写字幕|插话',
  '单聊输入框＋ → 通话引擎，或右键波形按钮。选择已就绪的引擎，下次通话生效。实时插话和临时字幕依赖服务。分轮模式在回复时暂停采音。',
)
optional(
  '远程电脑快捷键',
  '退出远程|退出电脑视图|双击alt|双击shift',
  'Esc 可退出电脑视图。设置 → 通用 → 输入 → 退出电脑视图，可另选双击 Alt、双击 Shift 或仅 Esc。',
)
add(
  '消息未确认',
  '红色感叹号|发送失败|消息未送达|送达不确定',
  '悬停消息旁的红色感叹号查看原因，点击复制原文。先核对历史记录，避免重复执行。',
)
optional(
  '智能体管理',
  '新建bot|创建bot|新建智能体|创建智能体|机器人头像|编辑bot|删除bot|修改名字|修改名称|改名|同步名称',
  '侧栏＋新建 Bot。点击顶部名称 → 右侧齿轮可编辑身份、同步名称到网页版。右键侧栏 Bot 可删除，默认 Bot 不能删除。',
)
optional(
  '复制智能体配置',
  '克隆|复制bot|复制智能体|复制配置',
  gear + '通用与身份 → 复制智能体。可从现有配置新建独立 Bot，不复制消息渠道。',
)
optional(
  '新建群聊',
  '群聊|建群|创建群聊|多人聊天|群组|创建群组|新建群组',
  '输入框＋ → 新建群聊，或设置 → Bot → 创建群聊。至少选择两位同一网关的可用 Bot，需要网关启用群聊驱动。',
)
optional(
  '群聊成员管理',
  '群聊|群成员|拉人|移除成员|添加成员',
  '群聊顶部名称 → 成员。群聊空闲时可增减成员，保持 2–6 位 Bot。',
)
optional(
  '群聊发送',
  '群聊|群组|群内回复|群消息|群审批',
  '在已有群聊里发消息、@成员或引用原消息。附件、停止及审批还需网关分别支持。',
)
add('跨网关群聊', '跨网关|跨服务器群聊', '目前只能使用同一网关上的群聊成员。', 'unavailable')
optional(
  '提及和协作',
  '@|提及|协作|联系智能体',
  '输入 @ 选择可用智能体、技能、文件等。跨智能体转达需 message_agent 工具和真实回执。',
)
optional(
  '连续发送与停止',
  '连续发送|追加消息|补充消息|连续发|停止输出|打断|队列',
  '运行中可继续发送，按网关能力追加或排队。输入框停止按钮中断当前任务，不撤销已经完成的操作。',
)
optional(
  '当前会话模型',
  '模型选择|切换模型|更换模型|推理强度|模型切换',
  '输入框模型按钮可选模型和支持的推理强度。额外费用需确认，忙时可能延后应用。',
)
optional(
  '安全审批',
  '审批模式|手动审批|智能审批|关闭审批|盾牌|允许一次|批准|安全审批设置',
  '输入框的盾牌显示当前智能体模式，点击可选手动、智能、关闭，需确认。该设置影响该智能体的所有会话，工作中只读。审批弹窗中的允许一次仅对本次请求生效。',
)
optional(
  '语音通话与听写',
  '通话|语音|打电话|实时转写|听写|麦克风|语速|字幕|静音',
  '输入框麦克风用于听写，单聊可从语音按钮通话，＋里选通话引擎。实时语音、打断、转写和朗读取决于服务与设备权限。结束后只添加时长提示。',
)
optional(
  '例行任务',
  '定时任务|计划任务|定时提醒|例行|cron',
  '顶部名称 → 动态 → 例行任务。可创建、编辑、暂停、恢复或删除。网关回执决定是否成功。',
)
optional(
  '远程电脑',
  '远程桌面|远控|控制电脑|接管电脑|bot的电脑',
  '顶部名称 → Bot 的电脑。先观察，取得控制权后再操作，可全屏。取决于网关显示服务和授权。',
)
optional(
  '粘贴到远程电脑',
  '远程粘贴|远程剪贴板|云端粘贴|粘贴到云端|远程桌面粘贴|remote paste',
  '取得控制权并点选远程输入框，按 Ctrl+V 或点底部粘贴按钮。终端可用 Ctrl+Shift+V。仅本机到云端的纯文本，中文需要远程支持扩展剪贴板，不回传云端内容。',
)
optional(
  '连接应用',
  '连接|连接器|第三方应用|连接应用|授权|oauth',
  '左下角四格按钮 → 连接，或默认 Ctrl+Shift+M。按当前智能体查看账号、授权、工具权限、MCP、模型服务登录、用户配对和消息渠道。',
)
optional(
  'Hermes Market',
  '插件|技能|市场|market|mcp',
  '左下角应用入口 → Hermes Market。搜索、查看详情、检查权限、安装和管理，取决于所选智能体和网关权限。',
)
optional(
  '保险库与网页表单',
  '保险库|输入密码|验证码|网页登录|登录网页|解锁',
  '网关请求时在对应聊天中显示表单。也可在设置 → 保险库管理。不要让用户把密码或验证码发到聊天。',
)
optional(
  '个人中心的全局设置',
  '全局|批量|所有智能体|所有bot|权限设置|高级设置',
  settings + '模型、权限、语音或高级设置可选择单个或所有现有 Bot。仅修改共同支持的字段，排除群聊。',
)
optional(
  '账号与会话管理',
  '用量|上下文|额度|归档|恢复会话|网关状态|系统信息',
  settings + '账户、用量、会话、网关与系统。可查看网关返回的信息并按智能体归档或恢复历史会话。',
)
optional(
  '辅助任务模型',
  '多模型协作|辅助模型|辅助任务|moa',
  gear + '模型。可按任务配置辅助模型，网关提供预设时可管理多模型协作。',
)
optional(
  '技能文件',
  '技能安装|编辑技能|删除技能|锁定技能|技能文件',
  gear + '技能 → 技能文件。查看、安装、锁定、编辑或移除以网关来源、扫描结果及权限为准。',
)
optional(
  '管理插件',
  '安装插件|启用插件|停用插件|禁用插件|网关插件',
  gear + '插件 → 网关插件。检查来源后安装，可对允许管理的插件启用或停用。',
)
optional(
  '管理工具',
  '工具凭据|工具权限|可用工具',
  gear + '工具集 → 可用工具或工具凭据。密钥请在专用界面填写。',
)
optional(
  'MCP 服务管理',
  'mcp|连接mcp|测试mcp|mcp服务',
  gear + '连接应用 → MCP 服务管理。按网关权限管理、测试服务，部分服务需授权。',
)
optional(
  '消息渠道与配对',
  '用户配对|撤销授权|批准配对|telegram|消息平台',
  gear + '消息渠道 → 消息平台或配对用户。只可处理网关返回且允许的操作。',
)
optional(
  '供应商管理',
  '自定义端点|自定义模型|供应商账号|供应商凭据|模型密钥',
  gear + '模型供应商 → 自定义端点、供应商账号或供应商凭据。授权及密钥请在相应界面完成。',
)
optional(
  '高级资源',
  '渠道|模型供应商|备用模型|配对|api密钥|环境变量|工具集',
  gear + '选择消息渠道、模型供应商、工具集等分区。配置和敏感字段需用户在界面操作。',
)
add(
  '开机自启',
  '自启动|開機啟動|開機自啟|start on boot|autostart|launch at startup|开机启动|开机自动|开机运行|随系统启动|开机时启动|开机就启动|开机后自动启动',
  '没有内置的开机自启开关。启动时打开 Bot 只决定启动后选中哪个会话。',
  'unavailable',
)
add('GitHub 仓库', '项目仓库|源码仓库|源代码|开源地址|项目地址|github repository|source code', settings + '关于 → GitHub。客户端和网关的问题反馈入口在发送反馈中分开显示。')
add(
  '应用内更新',
  '自动更新|自動更新|automatic update|auto-update|update the app|一键更新|检查更新|在线升级|自动升级|软件更新|应用更新|更新软件|升级软件|客户端更新',
  '当前环境没有可用的安装版更新服务。',
  'unavailable',
)
optional('配套插件更新','配套插件|安装设置插件|更新设置插件|插件独立更新|独立更新插件|hermes-bot-settings|hermes_bot_settings','登录后自动检测当前单聊的配套插件。在左下角检查更新 → 配套插件，查看来源并确认安装、启用或更新。网关需支持插件管理且能读取仓库，也可导出离线包在网关手动安装。开启自动更新会检查插件版本，安装和更新仍需用户确认。')
add('群聊表情回应', '群聊表情|群聊消息表情|群里表情', '群聊未提供表情回应入口。', 'unavailable')
add(
  '独立通话记录',
  '通话记录|保存通话记录|通话录音|录制通话|通话历史',
  '没有独立通话记录库和通话录音保存功能。聊天中已提交的文字可能仍在。',
  'unavailable',
)
add(
  '手机原生客户端',
  'ios版|iphone版|安卓版|安卓客户端|ios客户端|手机版|手机端',
  '本客户端是 Windows 版，本构建不含手机安装包。',
  'unavailable',
)

for (const [id, [name, keys]] of Object.entries(commands))
  add('快捷键 · ' + name, id + '|' + keys, '默认 ' + keys + '，可在键盘快捷键中查看本机实际绑定。')
for (const [key, rule] of Object.entries(rules)) {
  if (rows.some((row) => row.key === key)) continue
  const agent = rule.panel === 'agent'
  const path = agent ? gear + sections[rule.section!] : here[rule.panel]
  add(
    rule.title,
    key,
    path + ' → ' + rule.title,
    agent ? 'conditional' : 'supported',
    key,
    agent ? key : undefined,
  )
}
for (const [key, name] of Object.entries(sections)) {
  optional('智能体 · ' + name, key + '|' + name, gear + name)
  for (const [field, label] of Object.entries(quickFields[key as keyof typeof quickFields] ?? {}))
    add(
      label,
      field,
      gear + name + ' → ' + label + '。仅在网关提供该配置时可见。',
      'conditional',
      undefined,
      field,
    )
}
const groupMethods: Record<string, string> = {
  新建群聊: 'groups.create',
  群聊成员管理: 'groups.members.update',
  群聊发送: 'groups.send',
}
const norm = (value: string) => value.toLowerCase().replace(/[\s·「」“”]/g, '')
const index = rows.map((row) => ({
  ...row,
  words: row.terms
    .split('|')
    .flatMap((term) => [term, ...variants(term).filter((x) => norm(x).length >= 3)])
    .map(norm)
    .filter(Boolean),
}))

export function asksAboutClient(text: string) {
  if (text.length > 500 || /^\s*\//.test(text)) return false
  if (
    /系統匣|介面語言|切換語言|界面语言|切换语言|语言设置|顯示語言|系統語言|這個軟體|這個應用|這個客戶端|\b(?:this app|desktop client|system tray|display language|interface language|change (?:the )?(?:app )?language)\b/i.test(
      text,
    )
  )
    return true
  return (
    /托盘|hermes\s*bot|这个软件|本软件|这个客户端|桌面端|开机自启|应用内更新|键盘快捷键|这个app|这个应用|本客户端|软件功能|客户端功能|你有哪些功能|你支持哪些功能|客户端.{0,8}(支持|有|怎么)|(?:有没有|支持|有无|能否).{0,32}功能/i.test(
      text,
    ) ||
    (/如何|能否|有没有|在哪|怎么|支持|能不能|哪里|是否|可以吗|[吗?？]/.test(text) &&
      /设置|切换|界面|最小化|关闭窗口|通知|群聊|智能体|审批|缩放|可视化|语音通话|快捷键|自动更新|资料库|连接应用|插件市场|分享聊天|应用更新|开机启动|远程电脑|远程桌面|通话记录|定时任务|例行任务|侧边栏|文件预览|复制图片|听写|通话引擎|消息分段|聊天缓存|清空缓存|分段回复|阶段性成果|分阶段回复|切换模型|手机版|手机端|自动升级|开机自启|启动设置/.test(
        text,
      ))
  )
}

export function guide(query: string, runtime: RuntimeInfo, page = 0, size = 8) {
  const q = norm(query)
  const groupReaction = /群聊|群里|群组|群内/.test(q) && /表情|reaction/.test(q)
  const overview =
    /(?:有|提供|支持|列出|介绍)(?:哪些|什么|所有|全部|哪几种)(?:软件|客户端)?(?:功能|操作)|功能大全/.test(q)
  const list = overview || !q || /^(全部|所有|目录|all|功能列表|所有操作|全部功能)$/.test(q)
  const match = index
    .map((row, i) => {
      let score = groupReaction && row.title === '群聊表情回应' ? 100 : 0
      if (!list)
        for (const word of row.words) {
          if (q === word) score = Math.max(score, 100 + word.length)
          else if (word.length >= 2 && q.includes(word)) score = Math.max(score, word.length)
          else if (q.length >= 2 && word.includes(q)) score = Math.max(score, 1)
        }
      return { row, i, score }
    })
    .filter((x) => list || x.score)
    .sort((a, b) => b.score - a.score || a.i - b.i)
  const topics = match.slice(page * size, page * size + size).map(({ row }) => {
    const { title, path, key } = row
    let state = row.state
    let detail = path
    if (title==='应用内更新'&&runtime.updates){
      state='supported'
      detail='左下角头像 → 检查更新。通过 GitHub Releases 检查更新，只接收正式版，支持后台下载、跳过版本以及重启升级。需要可访问的签名更新清单。用 hermes_bot_check_update 只读检查，未收到结果不得宣称已是最新版。升级必须由用户点击。'
    }
    const method = groupMethods[title]
    const field = row.field || (title === '安全审批' ? 'approvals.mode' : undefined)
    if (field && runtime.fields && !runtime.fields.has(field)) {
      state = 'unavailable'
      detail = '当前智能体最近一次读取的可编辑设置中没有此项，不能承诺可在这里修改。'
    }
    if (
      method &&
      runtime.groups &&
      (!runtime.groups.includes(method) || (method === 'groups.create' && runtime.groupDriver === false))
    ) {
      state = 'unavailable'
      detail = '当前网关未开放' + title + '。其他群聊能力需分别核实。'
    }
    if (title === '界面语言' && locale !== 'zh-CN') detail = ui('界面语言设置说明')
    if ((key === 'minimizeToTray' || key === 'closeToTray') && locale === 'en') {
      detail =
        'Settings → General → Startup & layout → ' +
        ui(title) +
        '. ' +
        (key === 'minimizeToTray'
          ? 'Click the tray icon to restore the window.'
          : 'Closing the last window keeps the app running. Right-click the tray icon to quit.') +
        ' Currently ' +
        ((key === 'minimizeToTray' ? runtime.minimize : runtime.close) ? 'on.' : 'off.')
    } else if (key === 'minimizeToTray' || key === 'closeToTray')
      detail +=
        ' 当前' + ((key === 'minimizeToTray' ? runtime.minimize : runtime.close) ? '已开启' : '已关闭') + '。'
    return {
      title: ui(title),
      state,
      detail,
      ...(key && state !== 'unavailable' ? { setting: { panel: rules[key].panel, key } } : {}),
    }
  })
  return {
    version: runtime.version,
    topics,
    ...(list
      ? {
          areas:
            '窗口和托盘、账号、通知、输入、快捷键、会话、消息、附件、资料库、图表、群聊、协作、模型、审批、通话、定时任务、远控、连接、市场、保险库、全局和智能体设置',
        }
      : {}),
    next: (page + 1) * size < match.length ? page + 1 : null,
    policy:
      '仅说明条目明确列出的操作，相关匹配不能证明其他功能存在。conditional 需核对网关、权限或设备。unavailable 不可用。查不到时说当前版本未确认，不推测入口或已执行。查询不会修改设置。',
  }
}
export function clientGuidance(text: string, runtime: RuntimeInfo) {
  if (!asksAboutClient(text)) return ''
  const answer = guide(text, runtime, 0, 4)
  return (
    '\n\n[Hermes Bot ' +
    answer.version +
    ' 客户端功能核对] ' +
    answer.policy +
    '\n' +
    (answer.areas ? answer.areas + '\n' : '') +
    (answer.topics.map((t) => t.state + ' · ' + t.title + ' · ' + t.detail).join('\n') ||
      '没有匹配的已核实操作。可用时调用 hermes_bot_help 查询。')
  )
}

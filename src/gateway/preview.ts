import { ui } from '../i18n/index.ts'
import type { Bot, Chat, Line } from '../types'
import { uid } from './protocol'
export function preview() {
  const data: [string, number, string, string, string][] = [
    ['Hermes 助手', 13, '#ffa413', '', '今天的工作简报已整理好。'],
    ['办公助手', 0, '#ff314c', '日常工作', '纪要已整理好，待办按负责人归类了。'],
    ['项目协作组', 4, '#0bc572', '日常工作', '设计稿和排期都确认了。'],
    ['财务分析', 2, '#9866ff', '日常工作', '本周报销明细已经核对完成。'],
    ['品牌设计', 3, '#ffa413', '日常工作', '两套配色方案都整理好了。'],
    ['程序开发', 1, '#fafafa', '技术团队', '我来检查这次更新。'],
    ['服务器运维', 9, '#2588ff', '技术团队', '服务运行正常。'],
    ['数据分析', 5, '#0bc572', '技术团队', '月度趋势报告已准备好。'],
    ['研究助手', 6, '#f52894', '', '已整理公开参考资料。'],
    ['日历助手', 7, '#08bca7', '', '明天上午十点有一场会议。'],
  ]
  const bots = data.map(([name, role, color, section, preview], i): Bot => ({
    name: ui(name),
    role,
    color,
    section: ui(section),
    preview: ui(preview),
    id: String(i),
    defaultProfile: i === 0,
    pinned: i === 0,
    about: i ? '' : ui('协助整理资料、规划任务和跟进工作进度。'),
    members: i === 2 ? ['1', '3', '4'] : undefined,
  }))
  const chats: Record<string, Chat> = {}
  const line = (text: string, user = false): Line => ({
    id: uid(),
    side: user ? 'user' : 'bot',
    text: ui(text),
  })
  for (const b of bots) chats[b.id] = { sid: b.id, lines: [line(b.preview)] }
  chats['0'].lines = [
    line('帮我整理一下今天的工作，下午的评审需要准备哪些材料？', true),
    line('好的，我把会议记录和项目进度放在一起看了一遍。'),
    line(
      '**下午 3 点 · 产品评审**\n\n重点是确认新版桌面端的交互方案，建议带上这三份材料。\n\n- 首页和会话详情的交互原型\n- 14 个职业角色的动作预览\n- 本周的测试结果和待确认问题',
    ),
    line('把角色动效单独列出来，先看办公助手。', true),
    line('办公助手是一本小书，旁边有支铅笔。工作时它会低头写字，偶尔翻一页。'),
    line('点击左上角的 **＋**，可以预览每个角色的动作和颜色。'),
  ]
  chats['7'].lines = [
    line('哪天候补最多？', true),
    line(
      '周六最多，125 人。\n<h-card type="bar" title="候补人数" unit="人">周四|32;周五|56;周六|125;周日|68</h-card>',
    ),
    line('再看看这几天的天气。', true),
    line(
      '周六适合户外活动。\n<h-card type="weather" title="杭州 · 天气示例">周四|小雨|17|21;周五|多云|18|24;周六|晴|18|26;周日|阴|17|23</h-card>',
    ),
  ]
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  yesterday.setHours(16, 39, 0, 0)
  chats['3'].lines = [
    {
      ...line('你好！先告诉我你希望我帮你接手哪一类财务工作吧，比如日常记账、成本核算、对账，还是其他事项？'),
      time: +yesterday,
    },
  ]
  chats['2'].lines = [
    {
      ...line(
        '本周的封面已经定稿了。我们准备了两套配色，橙色版用于主视觉，蓝色版用于浅色背景。@办公助手 请帮忙确认评审材料的页码和演示顺序，特别是两套方案在不同屏幕上的显示效果。会前我再做一次最终校对。',
      ),
      actor: '4',
      name: ui('品牌设计'),
    },
    line('@办公助手 @财务分析 下午一起参加评审，先同步一下进度。', true),
    {
      ...line(
        '欢迎 @财务分析 加入！我整理了交互原型、设计稿和评审议程，已经按顺序放好了。这次先看视觉方案，再看实际使用中的界面变化，最后由你核对打样和量产的费用。需要我提前把两个备选方案拆开整理吗？',
      ),
      actor: '1',
      name: ui('办公助手'),
    },
    {
      ...line(
        '预算已经复核，费用明细也核对完了。@品牌设计 记得带上最新的打样报价。我会把两套方案的印刷、装订和运输成本分别列出来，方便大家一起比较。',
      ),
      actor: '3',
      name: ui('财务分析'),
    },
    {
      ...line(
        '收到，我会带上两套配色的报价和实物对比。@办公助手 我也会在每一套方案旁附上样品编号，评审时就能快速找到对应的版本。@财务分析 两家供应商的报价分别按不同数量分了档，下午我们再一起核对。',
      ),
      actor: '4',
      name: ui('品牌设计'),
    },
  ]
  chats['2'].lines.forEach((l, i) => {
    l.time = +yesterday + (i === 0 ? -3600 : 60 * (i - 1)) * 1000
    l.thread = i === 0 ? 'demo-art' : 'demo-review'
  })
  chats['2'].lines[0].files = [
    { name: ui('01 暖橙版封面.png'), kind: 'image' },
    { name: ui('02 雾蓝版封面.png'), kind: 'image' },
  ]
  return { bots, chats }
}

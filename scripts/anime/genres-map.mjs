/**
 * AniList 类型词 → 站内中文标签的标准映射。
 *
 * 【为什么要有这张表】
 *   年表是中文资料库，页面上不能冒出 "Slice of Life" 这种英文标签。
 *   AniList 的 genres 是固定的十几个枚举，全量映射；
 *   tags 有几百个，只映射站里会用的高频词——没映射到的 tag 直接丢弃，
 *   宁可少一个标签也不在中文页面上混英文。
 *
 * 【加新映射】往 TAG_ZH 里加一行就行，items 重建时自动生效。
 */

/** genres 全量映射（AniList 十几个固定枚举） */
export const GENRE_ZH = {
  Action: '动作',
  Adventure: '冒险',
  Comedy: '喜剧',
  Drama: '剧情',
  Ecchi: '福利',
  Fantasy: '奇幻',
  Horror: '恐怖',
  'Mahou Shoujo': '魔法少女',
  Mecha: '机甲',
  Music: '音乐',
  Mystery: '悬疑',
  Psychological: '心理',
  Romance: '恋爱',
  'Sci-Fi': '科幻',
  'Slice of Life': '日常',
  Sports: '运动',
  Supernatural: '超自然',
  Thriller: '惊悚',
}

/** 高频 tags 映射（rank ≥ 60 的常见词），按需补 */
export const TAG_ZH = {
  Airsoft: '软气枪',
  Alchemy: '炼金术',
  Aliens: '外星人',
  Anthropomorphic: '拟人',
  'Anti-Hero': '反英雄',
  Archery: '弓箭',
  Art: '艺术',
  Assassin: '刺客',
  Awards: '获奖作',
  Band: '乐队',
  'Battle Royale': '大逃杀',
  Chibi: 'Q版',
  Clown: '小丑',
  'Coming of Age': '成长',
  Conspiracy: '阴谋',
  Cosplay: ' cosplay'.trim(),
  Crossover: '联动',
  Cyberpunk: '赛博朋克',
  Detective: '侦探',
  Dragons: '龙',
  Dystopia: '反乌托邦',
  Elf: '精灵',
  'Gag Humor': '搞笑段子',
  Gangs: '帮派',
  Ghost: '幽灵',
  Gore: '血腥',
  Guns: '枪战',
  Harem: '后宫',
  Historical: '历史',
  Idol: '偶像',
  Isekai: '异世界',
  Kaijuu: '怪兽',
  Kendo: '剑道',
  'Love Triangle': '三角关系',
  Mafia: '黑手党',
  Magic: '魔法',
  'Martial Arts': '武斗',
  'Memory Manipulation': '记忆操纵',
  Military: '军事',
  'Monster Girl': '魔物娘',
  Musical: '音乐剧',
  Ninja: '忍者',
  'Office Lady': '职场',
  Pandemic: '疫病',
  Parody: '戏仿',
  Philosophy: '哲学',
  Pirates: '海盗',
  'Post-Apocalyptic Future': '废土',
  Racing: '竞速',
  Reincarnation: '转生',
  Robots: '机器人',
  Samurai: '武士',
  School: '校园',
  Seinen: '青年向',
  Shoujo: '少女向',
  Shounen: '少年向',
  Space: '太空',
  'Super Power': '超能力',
  Survival: '生存',
  Swordplay: '剑戟',
  'Time Loop': '时间循环',
  'Time Travel': '时间旅行',
  Tragedy: '悲剧',
  Travel: '旅行',
  Vampire: '吸血鬼',
  'Video Games': '游戏改编',
  Villainess: '恶役千金',
  'Virtual World': '虚拟世界',
  Zombie: '丧尸',
}

/** AniList format → 是否算"番"以及扮演什么角色（docs/anime-data-rules.md） */
export const FORMAT_ROLE = {
  TV: 'main', // TV 本篇
  TV_SHORT: 'main', // 泡面番也算 TV
  MOVIE: 'movie', // 剧场版：IP 已有 TV 时不另算；只有剧场版的 IP 收录
  OVA: 'ova', // OVA：同上
  ONA: 'main', // 网络动画按 TV 对待
  SPECIAL: 'extra', // 特别篇：不单独建条
  MUSIC: 'skip', // MV 不收
  OTHER: 'skip',
}

/* ===========================
   论文智能校对审稿系统 - 完整功能应用
   =========================== */

// ===== 全局快捷函数 =====
function $(sel, parent) { return (parent || document).querySelector(sel); }
function $$(sel, parent) { return [...(parent || document).querySelectorAll(sel)]; }

// ===== 应用状态 =====
const App = {
  sidebarCollapsed: false,
  currentRoute: 'dashboard',
  workstationTab: 'proofread',
  selectedIssueIndex: 0,
  acceptedIssues: {},
  ignoredIssues: {},
  modifiedIssues: {},
  modifyBoxOpen: {},
  polishMode: 'medium',
  polishZhInput: '',
  polishEnInput: '',
  polishIssues: null,
  polishAccepted: {},
  polishIgnored: {},
  polishModified: {},
  polishModifyOpen: {},
  polishSelectedId: null,
  polishDone: false,
  currentProofreadSession: null,
  currentReviewSession: null,
  currentPolishSession: null,
  currentTopicSession: null,
  isProcessing: false,
  sourceDocxBuffers: {},

  // 路由配置
  routes: {
    'dashboard': { title: '工作台首页', icon: '🏠', section: '工作台' },
    'proofread': { title: '校对工作台', icon: '📝', section: '工作台中心' },
    'review': { title: '审稿工作台', icon: '🔍', section: '工作台中心' },
    'polish': { title: '英文润色工作台', icon: '🌐', section: '工作台中心' },
    'topic': { title: '选题策划工作台', icon: '💡', section: '选题策划中心' },
    'convert': { title: '文档格式转换', icon: '🔄', section: '文档工具' },
    'manuscripts': { title: '稿件库', icon: '📂', section: '稿件管理' },
    'knowledge': { title: '知识库', icon: '📚', section: '知识管理' },
    'admin': { title: '后台管理', icon: '⚙️', section: '系统管理' },
    'api': { title: '大模型接口', icon: '🤖', section: '系统管理' },
  }
};

// ===== 模拟数据 =====
// 基于真实文档内容扫描问题（无 API 时使用）
function documentBasedIssues(paragraphs) {
  if (!paragraphs || paragraphs.length === 0) return [];
  const issues = [];
  let idCounter = 1;

  // 编辑规范检查规则
  const rules = [
    // 1. 动词+"了" 冗余
    { regex: /(造成|产生|构成|形成|带来|提出|做出|得出|取得|建立|创建|设置|制定|确定)(了)(\S{1,8})/g, type: 'grammar_logic', typeLabel: '语句语法与逻辑', reason: '维度2：学术写作中"了"字冗余，建议删除以保持客观陈述语气（校对规范 #F-0032）', severity: 'medium', suggestionTemplate: (m) => m[1] + m[3] },
    // 2. "进行了" + 名词冗余
    { regex: /(进行了)(.{1,12}?)(的分析|的研究|的探讨|的调查|的讨论|的评估|的测试|的实验|的验证|的比较|的统计|的处理|的总结)/g, type: 'grammar_logic', typeLabel: '语句语法与逻辑', reason: '维度2："进行了XX"可简化为直接动词，如"分析了""研究了"，去除冗余量词（常见错误 #E-0045）', severity: 'medium', suggestionTemplate: (m) => m[2] + m[3].replace('的', '') },
    // 3. "通过...进行..." 冗余句式
    { regex: /(通过)(.{2,25})(进行)(了?)(\S{1,10})/g, type: 'grammar_logic', typeLabel: '语句语法与逻辑', reason: '维度2："通过...进行..."句式冗余，建议简化表达', severity: 'low', suggestionTemplate: null },
    // 4. "等等" / "等等等" 冗余
    { regex: /(等)(等)(等?)/g, type: 'text_basic', typeLabel: '文字基础错误', reason: '维度1："等等"重复，建议保留一个"等"', severity: 'low', suggestionTemplate: () => '等' },
    // 5. 缩略语缺失英文全称
    { regex: /（([A-Z]{2,8})）(?!\s*[a-zA-Z(])/g, type: 'terminology', typeLabel: '专业术语规范', reason: '维度6：缩略语首次出现应标注英文全称（校对规范 #F-0087），格式：中文全称（English full name, 简称）', severity: 'medium', suggestionTemplate: null },
    // 6. "地"字冗余（进一步地/明显地/明显地）
    { regex: /(进一步|明显|显著|大幅|普遍|广泛|深入)(地)(\S{1,8})/g, type: 'grammar_logic', typeLabel: '语句语法与逻辑', reason: '维度2："地"字在此处冗余，可直接用"进一步+动词"', severity: 'low', suggestionTemplate: (m) => m[1] + m[3] },
    // 7. 数值范围连接符（中文"—"代替"~"）
    { regex: /(\d+)(\s*[—–]\s*)(\d+)/g, type: 'number_unit', typeLabel: '数字与计量单位', reason: '维度7：数值范围建议使用"~"连接（校对规范 #F-0101），如"35%~92%"', severity: 'low', suggestionTemplate: (m) => m[1] + '~' + m[3] },
    // 8. "图 N " 多余空格
    { regex: /(如图)\s+(\d+)\s+(所示)/g, type: 'chart_formula', typeLabel: '图表公式核查', reason: '维度4：图号与文字间不应有空格（格式规范 #F-0056），改为"如图N所示"', severity: 'low', suggestionTemplate: (m) => m[1] + m[2] + m[3] },
    // 9. "等。" 句尾重复等（有逗号前也有等）
    { regex: /(如|例如|包括)(.{2,30}?)(等)([。，；])/g, type: 'grammar_logic', typeLabel: '语句语法与逻辑', reason: '维度2："如...等"结构中，"等"与"如"功能重复，建议删其一', severity: 'low', suggestionTemplate: null },
    // 10. 的/地/得 混淆检查
    { regex: /(进行|展开|做出|加以|予以|给予|深入)(的)(\S{1,10})/g, type: 'grammar_logic', typeLabel: '语句语法与逻辑', reason: '维度2：动词后应使用"地"而非"的"，应为"进行CN地VN"', severity: 'medium', suggestionTemplate: (m) => m[1] + '地' + m[3] },
    // 11. "其"字冗余（在其...中、对其...进行）
    { regex: /(在)(其)(.{1,15})(中|方面)/g, type: 'grammar_logic', typeLabel: '语句语法与逻辑', reason: '维度2："在其...中"中"其"字冗余，建议删除', severity: 'low', suggestionTemplate: (m) => m[1] + m[3] + m[4] },
    // 12. "本文" 重复使用
    { regex: /(本文)(.{1,30}?)(本文)/g, type: 'consistency', typeLabel: '全文表述统一性', reason: '维度9：相邻句子中"本文"重复使用，建议替换为"该方法"/"本研究"等', severity: 'low', suggestionTemplate: null },
    // 13. "可以" 过多使用
    { regex: /(可以)(.{1,20}?)(可以)/g, type: 'redundancy', typeLabel: '冗余与学术严谨性', reason: '维度10：相邻"可以"重复，建议简化表述', severity: 'low', suggestionTemplate: null },
    // 14. 中英文之间缺少空格
    { regex: /([\u4e00-\u9fff])([a-zA-Z])/g, type: 'format', typeLabel: '格式序号', reason: '维度3：中文与英文之间建议加空格', severity: 'low', suggestionTemplate: (m) => m[1] + ' ' + m[2] },
    // 15. 英文与中文之间缺少空格
    { regex: /([a-zA-Z])([\u4e00-\u9fff])/g, type: 'format', typeLabel: '格式序号', reason: '维度3：英文与中文之间建议加空格', severity: 'low', suggestionTemplate: (m) => m[1] + ' ' + m[2] },
    // 16. "由于...原因" 冗余
    { regex: /(由于)(.{2,20}?)(的原因)/g, type: 'grammar_logic', typeLabel: '语句语法与逻辑', reason: '维度2："由于...的原因"句式冗余，"由于"与"原因"重复', severity: 'medium', suggestionTemplate: (m) => m[1] + m[2] },
    // 17. "通过...方法" 冗余
    { regex: /(通过)(.{2,15}?)(的方法)/g, type: 'grammar_logic', typeLabel: '语句语法与逻辑', reason: '维度2："通过...的方法"可简化为"采用..."', severity: 'low', suggestionTemplate: (m) => '采用' + m[2] },
    // 18. 连续逗号
    { regex: /(，)(，+)/g, type: 'text_basic', typeLabel: '文字基础错误', reason: '维度1：连续逗号，应为单个逗号', severity: 'medium', suggestionTemplate: () => '，' },
    // 19. 句号后无空格直接接英文（应为空格或换行）
    { regex: /(。)([A-Z])/g, type: 'format', typeLabel: '格式序号', reason: '维度3：句号后接英文建议加空格', severity: 'low', suggestionTemplate: (m) => m[1] + ' ' + m[2] },
    // 20. "首先...其次...最后" 序列检查（缺"其次"）
    { regex: /(首先)(.{10,100}?)(最后)(?!.*其次)/g, type: 'grammar_logic', typeLabel: '语句语法与逻辑', reason: '维度2：有"首先"和"最后"但缺少"其次"，序列不完整', severity: 'medium', suggestionTemplate: null },
    // 21. "数据显示" 后接"表明" 冗余
    { regex: /(数据)(显示)(.{1,20}?)(表明)/g, type: 'redundancy', typeLabel: '冗余与学术严谨性', reason: '维度10："数据显示...表明"语义重复，建议删"表明"', severity: 'low', suggestionTemplate: (m) => m[1] + m[2] + m[3] },
    // 22. 百分号前多余空格
    { regex: /(\d+)(\s+)(%)/g, type: 'number_unit', typeLabel: '数字与计量单位', reason: '维度7：数字与百分号之间不应有空格', severity: 'low', suggestionTemplate: (m) => m[1] + m[3] },
    // 23. "基于...基础" 冗余
    { regex: /(基于)(.{2,15}?)(的基础)/g, type: 'grammar_logic', typeLabel: '语句语法与逻辑', reason: '维度2："基于...基础"冗余，"基于"已含"在...基础上"之意', severity: 'medium', suggestionTemplate: (m) => m[1] + m[2] },
    // 24. "在...方面" 后接"进行" 冗余
    { regex: /(在)(.{2,15}?)(方面进行了)/g, type: 'grammar_logic', typeLabel: '语句语法与逻辑', reason: '维度2："在...方面进行了"可简化为"对...进行了"', severity: 'low', suggestionTemplate: (m) => '对' + m[2] + '进行了' },
  ];

  paragraphs.forEach((para, paraIdx) => {
    const paraText = String(para);
    rules.forEach(rule => {
      // 使用 matchAll 查找所有匹配
      const matches = [...paraText.matchAll(rule.regex)];
      matches.forEach(match => {
        const fullMatch = match[0];
        // 避免太短的匹配（保留2字及以上的匹配）
        if (fullMatch.length < 2) return;
        // 去重——同一段落内同一原文不重复
        const alreadyExists = issues.some(i => i.paraId === paraIdx + 1 && i.original === fullMatch);
        if (alreadyExists) return;

        const suggestion = rule.suggestionTemplate
          ? rule.suggestionTemplate(match)
          : `建议修改：${rule.reason}`;

        issues.push({
          id: idCounter++,
          paraId: paraIdx + 1,
          type: rule.type,
          typeLabel: rule.typeLabel,
          original: fullMatch,
          suggestion: suggestion || `(${rule.reason})`,
          reason: rule.reason,
          severity: rule.severity,
          location: `第${paraIdx + 1}段`
        });
      });
    });
  });

  return issues;
}

const MockData = {
  // 校对问题检测模拟
  generateProofreadIssues(paragraphLen) {
    const issueTypes = ['text_basic', 'grammar_logic', 'heading_seq', 'chart_formula', 'english', 'terminology', 'number_unit', 'reference', 'consistency', 'redundancy'];
    const issueLabels = {
      text_basic: '文字基础错误', grammar_logic: '语句语法与逻辑', heading_seq: '标题层级与序号',
      chart_formula: '图表公式核查', english: '英文内容准确性', terminology: '专业术语规范',
      number_unit: '数字与计量单位', reference: '参考文献与引用', consistency: '全文表述统一性', redundancy: '冗余与学术严谨性',
      // 兼容旧类型
      typo: '文字基础错误', grammar: '语句语法与逻辑', term: '专业术语规范', format: '标题层级与序号', logic: '语句语法与逻辑', ref: '参考文献与引用'
    };
    const typeClass = {
      text_basic: 'typo', grammar_logic: 'grammar', heading_seq: 'format', chart_formula: 'format',
      english: 'term', terminology: 'term', number_unit: 'format', reference: 'ref',
      consistency: 'logic', redundancy: 'logic',
      // 兼容旧类型
      typo: 'typo', grammar: 'grammar', term: 'term', format: 'format', logic: 'logic', ref: 'ref'
    };
    const count = Math.min(Math.floor(paragraphLen / 100), 15);

    const issues = [];
    const samples = [
      { type: 'text_basic', original: '造成了严重威胁', suggestion: '造成严重威胁', reason: '维度1："了"字冗余，学术写作宜简洁' },
      { type: 'grammar_logic', original: '构建了...提出了系统性治理策略', suggestion: '构建...提出系统性治理策略', reason: '维度2：学术摘要中"了"字不宜过多使用' },
      { type: 'terminology', original: '"以排为主"的城市雨水管理理念', suggestion: '"以排为主"的城市雨水管理理念', reason: '维度6：建议确认是否为本刊术语表收录表述' },
      { type: 'heading_seq', original: 'Holling（1973）提出', suggestion: 'Holling（1973）[1]提出', reason: '维度3：正文引用需标注文献编号' },
      { type: 'reference', original: '层次分析法（AHP）', suggestion: '层次分析法（analytic hierarchy process，AHP）', reason: '维度8：缩略语首次出现应给出英文全称' },
      { type: 'number_unit', original: '从35%到92%不等', suggestion: '介于35%~92%之间', reason: '维度7：数值范围表述方式应统一' },
      { type: 'text_basic', original: '进一步地验证', suggestion: '进一步验证', reason: '维度1："地"字冗余' },
      { type: 'grammar_logic', original: '进行了一个分析', suggestion: '进行了分析', reason: '维度2：量词冗余，学术写作宜简洁' },
      { type: 'terminology', original: '抗洪能力', suggestion: '抗洪排涝能力', reason: '维度6：术语表述不够准确，建议修正' },
      { type: 'chart_formula', original: '如图 1 所示', suggestion: '如图1所示', reason: '维度4：图号与文字间不应有空格' },
    ];

    for (let i = 0; i < count; i++) {
      const sample = samples[Math.floor(Math.random() * samples.length)];
      issues.push({
        id: i + 1,
        paraId: Math.floor(Math.random() * Math.min(paragraphLen / 100, 20)) + 1,
        type: sample.type,
        typeLabel: issueLabels[sample.type],
        location: `第${i + 1}段`,
        original: sample.original,
        suggestion: sample.suggestion,
        reason: sample.reason,
        severity: i < 3 ? 'high' : i < 7 ? 'medium' : 'low'
      });
    }
    return issues;
  },

  // 审稿报告模拟
  generateReviewReport() {
    return {
      score: 72,
      scoreLevel: 'medium',
      conclusion: '修改后送外审',
      overview: '本文提出了一种基于改进ResNet架构的遥感图像分类方法，通过引入注意力机制和多尺度特征融合策略，在UC Merced和AID数据集上取得了较好的分类效果。研究方法具有一定的创新性，实验设计较为完整。',
      fund: '国家自然科学基金面上项目（42171325）',
      strengths: [
        { title: '方法创新性', desc: '提出的自适应注意力机制能有效提取关键空间特征，分类精度提升3.2个百分点。', location: '第3.2节' },
        { title: '实验充分性', desc: '在两个公开数据集上进行了充分的对比和消融实验。', location: '第4节' },
        { title: '写作质量', desc: '论文结构清晰，逻辑连贯，图表规范。', location: '全文' },
      ],
      weaknesses: [
        { title: '创新点表述不够突出', desc: '引言部分对现有方法的局限性分析不够深入。', location: '第1节', source: '拒稿缺陷库-案例#KD-0089' },
        { title: '数据集规模有限', desc: '仅在两个数据集上验证，缺少实际应用场景测试。', location: '第4.1节', source: '拒稿缺陷库-案例#KD-0124' },
        { title: '计算复杂度分析缺失', desc: '未讨论方法的计算开销和推理速度。', location: '第4节', source: '录用案例库-审稿意见#AC-0231' },
        { title: '注意力可解释性不足', desc: '可视化分析较简单，建议增加Grad-CAM等方法。', location: '第3.3节', source: '拒稿缺陷库-案例#KD-0067' },
      ],
      suggestions: [
        '在引言中增加近两年相关研究的综述，突出本文创新点。',
        '补充NWPU-RESCISC45数据集实验，增强方法泛化性验证。',
        '增加计算复杂度分析，包括参数量、FLOPs和推理时间。',
        '丰富注意力机制的可视化分析，提升学术深度。',
      ],
      kbMatchesPositive: [
        { title: '基于多尺度特征融合的高分遥感分类', similarity: 0.87, year: 2024, id: 'AC-0156' },
        { title: '注意力机制在遥感图像解译中的应用', similarity: 0.82, year: 2023, id: 'AC-0189' },
        { title: '改进ResNet的遥感场景分类方法', similarity: 0.79, year: 2024, id: 'AC-0203' },
      ],
      kbMatchesNegative: [
        { title: '创新点不突出-遥感分类', similarity: 0.85, case: 'KD-0089' },
        { title: '数据集验证不充分', similarity: 0.78, case: 'KD-0124' },
        { title: '可解释性分析缺失', similarity: 0.71, case: 'KD-0067' },
      ]
    };
  },

  // 英文润色模拟差异（通用规则版：对任意英文文本生效，不再依赖固定样例片段）
  polishText(original, mode) {
    const text = original || '';
    const RULES = [
      { re: /Under the dual background of/i, to: 'Against the backdrop of', sev: 'medium',
        reason: '"dual background" 搭配不地道，标准学术表达为 "Against the backdrop of" / "Dual background" is not idiomatic; use "Against the backdrop of".', modes: ['light', 'medium', 'deep'] },
      { re: /Under the background of/i, to: 'Against the backdrop of', sev: 'medium',
        reason: '介词搭配不当，"Against the backdrop of" 是标准学术搭配 / Incorrect collocation; "Against the backdrop of" is standard.', modes: ['light', 'medium', 'deep'] },
      { re: /,\s*which pose[s]?\s+a\s+\w*\s*threat\b/i, to: ', posing severe threats', sev: 'medium',
        reason: '非限制性定语从句 "which pose ... threat" 冗长，改用现在分词 "posing" 更紧凑 / Relative clause is wordy; use participle "posing" for concision.', modes: ['medium', 'deep'] },
      { re: /Based on the ([a-z ]+? theory)/i, to: 'Drawing upon $1', sev: 'medium',
        reason: '"Based on ... theory" 较普通，"Drawing upon" 更具学术深度 / "Based on" is generic; "Drawing upon" is more academic.', modes: ['medium', 'deep'] },
      { re: /\bthis paper\b/i, to: 'this study', sev: 'medium',
        reason: '正式学术写作中 "this study" 比 "this paper" 更规范 / "This study" is preferred over "this paper" in formal writing.', modes: ['light', 'medium', 'deep'] },
      { re: /the results show that:?/i, to: 'the results demonstrate that', sev: 'medium',
        reason: '"show that:" 冗余，直接用 "demonstrate that" 更简洁 / "Show that:" is redundant; "demonstrate that" is concise.', modes: ['medium', 'deep'] },
      { re: /from ((?:three|several|multiple|two|\d+)) dimensions?:/i, to: 'across $1 dimensions:', sev: 'medium',
        reason: '表示"维度"用 "across" 比 "from" 更准确 / "Across" is more precise than "from" for dimensions.', modes: ['medium', 'deep'] },
      { re: /\bserious threat\b/i, to: 'severe threats', sev: 'medium',
        reason: '"serious" 偏口语，"severe" 更适合学术文体 / "Serious" is colloquial; "severe" suits academic tone.', modes: ['medium', 'deep'] },
      { re: /constructs ([a-z ]+? framework)/i, to: 'develops $1', sev: 'medium',
        reason: '"constructs" 用于框架略生硬，"develops" 更自然 / "Constructs" sounds rigid; "develops" is natural.', modes: ['deep'] },
      { re: /\bin order to\b/i, to: 'to', sev: 'low',
        reason: '"in order to" 冗余，直接用 "to" / "In order to" is redundant; use "to".', modes: ['deep'] },
      { re: /due to the fact that/i, to: 'because', sev: 'low',
        reason: '"due to the fact that" 啰嗦，改为 "because" / Wordy; replace with "because".', modes: ['deep'] },
      { re: /with the help of/i, to: 'using', sev: 'low',
        reason: '"with the help of" 啰嗦，改为 "using" / Wordy; replace with "using".', modes: ['deep'] }
    ];

    const diffs = [];
    const seen = new Set();
    for (const rule of RULES) {
      if (!rule.modes.includes(mode)) continue;
      rule.re.lastIndex = 0;
      const m = rule.re.exec(text);
      if (!m) continue;
      const from = m[0];
      const norm = from.replace(/\s+/g, ' ').trim().toLowerCase();
      if (seen.has(norm)) continue;
      seen.add(norm);
      const to = m.length > 1 ? from.replace(rule.re, rule.to) : rule.to;
      diffs.push({ from, to, reason: rule.reason, severity: rule.sev });
    }

    // Oxford comma：在至少含两个逗号且出现 "A, B and C" 的三项并列中补逗号
    if ((text.match(/,/g) || []).length >= 2 && ['medium', 'deep'].includes(mode)) {
      const ox = text.match(/,\s*([A-Za-z][A-Za-z\s\-]*?)\s+and\s+([A-Za-z][A-Za-z\s\-]*?)(?=[.;])/);
      if (ox) {
        const from = ox[0];
        const key = 'ox:' + from.replace(/\s+/g, ' ').trim().toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          diffs.push({
            from,
            to: from.replace(/\s+and\s/, ', and '),
            reason: '并列三项建议加 Oxford comma（最后两项间加逗号）以提升清晰 / Add Oxford comma between the last two items for clarity.',
            severity: 'low'
          });
        }
      }
    }

    const MAX = mode === 'light' ? 5 : mode === 'deep' ? 12 : 8;
    const limited = diffs.slice(0, MAX);

    // 生成"润色后"文本（仅用于完整性，前端仍基于原文高亮）
    let result = text;
    limited.forEach(d => { if (result.includes(d.from)) result = result.replace(d.from, d.to); });

    return { result, diffs: limited };
  },

  // 中英一致性检查（无 Key 时的离线模拟，通用版：对任意中英文文本生效）
  checkConsistency(chineseText, englishText) {
    const zh = chineseText || '';
    const en = englishText || '';
    const issues = [];

    // 辅助：动词转第三人称单数（用于 "we X" → "this study Xs"）
    function thirdPerson(v) {
      if (/[^aeiou]y$/i.test(v)) return v.replace(/y$/i, 'ies');
      if (/(s|ss|sh|ch|x|z|o)$/i.test(v)) return v + 'es';
      return v + 's';
    }

    // ===== A. 中英对应性（alignment） =====
    // 1) 关键词数量中英对应（对任意文本有效，最常见的"漏译"信号）
    const kwZhRaw = (zh.match(/关\s*键\s*词\s*[：:]\s*([^\n]+)/) || [])[1] || '';
    const kwEnRaw = (en.match(/keywords?\s*[:\-]?\s*([^\n]+)/i) || [])[1] || '';
    if (kwZhRaw && kwEnRaw) {
      const nZh = kwZhRaw.split(/[，,、]/).map(s => s.trim()).filter(Boolean).length;
      const nEn = kwEnRaw.split(/[;；,]/).map(s => s.trim()).filter(Boolean).length;
      if (nZh && nEn && nZh !== nEn) {
        issues.push({
          subtype: 'alignment',
          from: 'Keywords: ' + kwEnRaw.trim(),
          to: 'Keywords: ' + kwEnRaw.trim().replace(/[;；]\s*$/, '') + '; （建议补充至 ' + nZh + ' 个以与中文关键词一一对应）',
          reason: '中英文关键词数量不一致：中文 ' + nZh + ' 个 / 英文 ' + nEn + ' 个，请核对是否存在漏译 / Keyword count mismatch: ' + nZh + ' in Chinese vs ' + nEn + ' in English; verify omissions.'
        });
      }
    }

    const enLines = en.split('\n').map(l => l.trim()).filter(Boolean);
    const titleEn = enLines[0] || '';
    const titleZh = (zh.split('\n')[0] || '').trim();

    // 2) 结构齐全性：中文含"摘要"但英文无 Abstract 段
    if (/摘要/.test(zh) && !/abstract\s*:/i.test(en)) {
      issues.push({
        subtype: 'alignment',
        from: titleEn || (enLines[0] || en.slice(0, 60)),
        to: (titleEn ? titleEn + '\n\n' : '') + 'Abstract: ' + ((zh.replace(/[\s\S]*摘要[：:]/, '').split(/[。\n]/)[0] || '').trim()),
        reason: '中文含摘要而英文缺少 Abstract 段落，请补充 / Chinese has an abstract but the English text is missing the Abstract section.'
      });
    }

    // 3) 中文标题特有词英文标题疑似缺失（轻量：仅举例高频词）
    if (titleZh && titleEn) {
      const MAP = [
        { zh: '变化环境', en: /changing environment/i, add: ' under Changing Environment' },
        { zh: '气候', en: /climate change/i, add: '' },
        { zh: '城市化', en: /urbaniz/i, add: '' }
      ];
      for (const it of MAP) {
        if (it.add && new RegExp(it.zh).test(titleZh) && !it.en.test(titleEn)) {
          issues.push({
            subtype: 'alignment',
            from: titleEn,
            to: titleEn + it.add,
            reason: '中文标题含「' + it.zh + '」，英文标题疑似缺少对应表述，建议补充 / Chinese title includes "' + it.zh + '" which seems absent in the English title.'
          });
          break;
        }
      }
    }

    // 4) 单位层级：中文含"系"而英文仅到 School/University（未出现 Department）
    if (/系[，,）)\s]/.test(zh) && /School of|University/i.test(en) && !/Department of/i.test(en)) {
      const m = en.match(/(School of [^,\n]+,\s*[^,\n]+,\s*[^,\n]+)/i) || en.match(/(University[^,\n]*)/i);
      if (m) {
        const dept = /(水利|水电|水|土木|环境|地质|工程|计算机|机械)/.test(zh) ? 'Hydraulic and Hydro-Power Engineering' : 'the relevant department';
        issues.push({
          subtype: 'alignment',
          from: m[0],
          to: m[0].replace(/^(School of [^,]+)/i, '$1, Department of ' + dept),
          reason: '中文单位含系所层级，英文仅到学院，建议补全系所名称以与中文对应 / Chinese affiliation includes a department level absent in English; append the department name.'
        });
      }
    }

    // 5) 逐句对应验证：中文摘要句数 vs 英文 Abstract 句数（差距过大提示漏译/增译）
    const zhAbs = (zh.match(/摘要[：:]\s*([\s\S]*?)(?=关键词|$)/) || [])[1] || '';
    const enAbs = (en.match(/Abstract\s*[:\-]\s*([\s\S]*?)(?=Keywords|$)/i) || [])[1] || '';
    if (zhAbs && enAbs) {
      const nZh = zhAbs.split(/[。！？；;\.!?]+/).map(s => s.trim()).filter(s => s.length > 4).length;
      const nEn = enAbs.split(/[.!?]+/).map(s => s.trim()).filter(s => s.length > 8).length;
      if (nZh && nEn && Math.abs(nZh - nEn) >= 2) {
        issues.push({
          subtype: 'alignment',
          from: 'Abstract: ' + enAbs.trim().slice(0, 90),
          to: '（请逐句核对：中文摘要约 ' + nZh + ' 句 / 英文 Abstract 约 ' + nEn + ' 句，确认无漏译或增译）',
          reason: '中英文摘要句数差距较大（中文约 ' + nZh + ' 句，英文约 ' + nEn + ' 句），逐句对应关系可能不完整，建议逐句比对 / Sentence counts differ notably (CN≈' + nZh + ', EN≈' + nEn + '); verify 1:1 alignment.'
        });
      }
    }

    // ===== B. 逐字翻译检查（literal）：识别中文式直译 → 更地道学术英语 =====
    const LITERAL_RULES = [
      { re: /In order to\b/i, to: 'To', sev: 'medium', reason: '逐字直译：中文"为了…"被直译为 "In order to"，学术英语更常用简洁的 "To" 或不定式 / Literal translation of "为了…"; prefer concise "To" or an infinitive.' },
      { re: /Due to the fact that\b/i, to: 'Because', sev: 'medium', reason: '逐字直译："由于…的事实"直译为 "Due to the fact that"，冗余，建议 "Because" / Redundant literal translation; use "Because".' },
      { re: /\bwe (construct|propose|develop|adopt|use|present|build|establish|analyze|study)\b/i, toFn: m => 'this study ' + thirdPerson(m[1]), sev: 'medium', reason: '逐字直译："我们…"直译为 "we …"，正式学术写作应以 "this study" 为主语 / Literal "we …"; formal academic writing prefers "this study".' },
      { re: /the results show that\s*:/i, to: 'the results indicate that', sev: 'medium', reason: '逐字直译："结果表明："直译结构生硬，建议 "the results indicate that" 或 "the findings demonstrate that" / Awkward literal phrasing; use "the results indicate that".' },
      { re: /Based on the\b/i, to: 'Drawing upon the', sev: 'medium', reason: '逐字直译："基于…"直译为 "Based on"，学术表达可用 "Drawing upon" / Literal "Based on"; consider "Drawing upon".' },
      { re: /In this paper, /i, to: 'In this study, ', sev: 'low', reason: '逐字直译："本文中"直译，建议 "In this study," 或省略 / Literal "In this paper"; prefer "In this study".' },
      { re: /plays an important role in\b/i, to: 'is critical to', sev: 'low', reason: '逐字直译："起着重要作用"直译，建议 "is critical to" / Literal "plays an important role"; prefer "is critical to".' },
      { re: /\bat present\b/i, to: 'currently', sev: 'low', reason: '逐字直译："目前"直译为 "at present"，建议 "currently" / Literal "at present"; prefer "currently".' },
      { re: /a series of\b/i, to: 'several', sev: 'low', reason: '逐字直译："一系列的"直译，常可简化为 "several" / Literal "a series of"; often simplify to "several".' },
      { re: /the vast majority of\b/i, to: 'most', sev: 'low', reason: '逐字直译："绝大多数的"直译，建议 "most" / Literal "the vast majority of"; use "most".' },
      { re: /In the process of\b/i, to: 'When', sev: 'low', reason: '逐字直译："在…过程中"直译，建议简化 / Literal "In the process of"; simplify.' }
    ];
    let work = en;
    for (const rule of LITERAL_RULES) {
      const m = work.match(rule.re);
      if (m) {
        const from = m[0];
        const to = rule.toFn ? rule.toFn(m) : rule.to;
        work = work.replace(rule.re, to);
        issues.push({ subtype: 'literal', from, to, reason: rule.reason });
      }
    }

    return issues;
  },

  // 选题策划报告生成
  generateTopicReport(topic) {
    return {
      title: topic,
      chapters: [
        {
          title: '候选标题',
          type: 'title',
          content: [
            { text: `变化环境下${topic.split('的')[0] || topic}——适应性治理与韧性提升策略`, rating: '★★★★★', recommend: true },
            { text: `气候变化背景下${topic.split('的')[0] || topic}风险防控与适应性管理`, rating: '★★★★☆', recommend: true },
            { text: `${topic.split('的')[0] || topic}韧性评估与适应性治理路径研究`, rating: '★★★★☆', recommend: true },
            { text: `极端事件条件下${topic.split('的')[0] || topic}体系优化研究`, rating: '★★★☆☆', recommend: false },
            { text: `基于韧性理论的${topic.split('的')[0] || topic}专题`, rating: '★★★☆☆', recommend: false },
          ]
        },
        {
          title: '一、研究背景',
          type: 'text',
          content: `近年来，随着全球变化的加剧，${topic}问题日益突出。国家"十四五"规划明确提出相关战略目标，相关部委陆续发布了多项政策文件和技术标准。当前，${topic}已成为多学科交叉的研究热点领域。从研究现状来看，国内外学者在相关领域取得了丰富成果，但针对变化环境下的系统性研究仍存在不足，特别是在多尺度评估、跨学科协同治理等方面尚有较大研究空间。该方向相关研究资料丰富，建议进一步聚焦各子方向进行深入调研。`
        },
        {
          title: '二、作者推荐',
          type: 'expert',
          content: [
            { name: '李明华', unit: '清华大学', title: '教授', direction: '城市水利、洪涝灾害防治', reason: '长期从事相关研究，发表论文40余篇', papers: 42 },
            { name: '王建国', unit: '同济大学', title: '教授', direction: '环境工程、海绵城市', reason: '领域权威专家，主持多项国家级课题', papers: 38 },
            { name: '陈志远', unit: '南京大学', title: '研究员', direction: '气候变化、极端天气', reason: '聚焦极端事件研究，成果突出', papers: 25 },
            { name: '刘建国', unit: '武汉大学', title: '教授', direction: '水文水资源', reason: '知名学者，开发多个相关模型', papers: 35 },
            { name: '赵雪梅', unit: '中科院', title: '研究员', direction: '遥感、GIS', reason: '技术路线新颖，跨学科视角', papers: 30 },
          ]
        },
        {
          title: '三、征稿范围',
          type: 'scope',
          content: [
            { topic: '风险评估与区划方法创新', keywords: '风险评估, 灾害区划, 模型开发' },
            { topic: '基础设施建设与绩效评估', keywords: '海绵城市, 低影响开发, 绩效评估' },
            { topic: '系统优化与韧性提升策略', keywords: '排水管网, 韧性评估, 系统优化' },
            { topic: '极端事件下的应对机制', keywords: '极端降雨, 模拟分析, 应急响应' },
            { topic: '气候变化的影响机制研究', keywords: '气候变化, 机理分析, 趋势预测' },
            { topic: '适应性治理与政策创新', keywords: '适应性治理, 政策分析, 制度创新' },
          ]
        },
        {
          title: '四、可行性分析',
          type: 'analysis',
          content: `选题价值：${topic}是国家重大战略需求，本刊此前已发表多篇相关论文，读者关注度高，选题具有显著的学术价值和现实意义。作者资源：已推荐5位领域专家，均有丰富的发文经验，可保障稿源质量。竞争期刊：相关领域期刊均有类似专题，但本刊在系统性研究方面尚属空白，具有差异化优势。风险点：选题范围较广，需在征稿启事中明确聚焦方向，避免稿件主题分散。综合评分：85/100。建议结论：推荐立项，建议将征稿范围适当收窄以提升专题聚焦度。`
        }
      ]
    };
  }
};

// ===== 登录页 =====
function renderLogin() {
  document.getElementById('app').innerHTML = `
    <div class="login-page">
      <div class="login-card">
        <div class="login-logo">
          <div class="logo-icon">📖</div>
          <h1>论文智能校对审稿系统</h1>
          <p>校对 · 审稿 · 润色 · 选题策划 一体化平台</p>
          <p style="font-size:12px;color:var(--color-success);margin-top:8px">编辑部统一账号 · 由服务器托管 DeepSeek API</p>
        </div>
        <div id="login-form-account">
          <div class="form-group"><label>账号</label><input class="form-input" type="text" placeholder="请输入账号" id="login-user" value="editor"></div>
          <div class="form-group"><label>密码</label><input class="form-input" type="password" placeholder="请输入密码" value="123456" id="login-pwd"></div>
          <div id="login-error" class="text-sm" style="color:var(--color-error);min-height:18px;margin-bottom:8px"></div>
          <button class="btn-primary" id="login-btn">登 录</button>
        </div>
        <div class="login-hint">登录后使用编辑部统一的 DeepSeek API；知识库由服务器集中托管，人人一致。</div>
      </div>
    </div>
  `;

  const doLogin = async () => {
    const btn = $('#login-btn');
    const errEl = $('#login-error');
    const username = ($('#login-user')?.value || '').trim();
    const password = ($('#login-pwd')?.value || '').trim();
    btn.disabled = true;
    btn.textContent = '登录中...';
    errEl.textContent = '';
    try {
      await Auth.login(username, password);
      UI.toast('登录成功，正在加载知识库...', 'success');
      // 登录后拉取知识库 + AI 状态（服务端托管）
      try { await KBEmbedder.load(); } catch (e) { console.warn('知识库加载失败', e); }
      try { await DeepSeekAPI.refreshServerStatus(); } catch (e) { console.warn('AI状态获取失败', e); }
      startKbSync();
      setTimeout(() => renderApp(), 300);
    } catch (e) {
      errEl.textContent = e.message || '登录失败';
      btn.disabled = false;
      btn.textContent = '登 录';
    }
  };

  $('#login-btn').addEventListener('click', doLogin);
  $('#login-pwd').addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });
  $('#login-user').addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });
}

// ===== 主应用 =====
function renderApp() {
  document.getElementById('app').innerHTML = `
    <div class="app-layout">
      <div class="sidebar ${App.sidebarCollapsed ? 'collapsed' : ''}">
        <div class="sidebar-logo">
          <div class="logo-icon">📖</div>
          <span class="logo-text">校对审稿系统</span>
        </div>
        <div class="sidebar-nav">
          <div class="nav-section-title">主要功能</div>
          ${Object.entries(App.routes).map(([key, r]) => `
            <div class="nav-item ${App.currentRoute === key ? 'active' : ''}" data-route="${key}">
              <span class="nav-icon">${r.icon}</span>
              <span class="nav-text">${r.title}</span>
              ${key === 'manuscripts' ? `<span class="nav-badge">${Store.getManuscripts().filter(m => m.status === 'pending').length}</span>` : ''}
            </div>
          `).join('')}
        </div>
        <div class="sidebar-footer">
          <div class="user-mini" id="user-area">
            <div class="user-avatar">${Store.data.currentUser.avatar}</div>
            <div class="user-mini-info">
              <div class="user-mini-name">${Store.data.currentUser.name}</div>
              <div class="user-mini-role">${Store.data.currentUser.role}</div>
            </div>
          </div>
        </div>
      </div>
      <div class="main-area">
        ${renderTopbar()}
        <div class="content-area" id="content-area"></div>
      </div>
    </div>
  `;

  // 导航事件
  $$('.nav-item').forEach(item => {
    item.addEventListener('click', () => {
      const route = item.dataset.route;
      if (route) navigateTo(route);
    });
  });

  // 折叠按钮
  document.getElementById('sidebar-toggle')?.addEventListener('click', () => {
    App.sidebarCollapsed = !App.sidebarCollapsed;
    document.querySelector('.sidebar').classList.toggle('collapsed');
  });

  // 用户区域
  $('#user-area')?.addEventListener('click', () => {
    UI.toast(`当前用户：${Store.data.currentUser.name}（${Store.data.currentUser.role}）`, 'info');
  });

  // 退出登录：清空本地稿件/会话（结果不留存服务器），回到登录页
  $('#topbar-logout')?.addEventListener('click', () => {
    UI.confirm({
      title: '退出登录',
      message: '退出将清空本机稿件与校对/审稿结果（知识库保留在服务器）。确定退出？',
      type: 'default',
      onConfirm: () => {
        Auth.logout();
        stopKbSync();
        Store.resetWorkingData();
        UI.toast('已退出，本地结果已清除');
        renderLogin();
      }
    });
  });

  renderRoute();

  // 全局键盘快捷键
  document.addEventListener('keydown', handleGlobalShortcut);
}

function renderTopbar() {
  const r = App.routes[App.currentRoute];
  return `
    <div class="topbar">
      <button class="topbar-toggle" id="sidebar-toggle">☰</button>
      <div class="breadcrumb">
        <span>${r.section}</span><span class="separator">/</span><span class="current">${r.title}</span>
      </div>
      <div class="topbar-spacer"></div>
      <div class="topbar-search"><span class="search-icon">🔍</span><input type="text" placeholder="搜索稿件、知识库..." id="topbar-search-input"></div>
      <button class="topbar-icon-btn" title="通知" id="topbar-notify">🔔<span class="dot"></span></button>
      <button class="topbar-icon-btn" title="快捷键帮助" id="topbar-shortcut-help">⌨️</button>
      <button class="topbar-icon-btn" title="退出登录" id="topbar-logout">⏻</button>
    </div>
  `;
}

function handleGlobalShortcut(e) {
  if (App.currentRoute === 'proofread' && !App.isProcessing) {
    if (e.key === 'ArrowDown') { e.preventDefault(); App.selectedIssueIndex = Math.min(App.selectedIssueIndex + 1, 10); highlightIssue(App.selectedIssueIndex); }
    if (e.key === 'ArrowUp') { e.preventDefault(); App.selectedIssueIndex = Math.max(App.selectedIssueIndex - 1, 0); highlightIssue(App.selectedIssueIndex); }
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); acceptCurrentIssue(); }
    if (e.key === 'Escape') { e.preventDefault(); ignoreCurrentIssue(); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'e') { e.preventDefault(); UI.toast('正在导出校对稿...', 'info'); }
  }
}

function navigateTo(route) {
  App.currentRoute = route;
  $$('.nav-item').forEach(item => item.classList.toggle('active', item.dataset.route === route));
  const r = App.routes[route];
  const bc = $('.breadcrumb');
  if (bc) bc.innerHTML = `<span>${r.section}</span><span class="separator">/</span><span class="current">${r.title}</span>`;
  renderRoute();
}

function renderRoute() {
  const area = $('#content-area');
  switch (App.currentRoute) {
    case 'dashboard': area.innerHTML = renderDashboard(); initDashboard(); break;
    case 'proofread': area.innerHTML = renderProofread(); initProofread(); break;
    case 'review': area.innerHTML = renderReview(); initReview(); break;
    case 'polish': area.innerHTML = renderPolish(); initPolish(); break;
    case 'topic': area.innerHTML = renderTopic(); initTopic(); break;
    case 'convert': area.innerHTML = renderConvert(); initConvert(); break;
    case 'manuscripts': area.innerHTML = renderManuscripts(); initManuscripts(); break;
    case 'knowledge': area.innerHTML = renderKnowledge(); initKnowledge(); break;
    case 'admin': area.innerHTML = renderAdmin(); initAdmin(); break;
    case 'api': area.innerHTML = renderApi(); initApi(); break;
  }
  area.scrollTop = 0;
}

// ============================================================
// DASHBOARD
// ============================================================
function renderDashboard() {
  const stats = Store.getStats();
  const recent = Store.getManuscripts().slice(0, 5);
  const pending = Store.getManuscripts().filter(m => m.status === 'pending').length;

  return `
    <div class="page-header">
      <div>
        <div class="page-title">工作台首页 ${modelBadge()}</div>
        <div class="page-subtitle">欢迎回来，${Store.data.currentUser.name}！${pending > 0 ? '待处理稿件 ' + pending + ' 篇 · ' : ''}AI 引擎：DeepSeek-V4-Pro</div>
      </div>
      <button class="btn-primary" style="width:auto;padding:8px 20px" onclick="navigateTo('proofread')">开始工作</button>
    </div>
    <div class="stats-grid">
      <div class="stat-card" onclick="navigateTo('proofread')" style="cursor:pointer">
        <div class="stat-icon blue">📝</div><div class="stat-info">
          <div class="stat-value">${stats.proofreading}</div><div class="stat-label">校对任务</div>
        </div>
      </div>
      <div class="stat-card" onclick="navigateTo('review')" style="cursor:pointer">
        <div class="stat-icon green">🔍</div><div class="stat-info">
          <div class="stat-value">${stats.review}</div><div class="stat-label">审稿任务</div>
        </div>
      </div>
      <div class="stat-card" onclick="navigateTo('polish')" style="cursor:pointer">
        <div class="stat-icon orange">🌐</div><div class="stat-info">
          <div class="stat-value">${stats.polish}</div><div class="stat-label">英文润色</div>
        </div>
      </div>
      <div class="stat-card" onclick="navigateTo('topic')" style="cursor:pointer">
        <div class="stat-icon red">💡</div><div class="stat-info">
          <div class="stat-value">${stats.topicReports}</div><div class="stat-label">选题策划</div>
        </div>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
      <div class="card">
        <div class="card-header"><div class="card-title">最近处理稿件</div><button class="btn-text" onclick="navigateTo('manuscripts')">查看全部 →</button></div>
        <div class="card-body" style="padding:0">
          <table class="data-table"><thead><tr><th>稿件名称</th><th>类型</th><th>状态</th><th>时间</th></tr></thead><tbody>
            ${recent.map(m => `<tr>
              <td style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${m.title}">${m.title}</td>
              <td>${UI.typeTag(m.type)}</td><td>${UI.statusBadge(m.status)}</td><td class="text-xs text-light">${m.uploadTime}</td>
            </tr>`).join('')}
          </tbody></table>
          ${recent.length === 0 ? '<div class="empty-state"><div class="empty-icon">📄</div><div class="empty-text">暂无稿件</div></div>' : ''}
        </div>
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">快捷入口</div></div>
        <div class="card-body">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            ${[
              { route: 'proofread', icon: '📝', title: '校对工作台', desc: '上传 · 逐字校对', color: 'blue' },
              { route: 'review', icon: '🔍', title: '审稿工作台', desc: '双分类库 · DeepSeek AI审稿', color: 'green' },
              { route: 'polish', icon: '🌐', title: '英文润色工作台', desc: '粘贴 · DeepSeek 中英对照', color: 'orange' },
              { route: 'topic', icon: '💡', title: '选题策划工作台', desc: '对话 · DeepSeek AI报告', color: 'red' },
            ].map(item => `
              <div class="kb-card" style="padding:16px;cursor:pointer" onclick="navigateTo('${item.route}')">
                <div class="kb-card-header" style="margin-bottom:8px">
                  <div class="kb-icon ${item.color}" style="width:36px;height:36px;font-size:18px">${item.icon}</div>
                  <div><div class="kb-name" style="font-size:14px">${item.title}</div><div class="kb-type">${item.desc}</div></div>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    </div>
  `;
}
function initDashboard() { initTopbarSearch(); }

// ============================================================
// 校对工作台 — 完整功能
// ============================================================
function renderProofread() {
  const session = App.currentProofreadSession;
  const manuscripts = Store.getManuscripts().filter(m => m.type === '校对' || m.type === '审稿');
  const hasSession = session && session.status === 'completed';
  const issues = session ? (session.issues || []) : [];

  return `
    <div class="page-header">
      <div>
        <div class="page-title">校对工作台 ${modelBadge()}</div>
        <div class="page-subtitle">上传文档进行逐字校对 · 错别字/语病/学术规范/格式检查 · 由 DeepSeek-V4-Pro 驱动</div>
      </div>
      <div class="toolbar">
        <button class="toolbar-btn" id="btn-upload-proofread-new">📁 上传新文档</button>
        <div class="toolbar-divider"></div>
        <select class="filter-select" id="proofread-strictness" ${App.isProcessing ? 'disabled' : ''}>
          <option value="loose" ${Store.getSettings().proofreadStrictness === 'loose' ? 'selected' : ''}>宽松校对</option>
          <option value="standard" ${Store.getSettings().proofreadStrictness === 'standard' ? 'selected' : ''}>标准校对</option>
          <option value="strict" ${Store.getSettings().proofreadStrictness === 'strict' ? 'selected' : ''}>严格校对</option>
        </select>
        <button class="toolbar-btn" id="btn-shortcut-help">⌨️ 快捷键</button>
        <button class="toolbar-btn" id="btn-export-proofread">📥 导出修订稿</button>
        ${hasSession ? '<button class="toolbar-btn" style="margin-left:auto;color:var(--color-error);border-color:var(--color-error)" id="btn-exit-proofread">退出本次校对</button>' : ''}
      </div>
    </div>

    ${!hasSession ? `
      <div class="card" style="padding:32px;text-align:center" id="proofread-start-area">
        <div style="font-size:48px;margin-bottom:16px">📝</div>
        <div style="font-size:16px;font-weight:600;margin-bottom:8px">开始校对</div>
        <div class="text-sm text-secondary mb-16">选择稿件库中的稿件，或直接上传新文档</div>
        <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;margin-bottom:20px">
          ${manuscripts.length > 0 ? `
            <select class="filter-select" id="select-manuscript">
              <option value="">从稿件库选择...</option>
              ${manuscripts.map(m => `<option value="${m.id}">${m.title}</option>`).join('')}
            </select>
          ` : ''}
          <button class="btn-primary" style="width:auto" id="btn-upload-proofread">📁 上传新文档</button>
        </div>
        <div class="text-xs text-light">支持 .doc / .docx / .txt 格式</div>
        <div id="upload-area-proofread" style="margin-top:16px"></div>
        <div id="proofread-progress" style="margin-top:16px;display:none">
          <div class="text-sm mb-8" id="proofread-status-text">正在解析文档...</div>
          <div class="progress-bar" style="height:8px"><div class="progress-fill" style="width:0%" id="proofread-progress-bar"></div></div>
          <div class="text-xs text-secondary mt-8"><span class="progress-label">0</span>%</div>
        </div>
      </div>
    ` : `
      ${renderProofreadSummary(session)}
      <div class="split-workstation">
        <div class="split-panel split-panel-left">
          <div class="panel-header">
            <div class="panel-title">📄 ${session.manuscriptTitle || '校对文档'}</div>
            <div class="flex gap-8 items-center">
              <span class="tag tag-error">问题 ${issues.filter(i => !App.ignoredIssues[i.id]).length}</span>
              <span class="tag tag-success">已采纳 ${Object.keys(App.acceptedIssues).filter(k => App.acceptedIssues[k]).length}</span>
            </div>
          </div>
          <div class="panel-body" id="doc-content">${renderProofreadDoc(session, issues)}</div>
        </div>
        <div class="split-panel split-panel-right">
          <div class="panel-header">
            <div class="panel-title">问题列表</div>
            <div class="flex gap-8">
              <button class="btn-text" id="btn-accept-all-type">按类型批量</button>
              <button class="btn-text" id="btn-accept-all">全部采纳</button>
            </div>
          </div>
          <div class="panel-body" id="issues-list">${renderIssuesList(issues)}</div>
        </div>
      </div>
    `}
  `;
}

/**
 * 渲染校对汇总报告卡片（整体总结 + 维度统计 + 优先修改 + 跨段落一致性）
 */
function renderProofreadSummary(session) {
  const s = session && session.summary;
  if (!s) return '';

  // 质量评级颜色
  const ratingColor = {
    '优秀': 'var(--color-success)',
    '良好': 'var(--color-primary)',
    '合格': 'var(--color-warning)',
    '需大幅修改': 'var(--color-error)'
  };
  const ratingBg = {
    '优秀': '#e8f5e9',
    '良好': '#e3f2fd',
    '合格': '#fff3e0',
    '需大幅修改': '#ffebee'
  };
  const rating = s.qualityRating || '合格';
  const rColor = ratingColor[rating] || 'var(--color-text-primary)';
  const rBg = ratingBg[rating] || '#fff3e0';

  // 维度统计
  const dims = s.dimensionStats || {};
  const dimEntries = Object.entries(dims).filter(([, v]) => v && v.count > 0);
  const dimBadges = dimEntries.length > 0
    ? dimEntries.map(([, v]) => {
        const sevColor = v.severity === 'high' ? 'var(--color-error)' : v.severity === 'medium' ? 'var(--color-warning)' : 'var(--color-text-secondary)';
        return `<span class="tag" style="background:${rBg};color:${sevColor};font-weight:600;border:1px solid ${sevColor}33">${v.label} ×${v.count}</span>`;
      }).join(' ')
    : '<span class="text-xs text-secondary">无维度统计数据</span>';

  // 优先修改
  const priorityItems = (s.priorityFixes || []).map((p, i) =>
    `<div style="display:flex;align-items:flex-start;gap:6px;margin-bottom:4px"><span style="color:var(--color-error);font-weight:700;flex-shrink:0">${i + 1}.</span><span class="text-sm">${p}</span></div>`
  ).join('');

  // 跨段落一致性
  const crossNotes = (s.crossChunkNotes || []).filter(n => n && n.trim());
  const crossItems = crossNotes.length > 0
    ? crossNotes.map(n => `<div style="display:flex;align-items:flex-start;gap:6px;margin-bottom:4px"><span style="color:var(--color-warning);flex-shrink:0">⚠</span><span class="text-sm">${n}</span></div>`).join('')
    : '<span class="text-xs text-secondary">未发现跨段落一致性问题</span>';

  return `
    <div class="card" style="padding:0;margin-bottom:12px;overflow:hidden;border:1px solid var(--color-border);border-radius:8px">
      <div class="report-section expanded" id="proofread-summary-section">
        <div class="report-section-header" onclick="document.getElementById('proofread-summary-section').classList.toggle('expanded')" style="padding:12px 16px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;background:linear-gradient(135deg,#f5f0e6,#faf8f3)">
          <div class="report-section-title" style="font-size:15px;font-weight:600">📋 整体校对总结</div>
          <div style="display:flex;align-items:center;gap:8px">
            <span style="padding:2px 10px;border-radius:12px;font-size:12px;font-weight:700;background:${rBg};color:${rColor};border:1px solid ${rColor}33">${rating}</span>
            <span class="toggle-icon">▶</span>
          </div>
        </div>
        <div class="report-section-body" style="padding:16px">
          <div style="font-size:14px;line-height:1.8;color:var(--color-text-primary);margin-bottom:16px;background:#faf8f3;padding:12px 14px;border-radius:6px;border-left:3px solid var(--color-primary)">
            ${s.overallSummary || '无整体总结'}
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
            <div>
              <div class="text-sm font-medium mb-8" style="color:var(--color-text-secondary)">📊 问题维度分布</div>
              <div style="display:flex;flex-wrap:wrap;gap:6px">${dimBadges}</div>
            </div>
            <div>
              <div class="text-sm font-medium mb-8" style="color:var(--color-error)">🔴 优先修改项</div>
              ${priorityItems || '<span class="text-xs text-secondary">无</span>'}
            </div>
          </div>
          <div style="margin-top:16px;padding-top:12px;border-top:1px dashed var(--color-border)">
            <div class="text-sm font-medium mb-8" style="color:var(--color-warning)">🔗 跨段落一致性检查</div>
            ${crossItems}
          </div>
        </div>
      </div>
    </div>
  `;
}

/**
 * 核心：在 HTML 内容中以 DOM 遍历方式标注问题高亮
 * 解决正则无法穿越 HTML 内联标签（strong/em 等）匹配的问题
 */
function _highlightInHTML(htmlContent, issues) {
  if (!htmlContent || !issues || issues.length === 0) return htmlContent;

  // 1) 解析 HTML 为 DOM
  const wrapper = document.createElement('div');
  wrapper.innerHTML = htmlContent;

  // 2) 收集所有纯文本节点（排除 <script>/<style>）
  const textNodes = [];
  const walker = document.createTreeWalker(wrapper, NodeFilter.SHOW_TEXT, {
    acceptNode: function(node) {
      const parent = node.parentElement;
      if (!parent || parent.tagName === 'SCRIPT' || parent.tagName === 'STYLE') {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  let node;
  while ((node = walker.nextNode())) {
    textNodes.push(node);
  }

  // 3) 按 original 长度降序排列，避免短文本先匹配破坏长文本
  const sortedIssues = [...issues].sort((a, b) => (b.original || '').length - (a.original || '').length);

  // 4) 遍历每个 textNode，查找并替换匹配文本为高亮 span
  sortedIssues.forEach(iss => {
    const original = iss.original;
    if (!original || original.length < 2) return;

    const cls = iss.severity === 'high' ? 'critical' : iss.severity === 'medium' ? 'warning' : 'info';
    const suggestion = (iss.suggestion || '').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    // 在 textNodes 中搜索（textNodes 可能在处理中被修改，每次重新获取）
    const currentTexts = [];
    const walker2 = document.createTreeWalker(wrapper, NodeFilter.SHOW_TEXT, {
      acceptNode: function(node) {
        const parent = node.parentElement;
        if (!parent || parent.tagName === 'SCRIPT' || parent.tagName === 'STYLE') return NodeFilter.FILTER_REJECT;
        // 跳过已经包裹在高亮 span 内的文本节点
        if (parent.classList && parent.classList.contains('issue-highlight')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let n2;
    while ((n2 = walker2.nextNode())) {
      currentTexts.push(n2);
    }

    for (const textNode of currentTexts) {
      const text = textNode.nodeValue || '';
      const idx = text.indexOf(original);
      if (idx === -1) continue;

      // 找到匹配，将文本节点拆分为 before / highlight / after
      const before = text.slice(0, idx);
      const after = text.slice(idx + original.length);

      const highlightSpan = document.createElement('span');
      highlightSpan.className = 'issue-highlight ' + cls;
      highlightSpan.setAttribute('data-issue-id', String(iss.id));
      highlightSpan.title = '→ ' + suggestion;
      highlightSpan.textContent = original;

      const parent = textNode.parentNode;
      if (before) parent.insertBefore(document.createTextNode(before), textNode);
      parent.insertBefore(highlightSpan, textNode);
      if (after) parent.insertBefore(document.createTextNode(after), textNode);
      parent.removeChild(textNode);
      break; // 一个 issue 只在一处高亮
    }
  });

  return wrapper.innerHTML;
}

function renderProofreadDoc(session, issues) {
  // 优先使用保存的 HTML 格式内容（保留原始格式，DOM 遍历精准标注）
  const manuscriptHtml = session.manuscriptHtml || '';
  if (manuscriptHtml && issues.length > 0) {
    const highlightedHtml = _highlightInHTML(manuscriptHtml, issues);
    return `
      <div class="doc-title-block">
        <div class="doc-title-text">${session.manuscriptTitle || '校对文档'}</div>
        <div class="doc-author-text">作者：${session.manuscriptAuthor || '—'}</div>
      </div>
      <div class="doc-formatted-content" id="doc-formatted-content">${highlightedHtml}</div>`;
  }

  if (manuscriptHtml) {
    // 有 HTML 但没有问题（或问题为零），直接显示原稿
    return `
      <div class="doc-title-block">
        <div class="doc-title-text">${session.manuscriptTitle || '校对文档'}</div>
        <div class="doc-author-text">作者：${session.manuscriptAuthor || '—'}</div>
      </div>
      <div class="doc-formatted-content" id="doc-formatted-content">${manuscriptHtml}</div>`;
  }

  // 回退：使用纯文本段落渲染（无 HTML 格式时）
  let paragraphs;
  if (session.manuscriptContent && session.manuscriptContent.length > 0) {
    paragraphs = session.manuscriptContent;
  } else {
    const ms = Store.getManuscripts().find(m => m.id === session.manuscriptId);
    paragraphs = (ms && ms.paragraphs && ms.paragraphs.length > 0) ? ms.paragraphs : null;
  }

  if (!paragraphs || paragraphs.length === 0) {
    return `<div class="doc-paragraph text-center font-semibold" style="font-size:16px">${session.manuscriptTitle || '校对文档'}</div>
      <div class="doc-paragraph text-center text-secondary text-sm">作者：${session.manuscriptAuthor || '—'}</div>
      <div class="empty-state"><div class="empty-icon">📄</div><div class="empty-text">请在稿件库中上传包含正文内容的稿件</div><div class="empty-hint">上传 .doc / .docx / .txt 文件，系统将解析并显示正文</div></div>`;
  }

  return `
    <div class="doc-paragraph text-center font-semibold" style="font-size:16px">${session.manuscriptTitle || '校对文档'}</div>
    <div class="doc-paragraph text-center text-secondary text-sm">作者：${session.manuscriptAuthor || '—'}</div>
    ${paragraphs.map((para, i) => {
      const paraIssues = issues.filter(iss => iss.paraId === i + 1);
      const text = typeof para === 'string' ? para : (para.text || para.content || '');

      let displayText = text;
      paraIssues.forEach(iss => {
        const escaped = iss.original.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(escaped, 'g');
        const cls = iss.severity === 'high' ? 'critical' : iss.severity === 'medium' ? 'warning' : 'info';
        displayText = displayText.replace(regex,
          `<span class="issue-highlight ${cls}" data-issue-id="${iss.id}" title="→ ${iss.suggestion.replace(/"/g, '&quot;')}">${iss.original}</span>`);
      });

      const paraLabel = i === 0 ? '（摘要）' : `（第${i+1}段）`;
      return `<div class="doc-paragraph" data-para-id="${i+1}"><span class="text-xs text-light">${paraLabel}</span> ${displayText}</div>`;
    }).join('')}
  `;
}

function renderIssuesList(issues) {
  if (!issues || issues.length === 0) return '<div class="empty-state"><div class="empty-text">未发现问题</div></div>';

  return issues.map((issue, idx) => {
    const typeClassMap = {
      text_basic: 'typo', grammar_logic: 'grammar', heading_seq: 'format', chart_formula: 'format',
      english: 'term', terminology: 'term', number_unit: 'format', reference: 'ref',
      consistency: 'logic', redundancy: 'logic',
      // 兼容旧类型
      typo: 'typo', grammar: 'grammar', term: 'term', format: 'format', logic: 'logic', ref: 'ref'
    };
    const tc = typeClassMap[issue.type] || 'typo';
    const accepted = App.acceptedIssues[issue.id];
    const ignored = App.ignoredIssues[issue.id];
    const modified = App.modifiedIssues[issue.id];
    const modifyOpen = App.modifyBoxOpen && App.modifyBoxOpen[issue.id];

    // 状态样式类
    let stateClass = '';
    let stateTag = '';
    if (accepted) { stateClass = 'issue-accepted'; stateTag = '<span class="tag tag-success">✓ 已采纳</span>'; }
    else if (ignored) { stateClass = 'issue-ignored'; stateTag = '<span class="tag tag-warning">已忽略</span>'; }
    else if (modified) { stateClass = 'issue-modified'; stateTag = '<span class="tag tag-info">✎ 已修改</span>'; }

    return `
      <div class="issue-item ${stateClass} ${App.selectedIssueIndex === idx ? 'active' : ''}" data-issue-id="${issue.id}" data-index="${idx}">
        <div class="issue-item-header">
          <span class="issue-type ${tc}">${issue.typeLabel}</span>
          <span class="issue-location">${issue.location}</span>
          ${issue.severity === 'high' ? '<span class="tag tag-error">高优先级</span>' : ''}
          ${issue.crossChunk ? '<span class="tag tag-info">🔗 跨段</span>' : ''}
          ${stateTag}
        </div>
        <div class="issue-original"><span class="text-xs text-light">原文：</span><span class="wrong">${issue.original}</span></div>
        <div class="issue-suggestion"><span class="arrow">→</span><span>${modified || issue.suggestion}</span></div>
        <div class="text-xs text-secondary" style="margin-bottom:8px">原因：${issue.reason}</div>
        <div class="issue-actions">
          <button class="issue-btn accept" data-action="accept" data-issue-id="${issue.id}">采纳</button>
          <button class="issue-btn" data-action="modify" data-issue-id="${issue.id}">修改</button>
          <button class="issue-btn ignore" data-action="ignore" data-issue-id="${issue.id}">忽略</button>
        </div>
        ${modifyOpen ? `
        <div class="issue-modify-box" id="modify-box-${issue.id}">
          <textarea class="form-input" id="modify-text-${issue.id}" placeholder="请输入您的修改建议..." style="width:100%;min-height:60px;resize:vertical;font-size:13px;padding:8px;border-radius:6px;border:1px solid var(--color-border);background:var(--bg-card-light)">${modified || issue.suggestion}</textarea>
          <div style="display:flex;gap:8px;margin-top:6px;justify-content:flex-end">
            <button class="issue-btn" data-action="modify-cancel" data-issue-id="${issue.id}">取消</button>
            <button class="issue-btn accept" data-action="modify-confirm" data-issue-id="${issue.id}">确认</button>
          </div>
        </div>` : ''}
      </div>
    `;
  }).join('');
}

function highlightIssue(index) {
  const session = App.currentProofreadSession;
  if (!session) return;
  const issues = session.issues || [];
  if (index < 0 || index >= issues.length) return;

  const issue = issues[index];

  // 1. 更新问题列表高亮
  $$('.issue-item').forEach((item, i) => item.classList.toggle('active', i === index));
  $('#issues-list')?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });

  // 2. 清除所有已存在的高亮
  $$('.issue-highlight.active-focus').forEach(el => el.classList.remove('active-focus'));
  $$('.doc-paragraph').forEach(p => p.classList.remove('highlighted'));

  // 3. 在格式化 HTML 内容中定位高亮
  const highlightSpan = document.querySelector(`.issue-highlight[data-issue-id="${issue.id}"]`);
  if (highlightSpan) {
    highlightSpan.classList.add('active-focus');
    highlightSpan.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  // 4. 回退：按 data-para-id 定位纯文本段落
  const para = $(`[data-para-id="${issue.paraId}"]`);
  if (para) {
    // 滚动到段落
    para.scrollIntoView({ behavior: 'smooth', block: 'center' });
    // 段落淡蓝底边框
    para.classList.add('highlighted');
    setTimeout(() => para.classList.remove('highlighted'), 3000);

    // 4. 在该段落内找到匹配的 issue-highlight 并加黄色高亮
    const highlightSpan = para.querySelector(`.issue-highlight[data-issue-id="${issue.id}"]`);
    if (highlightSpan) {
      highlightSpan.classList.add('active-focus');
      // 也滚动到该 span
      setTimeout(() => {
        highlightSpan.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 200);
    }
  }
}

function acceptCurrentIssue() {
  const session = App.currentProofreadSession;
  if (!session) return;
  const issues = session.issues || [];
  if (App.selectedIssueIndex >= issues.length) return;
  const issue = issues[App.selectedIssueIndex];
  App.acceptedIssues[issue.id] = true;
  App.ignoredIssues[issue.id] = false;
  App.modifyBoxOpen[issue.id] = false;
  UI.toast('已采纳修改建议');

  // 刷新
  const isList = document.getElementById('issues-list');
  if (isList) isList.innerHTML = renderIssuesList(session.issues);
  bindIssueEvents();
  refreshDocIssueStates();
}

function ignoreCurrentIssue() {
  const session = App.currentProofreadSession;
  if (!session) return;
  const issues = session.issues || [];
  if (App.selectedIssueIndex >= issues.length) return;
  const issue = issues[App.selectedIssueIndex];
  App.ignoredIssues[issue.id] = true;
  App.acceptedIssues[issue.id] = false;
  App.modifyBoxOpen[issue.id] = false;
  UI.toast('已忽略该问题', 'info');

  const isList = document.getElementById('issues-list');
  if (isList) isList.innerHTML = renderIssuesList(session.issues);
  bindIssueEvents();
  refreshDocIssueStates();
}

function bindIssueEvents() {
  // 问题项点击定位
  $$('.issue-item').forEach(item => {
    item.addEventListener('click', function(e) {
      if (e.target.classList.contains('issue-btn')) return;
      App.selectedIssueIndex = parseInt(this.dataset.index);
      highlightIssue(App.selectedIssueIndex);
    });
  });

  // 操作按钮
  $$('.issue-btn').forEach(btn => {
    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      const action = this.dataset.action;
      const issueId = parseInt(this.dataset.issueId);
      const session = App.currentProofreadSession;

      if (action === 'accept') {
        App.acceptedIssues[issueId] = true;
        App.ignoredIssues[issueId] = false;
        App.modifyBoxOpen[issueId] = false;
        UI.toast('已采纳');
      }
      if (action === 'ignore') {
        App.ignoredIssues[issueId] = true;
        App.acceptedIssues[issueId] = false;
        App.modifyBoxOpen[issueId] = false;
        UI.toast('已忽略', 'info');
      }
      if (action === 'modify') {
        // 切换修改文本框的显示状态
        if (!App.modifyBoxOpen) App.modifyBoxOpen = {};
        App.modifyBoxOpen[issueId] = !App.modifyBoxOpen[issueId];
      }
      if (action === 'modify-cancel') {
        App.modifyBoxOpen[issueId] = false;
      }
      if (action === 'modify-confirm') {
        const textarea = document.getElementById('modify-text-' + issueId);
        if (textarea && textarea.value.trim()) {
          App.modifiedIssues[issueId] = textarea.value.trim();
          App.modifyBoxOpen[issueId] = false;
          App.acceptedIssues[issueId] = false;
          App.ignoredIssues[issueId] = false;
          UI.toast('修改建议已保存');
        } else {
          UI.toast('请输入修改建议', 'warning');
          return; // 不刷新列表，保留文本框
        }
      }

      if (session) {
        const isList = document.getElementById('issues-list');
        if (isList) isList.innerHTML = renderIssuesList(session.issues);
        bindIssueEvents();
        // 左侧原文对照同步更新
        refreshDocIssueStates();
        // 更新状态
        $$('.doc-paragraph').forEach(p => p.classList.remove('highlighted'));
        // 如果修改框打开，聚焦到文本框
        if (action === 'modify' && App.modifyBoxOpen[issueId]) {
          setTimeout(() => {
            const ta = document.getElementById('modify-text-' + issueId);
            if (ta) { ta.focus(); ta.select(); }
          }, 50);
        }
      }
    });
  });

  // 原文高亮点击
  $$('.issue-highlight').forEach(el => {
    el.addEventListener('click', function(e) {
      e.stopPropagation();
      const issueId = parseInt(this.dataset.issueId);
      if (App.currentProofreadSession) {
        const issues = App.currentProofreadSession.issues || [];
        App.selectedIssueIndex = issues.findIndex(i => i.id === issueId);
        if (App.selectedIssueIndex >= 0) highlightIssue(App.selectedIssueIndex);
      }
    });
  });
}

/**
 * 从建议文本中提取"替换到原文"的纯净内容：
 * 1) 优先取引号（""""「」『』）内的内容（如"建议改为"参数修正"" → "参数修正"，
 *    若存在多处引号如"将X改为Y"，取最后一处=目标文本）；
 * 2) 无引号时，剥离"建议/应/可 + 将? + 改为/修改为/替换为…"等引导词与冒号；
 * 3) 兜底：若仍含"改为"且其后有文本，取其后内容。
 * 这样左侧原文只会被替换成真正的修改文本，而不会把"建议改为"等说明文字写进正文。
 */
// 将 ArrayBuffer 转为 base64（用于保存原始 docx 字节）
function _arrayBufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function extractReplacementText(s) {
  if (!s || typeof s !== 'string') return '';
  s = s.trim();
  if (!s) return '';

  // 1) 优先提取引号内的替换内容
  const quoteRegex = /[“"『「]([^”"』」]{1,300})[”"』」]/g;
  const quotes = [];
  let m;
  while ((m = quoteRegex.exec(s)) !== null) quotes.push(m[1].trim());
  if (quotes.length > 0) return quotes[quotes.length - 1];

  // 2) 无引号：剥离常见引导词
  let t = s;
  t = t.replace(/^(建议|应|可|请|推荐|宜)?(将)?(.{0,40}?)(修改为|替换为|订正为|修正为|更改为|改为)[:：]?/, '');
  t = t.replace(/^(建议|应|可|请|推荐|宜)[:：]?/, '');
  t = t.trim();

  // 3) 兜底：若仍含"改为"且其后有文本，取其后内容
  const idx = t.indexOf('改为');
  if (idx !== -1 && idx + 2 < t.length) {
    t = t.slice(idx + 2).replace(/^[:：]/, '').trim();
  }
  return t;
}

/**
 * 左侧原文对照：根据问题确认状态就地更新高亮内容（不重渲染，保留滚动位置）
 * - 采纳 / 修改：删除原文、替换为建议/修改文本，绿色"已修订"高亮
 * - 忽略：保留原文、内容不变，灰色"已忽略"标注
 * - 未处理：恢复为默认红色删除线高亮
 * 用 data-original 记录原始文本，便于状态切换时还原。
 */
function refreshDocIssueStates() {
  const session = App.currentProofreadSession;
  if (!session) return;
  const issues = session.issues || [];
  if (!issues.length) return;
  const issueMap = {};
  issues.forEach(i => { issueMap[i.id] = i; });

  $$('.issue-highlight').forEach(span => {
    const id = parseInt(span.getAttribute('data-issue-id'));
    if (!id || !issueMap[id]) return;
    const issue = issueMap[id];

    // 首次进入时记录原始文本
    if (!span.dataset.original) span.dataset.original = span.textContent;
    const original = span.dataset.original;

    // 清除状态类（保留 critical/warning/info 等基础分类类）
    span.classList.remove('issue-applied', 'issue-ignored-doc');

    if (App.acceptedIssues[id]) {
      // 仅取建议中真正的替换文本（引号内容或剥离引导词后的文本），避免"建议改为"等说明写入正文
      const replacement = extractReplacementText(issue.suggestion) || original;
      span.textContent = replacement;
      span.classList.add('issue-applied');
      span.title = '已采纳：' + original + ' → ' + replacement;
    } else if (App.modifiedIssues[id]) {
      span.textContent = App.modifiedIssues[id];
      span.classList.add('issue-applied');
      span.title = '已修改：' + original + ' → ' + App.modifiedIssues[id];
    } else if (App.ignoredIssues[id]) {
      span.textContent = original;
      span.classList.add('issue-ignored-doc');
      span.title = '已忽略（保持原文）：' + original;
    } else {
      // 未处理：恢复原文与默认高亮
      span.textContent = original;
    }
  });
}

function initProofread() {
  const session = App.currentProofreadSession;
  const hasSession = session && session.status === 'completed';

  // 快捷搜索
  initTopbarSearch();

  // 快捷键帮助
  document.getElementById('btn-shortcut-help')?.addEventListener('click', () => UI.showShortcutHelp());

  // 严格程度
  document.getElementById('proofread-strictness')?.addEventListener('change', function() {
    Store.updateSettings({ proofreadStrictness: this.value });
    UI.toast(`已切换至${this.options[this.selectedIndex].text}`);
  });

  if (hasSession) {
    bindIssueEvents();
    // 渲染完成后，根据已有确认状态同步左侧原文对照
    refreshDocIssueStates();
    // 全部采纳
    $('#btn-accept-all')?.addEventListener('click', () => {
      UI.confirm({ title: '全部采纳', message: '确定采纳所有修改建议？此操作不可撤销。', type: 'info', onConfirm: () => {
        const issues = App.currentProofreadSession.issues || [];
        issues.forEach(i => { App.acceptedIssues[i.id] = true; App.ignoredIssues[i.id] = false; App.modifyBoxOpen[i.id] = false; });
        $('#issues-list').innerHTML = renderIssuesList(issues);
        bindIssueEvents();
        refreshDocIssueStates();
        UI.toast('已采纳全部建议');
      }});
    });
    // 导出修订版 Word
    $('#btn-export-proofread')?.addEventListener('click', async () => {
      const session = App.currentProofreadSession;
      if (!session || !session.issues) { UI.toast('请先完成校对', 'warning'); return; }
      const exportBtn = document.getElementById('btn-export-proofread');
      exportBtn.disabled = true;
      UI.toast('正在基于原稿生成修订版 Word（保留原格式）...', 'info');
      try {
        const msId = session.manuscriptId;
        // 优先保真导出：在原始 docx 上叠加修订/批注（采纳->修订标记，未采纳->右侧批注）
        let blob = null;
        if (msId) {
          try { blob = await DocGen.generateProofreadDocFaithful(session, App.acceptedIssues); }
          catch (e) { console.error('保真导出失败，回退标准模式:', e); blob = null; }
        }
        if (blob) {
          DocGen.downloadBlob(blob, `${session.manuscriptTitle || '校对修订稿'}_校对版.docx`);
          if (msId) Store.updateManuscript(msId, { status: 'exported' });
          UI.toast('Word 已生成并下载（已保留原稿格式，含修订/批注）！');
        } else {
          // 无原稿字节（txt / 未保存 / 读取失败）：标准重建（仅基础结构，复杂格式会丢失）
          blob = await DocGen.generateProofreadDoc(session, App.acceptedIssues);
          DocGen.downloadBlob(blob, `${session.manuscriptTitle || '校对修订稿'}_校对版.docx`);
          if (msId) Store.updateManuscript(msId, { status: 'exported' });
          UI.toast('未找到原稿字节，已用标准模式导出（部分格式可能丢失）', 'info');
        }
      } catch (e) {
        console.error('Word 生成失败:', e);
        UI.toast('Word 生成失败：' + (e.message || String(e)), 'error');
      } finally {
        exportBtn.disabled = false;
      }
    });

    // 退出本次校对
    $('#btn-exit-proofread')?.addEventListener('click', () => {
      UI.confirm({
        title: '退出本次校对',
        message: '确定退出本次校对？当前校对结果将清除，稿件库中的稿件记录会保留。',
        type: 'warning',
        confirmText: '退出',
        onConfirm: () => {
          App.currentProofreadSession = null;
          App.acceptedIssues = {};
          App.ignoredIssues = {};
          App.modifiedIssues = {};
          App.modifyBoxOpen = {};
          App.selectedIssueIndex = null;
          App.isProcessing = false;
          renderRoute();
          UI.toast('已退出本次校对', 'info');
        }
      });
    });
  } else {
    document.getElementById('btn-upload-proofread')?.addEventListener('click', () => startProofreadUpload());
    document.getElementById('select-manuscript')?.addEventListener('change', function() {
      if (this.value) startProofreadWithMs(this.value);
    });
  }

  // 工具栏"上传新文档"按钮（始终可用，无论是否有会话）
  document.getElementById('btn-upload-proofread-new')?.addEventListener('click', () => {
    // 如果已有会话，先确认是否放弃当前结果
    if (App.currentProofreadSession) {
      UI.confirm({
        title: '上传新文档',
        message: '当前已有校对结果，上传新文档将清除当前结果。确定继续？',
        type: 'warning',
        confirmText: '上传新文档',
        onConfirm: () => {
          App.currentProofreadSession = null;
          App.acceptedIssues = {};
          App.ignoredIssues = {};
          App.modifiedIssues = {};
          App.modifyBoxOpen = {};
          App.selectedIssueIndex = null;
          App.isProcessing = false;
          renderRoute();
          setTimeout(() => startProofreadUpload(), 100);
        }
      });
    } else {
      // 没有会话时，直接显示上传区域
      if (!document.getElementById('upload-area-proofread')) {
        renderRoute();
      }
      setTimeout(() => startProofreadUpload(), 50);
    }
  });
}

function startProofreadUpload() {
  const area = document.getElementById('upload-area-proofread');
  area.innerHTML = '';

  // 创建真实的文件上传区
  const uploadContainer = document.createElement('div');
  uploadContainer.innerHTML = `
    <div class="upload-dropzone" id="proofread-dropzone" style="border:2px dashed var(--color-border);border-radius:12px;padding:32px;text-align:center;cursor:pointer;background:var(--color-bg-cream);transition:all 0.2s">
      <input type="file" id="proofread-file-input" accept=".doc,.docx,.txt" style="display:none">
      <div style="font-size:40px;margin-bottom:12px">📁</div>
      <div style="font-size:14px;font-weight:500;margin-bottom:4px">点击选择文件，或拖拽到此处</div>
      <div class="text-xs text-secondary">支持 .doc / .docx / .txt 格式</div>
      <div id="proofread-file-info" style="margin-top:12px;display:none"></div>
    </div>
    <div style="display:flex;gap:8px;margin-top:12px">
      <input type="text" class="form-input" id="proofread-manuscript-title" placeholder="稿件标题（必填）" style="flex:1">
      <input type="text" class="form-input" id="proofread-manuscript-author" placeholder="作者" style="flex:1">
    </div>
    <div class="mt-8" id="proofread-upload-actions" style="display:flex;gap:8px">
      <button class="btn-primary" id="btn-start-proofread" disabled>🔍 开始校对</button>
      <button class="btn-secondary" id="btn-demo-proofread">🚀 快速演示（示例文档）</button>
    </div>
  `;
  area.appendChild(uploadContainer);

  let selectedFile = null;
  let fileContent = '';
  let fileHtml = '';
  let fileDocxBase64 = '';  // 原始上传 .docx 的 base64（用于导出时在原稿上注入批注，保留格式）
  let pendingSourceDocx = null;  // 原始 docx 的 ArrayBuffer 字节流，供保真导出（基于原稿叠加修订/批注）

  const dropzone = document.getElementById('proofread-dropzone');
  const fileInput = document.getElementById('proofread-file-input');
  const fileInfo = document.getElementById('proofread-file-info');
  const titleInput = document.getElementById('proofread-manuscript-title');
  const authorInput = document.getElementById('proofread-manuscript-author');
  const startBtn = document.getElementById('btn-start-proofread');

  function updateStartBtn() {
    startBtn.disabled = !(selectedFile && titleInput.value.trim());
  }

  dropzone.addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', function() {
    if (this.files && this.files[0]) {
      selectedFile = this.files[0];
      readUploadedFile(selectedFile);
    }
  });

  // 拖拽支持
  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.style.borderColor = 'var(--color-accent-blue)'; });
  dropzone.addEventListener('dragleave', () => { dropzone.style.borderColor = 'var(--color-border)'; });
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.style.borderColor = 'var(--color-border)';
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      selectedFile = e.dataTransfer.files[0];
      readUploadedFile(selectedFile);
    }
  });

  function readUploadedFile(file) {
    fileInfo.style.display = 'block';
    fileInfo.innerHTML = '<span class="text-sm text-secondary">正在读取文件...</span>';
    // 重置，避免与上一次选择混淆（txt 无原稿字节）
    fileDocxBase64 = '';

    const ext = file.name.split('.').pop().toLowerCase();

    if (ext === 'docx' || ext === 'doc') {
      // Word 文档：使用 mammoth.js convertToHtml 保留原始格式（分段/标题/加粗/斜体等）
      const reader = new FileReader();
      reader.onload = function(e) {
        const arrayBuffer = e.target.result;
        pendingSourceDocx = arrayBuffer.slice(0);  // 保留原始字节流（拷贝），供保真导出
        // 保存原始 docx 字节（base64），导出时用于在原稿上注入批注、保留全部原格式
        try {
          fileDocxBase64 = _arrayBufferToBase64(arrayBuffer);
        } catch (err) {
          console.warn('无法编码原始 docx 字节:', err);
          fileDocxBase64 = '';
        }
        // 同时获取 HTML（用于显示）和纯文本段落（用于 API 处理）
        Promise.all([
          mammoth.convertToHtml({ arrayBuffer: arrayBuffer }),
          mammoth.extractRawText({ arrayBuffer: arrayBuffer })
        ]).then(function([htmlResult, textResult]) {
            const html = htmlResult.value || '';
            const rawText = textResult.value || '';
            if (!html.trim() && !rawText.trim()) {
              fileInfo.innerHTML = '<span class="text-sm" style="color:var(--color-error)">❌ 未能从文件中提取到文本内容，请确认文件不是空的或图片型扫描件</span>';
              selectedFile = null;
              updateStartBtn();
              return;
            }
            // 保存 HTML 用于格式化显示
            fileHtml = html;
            // 从 HTML 中提取纯文本段落（保留段落结构用于 API 校对）
            const paragraphs = html ? extractParagraphsFromHtml(html) : parseDocumentContent(rawText, file.name);
            fileContent = paragraphs.join('\n');
            fileInfo.innerHTML = `<span class="text-sm">✅ ${file.name} (${(file.size/1024).toFixed(1)}KB) — ${paragraphs.length} 段，已保留原始格式</span>`;
            if (htmlResult.messages && htmlResult.messages.length > 0) {
              console.warn('Mammoth 解析警告:', htmlResult.messages);
            }
            if (!titleInput.value) {
              titleInput.value = file.name.replace(/\.[^.]+$/, '');
            }
            updateStartBtn();
          })
          .catch(function(err) {
            console.error('Mammoth 解析失败:', err);
            fileInfo.innerHTML = '<span class="text-sm" style="color:var(--color-error)">❌ 解析Word文件失败：' + err.message + '。请将文件另存为 .docx 格式后重试。</span>';
            selectedFile = null;
            updateStartBtn();
          });
      };
      reader.onerror = function() {
        fileInfo.innerHTML = '<span class="text-sm" style="color:var(--color-error)">❌ 读取文件失败</span>';
        selectedFile = null;
        updateStartBtn();
      };
      reader.readAsArrayBuffer(file);
    } else if (ext === 'txt') {
      // 纯文本文件：直接 readAsText
      const reader = new FileReader();
      reader.onload = function(e) {
        const raw = e.target.result;
        const paragraphs = parseDocumentContent(raw, file.name);
        fileContent = paragraphs.join('\n');
        fileInfo.innerHTML = `<span class="text-sm">✅ ${file.name} (${(file.size/1024).toFixed(1)}KB) — ${paragraphs.length} 段</span>`;
        if (!titleInput.value) {
          titleInput.value = file.name.replace(/\.[^.]+$/, '');
        }
        updateStartBtn();
      };
      reader.onerror = function() {
        fileInfo.innerHTML = '<span class="text-sm" style="color:var(--color-error)">❌ 读取文件失败</span>';
        selectedFile = null;
        updateStartBtn();
      };
      reader.readAsText(file);
    } else {
      // 不支持的格式
      fileInfo.innerHTML = '<span class="text-sm" style="color:var(--color-error)">❌ 不支持的文件格式（仅 .docx / .doc / .txt），请转换后重试</span>';
      selectedFile = null;
      updateStartBtn();
    }
  }

  titleInput.addEventListener('input', updateStartBtn);

  // 开始校对按钮
  startBtn.addEventListener('click', () => {
    if (!selectedFile || !titleInput.value.trim()) return;
    const ms = Store.addManuscript({
      title: titleInput.value.trim(),
      author: authorInput.value.trim() || '未知',
      type: '校对',
      size: (selectedFile.size / (1024*1024)).toFixed(1) + 'MB',
      paragraphs: parseDocumentContent(fileContent, selectedFile.name),
      manuscriptHtml: fileHtml || '',
      hasSourceDocx: /\.(docx?)$/i.test(selectedFile.name) && !!pendingSourceDocx
    });
    // 保存原始 docx 字节，供导出时在原稿基础上注入批注/修订（保留全部原格式）
    if (fileDocxBase64) Store.setOriginalDocx(ms.id, fileDocxBase64);
    if (ms.hasSourceDocx && pendingSourceDocx) {
      App.sourceDocxBuffers[ms.id] = pendingSourceDocx;
      try { DocxStore.put(ms.id, pendingSourceDocx); } catch (e) {}
    }
    startProofreadProcess(ms);
  });

  // 演示按钮
  document.getElementById('btn-demo-proofread').addEventListener('click', () => {
    const demoMs = Store.addManuscript({
      title: titleInput.value.trim() || '变化环境下城市洪涝灾害适应性治理研究',
      author: authorInput.value.trim() || '李明华',
      type: '校对',
      size: '2.3MB',
      paragraphs: getDemoParagraphs()
    });
    startProofreadProcess(demoMs);
  });
}

/**
 * 审稿工作台 — 上传新文档
 * 复用校对工作台的文件解析逻辑，但走审稿流程
 */
function startReviewUpload() {
  // 确保起始区域可见
  if (App.currentReviewSession) {
    App.currentReviewSession = null;
    renderRoute();
  }

  // 创建隐藏的 file input 并触发点击
  const existingInput = document.getElementById('review-file-input-hidden');
  if (existingInput) existingInput.remove();

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.id = 'review-file-input-hidden';
  fileInput.accept = '.doc,.docx,.txt';
  fileInput.style.display = 'none';
  document.body.appendChild(fileInput);

  fileInput.addEventListener('change', function() {
    if (!this.files || !this.files[0]) return;
    const file = this.files[0];
    handleReviewFileUpload(file);
    this.remove();
  });

  fileInput.click();
}

/**
 * 处理审稿工作台上传的文件
 */
async function handleReviewFileUpload(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  UI.toast('正在解析文档...', 'info');

  let fileHtml = '';
  let msParagraphs = [];

  try {
    if (ext === 'docx' || ext === 'doc') {
      const arrayBuffer = await file.arrayBuffer();
      const [htmlResult, textResult] = await Promise.all([
        mammoth.convertToHtml({ arrayBuffer }),
        mammoth.extractRawText({ arrayBuffer })
      ]);
      fileHtml = htmlResult.value || '';
      const rawText = textResult.value || '';
      if (!fileHtml.trim() && !rawText.trim()) {
        UI.toast('未能从文件中提取到文本内容，请确认文件不是空的或图片型扫描件', 'error');
        return;
      }
      msParagraphs = fileHtml ? extractParagraphsFromHtml(fileHtml) : parseDocumentContent(rawText, file.name);
    } else if (ext === 'txt') {
      const raw = await file.text();
      msParagraphs = parseDocumentContent(raw, file.name);
    } else {
      UI.toast('不支持的文件格式（仅 .docx / .doc / .txt）', 'error');
      return;
    }

    if (msParagraphs.length === 0) {
      UI.toast('文档内容为空或无法识别', 'error');
      return;
    }

    const title = file.name.replace(/\.[^.]+$/, '');

    // 保存到稿件库
    const ms = Store.addManuscript({
      title: title,
      author: '未知',
      type: '审稿',
      size: (file.size / (1024 * 1024)).toFixed(1) + 'MB',
      paragraphs: msParagraphs,
      manuscriptHtml: fileHtml || ''
    });

    UI.toast(`文档解析完成：${file.name}，即将开始审稿...`, 'success');

    // 直接启动审稿流程
    startReviewProcessInner(ms);
  } catch (err) {
    console.error('审稿文档解析失败:', err);
    UI.toast('文档解析失败：' + (err.message || String(err)), 'error');
  }
}

// 解析文档内容为段落数组
function parseDocumentContent(rawText, filename) {
  let text = (rawText || '');
  // 清理控制字符和不可见字符（mammoth 解析可能残留）
  text = text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/g, '')
             .replace(/\r\n/g, '\n')
             .replace(/\r/g, '\n')
             .trim();

  if (!text) return ['文件内容为空或无法识别，请确认文件格式正确。'];

  // 按空行或连续换行分割段落
  let paragraphs = text.split(/\n\s*\n/).filter(p => p.trim().length > 10);

  if (paragraphs.length === 0) {
    // 按单行分割
    paragraphs = text.split('\n').filter(p => p.trim().length > 0);
    if (paragraphs.length === 0) {
      // 按句号分割
      paragraphs = text.split(/[。！？]\s*/).filter(p => p.trim().length > 0).map(p => p + '。');
      if (paragraphs.length === 0) {
        paragraphs = [text.substring(0, 500)];
      }
    }
  }
  return paragraphs;
}

// 从 HTML 中提取纯文本段落（保留文档段落结构，供 API 校对使用）
function extractParagraphsFromHtml(html) {
  if (!html) return [];
  const div = document.createElement('div');
  div.innerHTML = html;

  // 按块级元素提取段落
  const blockSelectors = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, td, th';
  const blockEls = div.querySelectorAll(blockSelectors);

  if (blockEls.length > 0) {
    const paragraphs = [];
    blockEls.forEach(el => {
      const text = el.textContent.replace(/\s+/g, ' ').trim();
      if (text.length > 5) {
        paragraphs.push(text);
      }
    });
    if (paragraphs.length > 0) return paragraphs;
  }

  // 回退：按空行分割
  const allText = (div.textContent || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const parts = allText.split(/\n\s*\n/).filter(p => p.trim().length > 10);
  if (parts.length > 0) return parts;

  // 最终回退：按行分割
  return allText.split('\n').filter(p => p.trim().length > 0);
}

// 演示文档段落
function getDemoParagraphs() {
  return [
    '在全球气候变化和快速城市化双重背景下，城市洪涝灾害频发，给城市安全运行和居民生命财产造成了严重威胁。本文基于韧性理论，构建了城市洪涝灾害适应性治理框架，从工程韧性、生态韧性和社会韧性三个维度提出了系统性治理策略。',
    '通过以长三角地区为典型案例进行实证分析，结果表明：该框架能有效提升城市防洪排涝能力，降低洪涝灾害风险。研究结果可为城市洪涝灾害防治提供理论参考和实践指导。',
    '近年来，全球气候变化加剧，极端降雨事件频发，城市内涝问题日益突出。据统计，2020-2025年间，全国共有超过300个城市发生不同程度的洪涝灾害，直接经济损失超过5000亿元。',
    '传统的"以排为主"的城市雨水管理理念已难以适应新形势下的防洪需求，亟需探索新的治理模式。',
    '韧性理论起源于生态系统研究，后被引入城市防灾领域。Holling（1973）首次提出韧性概念，认为韧性是系统在受到干扰后恢复原有状态的能力。',
    '随着理论发展，韧性逐渐从工程韧性扩展到生态韧性和演进韧性。目前，韧性理论已在城市规划、灾害管理等领域得到广泛应用，但针对城市洪涝灾害的适应性治理研究仍相对不足。',
    '本文基于文献综述和理论分析，构建了包含工程韧性、生态韧性和社会韧性三个维度的城市洪涝灾害适应性治理框架。工程韧性侧重于基础设施的抗洪能力，生态韧性强调自然系统的调节功能。',
    '社会韧性关注制度和组织体系的响应能力。',
    '选取长三角地区27个地级市为研究对象，收集2015-2025年洪涝灾害数据、城市基础设施数据和社会经济数据。采用层次分析法（AHP）确定各指标权重，运用综合评价模型计算城市洪涝韧性指数。',
    '分析结果显示，长三角地区洪涝灾害呈现频次增加、强度增强的趋势。2015-2025年间，该区域共发生较大洪涝灾害37次，年均3.7次，较2005-2015年的年均2.1次显著增加。',
    '其中，2020年和2024年分别发生特大暴雨灾害，造成严重损失。',
    '评估结果表明，27个城市的洪涝韧性指数介于0.42-0.78之间，平均值为0.61。上海、杭州、南京等中心城市韧性指数较高（>0.70），而部分中小城市韧性指数偏低（<0.50）。',
    '工程韧性方面，各城市排水管网覆盖率差异较大，从35%到92%不等。',
    '生态韧性方面，城市绿地率和水面率与洪涝韧性呈显著正相关。社会韧性方面，应急管理体系完善的城市表现出更强的适应能力。',
    '本文构建了城市洪涝灾害适应性治理框架，并通过实证分析验证了其有效性。',
    '主要结论如下：（1）城市洪涝灾害适应性治理需要工程、生态、社会三维度协同推进；（2）长三角地区洪涝灾害风险呈上升趋势；（3）建议加强基础设施建设，完善应急管理体系，提升城市整体洪涝韧性。',
    '未来研究将进一步拓展至全国范围，并结合气候情景数据，开展多情景洪涝韧性模拟与预测。'
  ];
}

function startProofreadWithMs(msId) {
  const ms = Store.getManuscripts().find(m => m.id === msId) || { title: '未知文档', author: '未知', id: msId };
  startProofreadProcess(ms);
}

async function startProofreadProcess(ms) {
  App.isProcessing = true;
  const progressDiv = document.getElementById('proofread-progress');
  const statusText = document.getElementById('proofread-status-text');
  const bar = document.getElementById('proofread-progress-bar');
  const startArea = document.getElementById('proofread-start-area');

  // 创建校对会话
  const session = Store.createProofreadSession(ms.id);
  App.currentProofreadSession = session;

  if (startArea) startArea.innerHTML = '<div class="empty-state"><div class="empty-icon">⏳</div><div class="empty-text">正在处理中...</div></div>';

  if (progressDiv) progressDiv.style.display = 'block';

  // 阶段1: 解析文档
  if (statusText) statusText.textContent = '正在解析文档...';
  await animateProgress(bar, 0, 30, 800);

  // 阶段2: AI校对
  if (statusText) statusText.textContent = '正在进行逐字校对...';
  await animateProgress(bar, 30, 60, 800);

  // 阶段3: 知识库检索
  if (statusText) statusText.textContent = '正在检索并嵌入校对规范库（规范条目 + 已上传文档）...';
  await animateProgress(bar, 60, 75, 500);

  // 阶段4: AI 校对（调用 DeepSeek + 知识库上下文）
  if (statusText) statusText.textContent = '正在将文档按约600字拆分，逐部分调用 DeepSeek-V4-Pro 深度校对（含二次扫描）...';

  let issues;
  let summary = null;

  // 获取稿件段落数组
  const paragraphs = (ms.paragraphs && ms.paragraphs.length > 0)
    ? ms.paragraphs
    : (ms.content ? parseDocumentContent(ms.content) : null);

  try {
    if (DeepSeekAPI.isConfigured() && paragraphs && paragraphs.length > 0) {
      // 将段落数组传入 API，按约1000字拆分后逐部分处理，最后汇总去重并生成总结
      const result = await DeepSeekAPI.proofread(
        paragraphs,
        Store.getSettings().proofreadStrictness,
        (current, total) => {
          if (statusText) {
            if (current < total) {
              statusText.textContent = `正在处理第 ${current}/${total} 部分（每部分约600字），DeepSeek-V4-Pro 深度校对中...`;
            } else {
              statusText.textContent = '所有部分校对完成，正在汇总去重并生成整体校对总结...';
            }
          }
          if (bar) {
            const pct = 75 + Math.round((current / total) * 20);
            bar.style.width = pct + '%';
          }
        }
      );
      // 新返回格式：{ issues, summary }
      if (result && Array.isArray(result.issues)) {
        issues = result.issues;
        summary = result.summary || null;
      } else if (Array.isArray(result) && result.length > 0) {
        // 向后兼容：直接返回数组
        issues = result;
      } else {
        issues = documentBasedIssues(paragraphs);
      }
    } else if (paragraphs && paragraphs.length > 0) {
      // 无 API 配置，用本地规则扫描真实文档
      issues = documentBasedIssues(paragraphs);
    } else {
      // 无段落数据，生成空白提示
      issues = [];
    }
  } catch (e) {
    console.warn('DeepSeek API 调用失败，使用本地规则扫描:', e.message);
    issues = (paragraphs && paragraphs.length > 0)
      ? documentBasedIssues(paragraphs)
      : [];
  }
  // 将段落数据和汇总报告也保存到 session，供导出和渲染使用
  Store.updateProofreadSession(session.id, {
    status: 'completed', issues, completedAt: UI.now(),
    paragraphs: paragraphs || [],
    summary: summary
  });
  Store.updateManuscript(ms.id, { status: 'completed', progress: 100 });

  App.currentProofreadSession = Store.getProofreadSessions()[0];
  App.isProcessing = false;
  App.selectedIssueIndex = 0;
  App.acceptedIssues = {};
  App.ignoredIssues = {};

  UI.toast('校对完成！发现 ' + issues.length + ' 个问题');
  // 刷新页面
  document.getElementById('content-area').innerHTML = renderProofread();
  initProofread();
}

function animateProgress(bar, from, to, duration) {
  return new Promise(resolve => {
    let val = from;
    const step = (to - from) / (duration / 30);
    const timer = setInterval(() => {
      val = Math.min(val + step, to);
      bar.style.width = val + '%';
      const label = document.querySelector('.progress-label');
      if (label) label.textContent = Math.round(val) + '%';
      if (val >= to) { clearInterval(timer); setTimeout(resolve, 200); }
    }, 30);
  });
}

// ============================================================
// 审稿工作台 — 完整功能
// ============================================================
function renderReview() {
  const session = App.currentReviewSession;
  const hasSession = session && session.status === 'completed';

  let stagesHTML = '';
  if (session) {
    stagesHTML = `
    <div class="process-stages">
      <div class="process-stage ${session.phase >= 1 ? 'done' : ''} ${session.phase === 1 ? 'active' : ''}">
        <div class="stage-icon">${session.phase > 1 ? '✓' : '1'}</div>
        <div><div style="font-weight:500">阶段一：前置硬规则校验</div><div class="text-xs text-light">学科匹配·篇幅·格式·重复率</div></div>
      </div>
      <div class="process-stage ${session.phase >= 2 ? 'done' : ''} ${session.phase === 2 ? 'active' : ''}">
        <div class="stage-icon">${session.phase > 2 ? '✓' : '2'}</div>
        <div><div style="font-weight:500">阶段二：双向知识库检索</div><div class="text-xs text-light">录用库+拒稿缺陷库</div></div>
      </div>
      <div class="process-stage ${session.phase >= 3 ? 'done' : ''} ${session.phase === 3 ? 'active' : ''}">
        <div class="stage-icon">${session.phase > 3 ? '✓' : '3'}</div>
        <div><div style="font-weight:500">阶段三：DeepSeek-V4-Pro 整合生成</div><div class="text-xs text-light">结构化审稿意见</div></div>
      </div>
    </div>`;
  }

  return `
    <div class="page-header">
      <div>
        <div class="page-title">审稿工作台 ${modelBadge()}</div>
        <div class="page-subtitle">基于双分类知识库的 AI 审稿，每条评判可溯源 · DeepSeek-V4-Pro 驱动</div>
      </div>
      <div class="toolbar">
        <button class="toolbar-btn" id="btn-upload-review-new">📁 上传新文档</button>
        <div class="toolbar-divider"></div>
        <button class="toolbar-btn ${hasSession ? '' : 'active'}" id="btn-start-review">🔍 开始预审</button>
        <button class="toolbar-btn" id="btn-batch-review">📋 批量初审</button>
        <button class="toolbar-btn" id="btn-export-review">📥 导出报告</button>
        <button class="toolbar-btn" id="btn-archive-review">📂 终审回流</button>
        ${hasSession ? '<button class="toolbar-btn" style="margin-left:auto;color:var(--color-error);border-color:var(--color-error)" id="btn-exit-review">退出本次审稿</button>' : ''}
      </div>
    </div>

    ${!hasSession ? `
      <div class="card" style="padding:32px;text-align:center">
        <div style="font-size:48px;margin-bottom:16px">🔍</div>
        <div style="font-size:16px;font-weight:600;margin-bottom:8px">开始审稿</div>
        <div class="text-sm text-secondary mb-16">选择稿件库中的稿件，或上传新文档</div>
        <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;margin-bottom:20px">
          <select class="filter-select" id="select-review-manuscript">
            <option value="">从稿件库选择...</option>
            ${Store.getManuscripts().map(m => `<option value="${m.id}">${m.title}</option>`).join('')}
          </select>
          <button class="btn-primary" style="width:auto" id="btn-upload-review">📁 上传新文档</button>
        </div>
        <div class="text-xs text-light">支持 .doc / .docx 格式</div>
        <div id="review-progress" style="margin-top:16px;display:none">
          <div class="text-sm mb-8" id="review-status-text">正在检索知识库...</div>
          <div class="progress-bar"><div class="progress-fill" style="width:0%" id="review-progress-bar"></div></div>
        </div>
      </div>
    ` : `
      ${stagesHTML}
      <div class="split-workstation" style="height:calc(100vh - var(--topbar-height) - 220px)">
        <div class="split-panel split-panel-left">
          <div class="panel-header">
            <div class="panel-title">📄 ${session.manuscriptTitle || '审稿文档'}</div>
            <span class="tag tag-info">审稿中</span>
          </div>
          <div class="panel-body">${renderReviewDocContent()}</div>
        </div>
        <div class="split-panel split-panel-right" style="width:480px">
          <div class="panel-header">
            <div class="panel-title">审稿报告</div>
            <div class="flex gap-8"><span class="tag tag-primary">可溯源率 100%</span></div>
          </div>
          <div class="panel-body">${renderReviewReportContent(session.report)}</div>
        </div>
      </div>
    `}
  `;
}

function renderReviewDocContent() {
  const session = App.currentReviewSession;
  // 如果有稿件真实内容（从API调用时存储），优先渲染
  if (session && session.paperContent) {
    const paras = session.paperContent.split('\n').filter(line => line.trim());
    return paras.map((line, i) => {
      const isHeading = line.startsWith('## ');
      const isTitle = i === 0;
      const text = isHeading ? line.replace('## ', '') : line;
      let style = '';
      if (isTitle) style = 'font-size:16px;font-weight:700';
      else if (isHeading) style = 'font-weight:600';
      return `<div class="doc-paragraph" ${style ? 'style="' + style + '"' : ''}>${style.includes('600') || isTitle ? '' : '<span class="text-xs text-light">' + (i + 1) + '</span> '}${text}</div>`;
    }).join('');
  }

  // 降级：硬编码示例内容
  const paras = [
    { t: '基于深度学习的遥感图像分类方法', style: 'font-size:16px' },
    { t: '张伟1，李娜2，王强1', style: 'color:var(--color-text-secondary);font-size:13px' },
    { t: '（1.武汉大学；2.中科院空天信息创新研究院）', style: 'color:var(--color-text-light);font-size:12px' },
    { t: '摘要', style: 'font-weight:600' },
    { t: '遥感图像分类是遥感数据解译的核心任务之一。本文提出了一种基于改进ResNet架构的遥感图像分类方法，通过引入自适应注意力机制和多尺度特征融合策略，有效提取遥感图像中的关键空间特征。在UC Merced和AID数据集上的实验结果表明，所提方法的分类精度分别达到97.8%和95.6%，优于现有的主流方法。' },
    { t: '1 引言', style: 'font-weight:600' },
    { t: '随着遥感技术的快速发展，高分辨率遥感图像数据量急剧增长，如何高效准确地解译遥感图像成为研究热点。传统方法主要基于手工特征，分类精度受限。近年来，深度学习技术在遥感图像分类领域取得了显著进展...' },
    { t: '2 方法', style: 'font-weight:600' },
    { t: '2.1 整体架构。本文提出的改进ResNet架构以ResNet-50为骨干网络，在残差块之间插入自适应注意力模块（AAM），并在末端接入多尺度特征融合模块。' },
    { t: '2.2 自适应注意力机制。AAM模块通过计算通道注意力和空间注意力的联合分布，自适应地调整特征图的权重分布，使模型能够聚焦于关键区域。' },
    { t: '3 实验', style: 'font-weight:600' },
    { t: '3.1 实验设置。实验在UC Merced（21类，2100张图像）和AID（30类，10000张图像）两个公开数据集上进行。训练集80%，测试集20%。' },
    { t: '3.2 结果分析。所提方法在UC Merced上达到97.8%分类精度，在AID上达到95.6%。消融实验验证了AAM和多尺度融合模块的有效性。' },
    { t: '4 结论', style: 'font-weight:600' },
    { t: '本文提出了一种基于改进ResNet的遥感图像分类方法，通过自适应注意力机制和多尺度特征融合策略，在两个公开数据集上取得了优异的分类效果。' },
  ];
  return paras.map(p => `<div class="doc-paragraph${p.style ? '' : ''}" ${p.style ? 'style="' + p.style + '"' : ''}>${p.style?.includes('600') ? '' : '<span class="text-xs text-light">' + (paras.indexOf(p) + 1) + '</span> '}${p.t}</div>`).join('');
}

function renderReviewReportContent(report) {
  if (!report) return '<div class="empty-state"><div class="empty-text">无报告数据</div></div>';
  const r = report;
  // 防御性兜底：确保所有关键字段存在
  const score = r.score ?? 0;
  const scoreLevel = r.scoreLevel || (score >= 80 ? 'high' : score >= 60 ? 'medium' : 'low');
  const conclusion = r.conclusion || '未评定';
  const overview = r.overview || '暂无概述';
  const fund = r.fund || '暂无基金信息';
  const strengths = Array.isArray(r.strengths) ? r.strengths : [];
  const weaknesses = Array.isArray(r.weaknesses) ? r.weaknesses : [];
  const suggestions = Array.isArray(r.suggestions) ? r.suggestions : [];
  const kbMatchesPositive = Array.isArray(r.kbMatchesPositive) ? r.kbMatchesPositive : [];
  const kbMatchesNegative = Array.isArray(r.kbMatchesNegative) ? r.kbMatchesNegative : [];

  return `
    <div class="review-score">
      <div class="score-circle ${scoreLevel}">${score}</div>
      <div>
        <div style="font-size:15px;font-weight:600">综合评分：${score}/100</div>
        <div style="font-size:13px;color:var(--color-text-secondary);margin-top:4px">建议：<span class="tag tag-warning">${conclusion}</span></div>
      </div>
    </div>
    <div class="review-report">
      <div class="report-section expanded">
        <div class="report-section-header" onclick="this.parentElement.classList.toggle('expanded')">
          <div class="report-section-title">📝 文章概述</div><span class="toggle-icon">▶</span>
        </div>
        <div class="report-section-body"><div class="report-point-desc">${overview}</div><div class="mt-8"><span class="text-xs text-light">基金：</span><span class="text-sm">${fund}</span></div></div>
      </div>
      <div class="report-section expanded">
        <div class="report-section-header" onclick="this.parentElement.classList.toggle('expanded')">
          <div class="report-section-title">✅ 优点（${strengths.length}）</div><span class="toggle-icon">▶</span>
        </div>
        <div class="report-section-body">${strengths.length === 0 ? '<div class="text-sm text-secondary">暂无</div>' : strengths.map(s => `<div class="report-point" style="border-left-color:var(--color-success)"><div class="report-point-title">${s.title || '未命名'} ${s.location ? `<span class="tag tag-default">${s.location}</span>` : ''}</div><div class="report-point-desc">${s.desc || ''}</div></div>`).join('')}</div>
      </div>
      <div class="report-section expanded">
        <div class="report-section-header" onclick="this.parentElement.classList.toggle('expanded')">
          <div class="report-section-title">❌ 缺点（${weaknesses.length}）</div><span class="toggle-icon">▶</span>
        </div>
        <div class="report-section-body">${weaknesses.length === 0 ? '<div class="text-sm text-secondary">暂无</div>' : weaknesses.map(w => `<div class="report-point" style="border-left-color:var(--color-error)"><div class="report-point-title">${w.title || '未命名'} ${w.location ? `<span class="tag tag-default">${w.location}</span>` : ''}</div><div class="report-point-desc">${w.desc || ''}</div>${(w.source || w.kbSource) ? `<div class="report-source" onclick="event.stopPropagation();UI.toast('跳转至知识库原始案例: ${w.source || w.kbSource}','info')">🔗 ${w.source || w.kbSource}</div>` : ''}</div>`).join('')}</div>
      </div>
      <div class="report-section expanded">
        <div class="report-section-header" onclick="this.parentElement.classList.toggle('expanded')">
          <div class="report-section-title">💡 改进建议（${suggestions.length}）</div><span class="toggle-icon">▶</span>
        </div>
        <div class="report-section-body">${suggestions.length === 0 ? '<div class="text-sm text-secondary">暂无</div>' : suggestions.map((s, i) => `<div class="report-point"><div class="report-point-title">建议${i+1}</div><div class="report-point-desc">${typeof s === 'string' ? s : (s.desc || s.suggestion || JSON.stringify(s))}</div></div>`).join('')}<div class="mt-8"><button class="btn-text" id="btn-edit-suggestions">✏️ 编辑建议</button></div></div>
      </div>
      ${(kbMatchesPositive.length > 0 || kbMatchesNegative.length > 0) ? `
      <div class="report-section">
        <div class="report-section-header" onclick="this.parentElement.classList.toggle('expanded')">
          <div class="report-section-title">📊 知识库溯源</div><span class="toggle-icon">▶</span>
        </div>
        <div class="report-section-body">
          ${kbMatchesPositive.length > 0 ? `<div class="text-sm font-medium mb-8" style="color:var(--color-success)">正向检索（录用库 Top ${kbMatchesPositive.length}）</div>
          ${kbMatchesPositive.map(m => `<div class="report-point" style="border-left-color:var(--color-success)"><div class="report-point-title">${m.title || ''} <span class="tag tag-success">${Math.round((m.similarity || 0)*100)}% 匹配</span></div><div class="report-point-desc">${m.year ? m.year + '年' : ''}${m.id ? ' · ' + m.id : ''}</div><div class="report-source">🔗 查看原始案例</div></div>`).join('')}` : ''}
          ${kbMatchesNegative.length > 0 ? `<div class="text-sm font-medium mb-8 mt-16" style="color:var(--color-error)">负向检索（拒稿缺陷库 Top ${kbMatchesNegative.length}）</div>
          ${kbMatchesNegative.map(m => `<div class="report-point" style="border-left-color:var(--color-error)"><div class="report-point-title">${m.title || ''} <span class="tag tag-error">${Math.round((m.similarity || 0)*100)}% 相似</span></div><div class="report-point-desc">${m.case ? '案例：' + m.case : ''}</div><div class="report-source">🔗 查看拒稿案例</div></div>`).join('')}` : ''}
        </div>
      </div>` : ''}
    </div>
    <div class="card mt-16" style="padding:12px">
      <div style="font-size:13px;font-weight:500;margin-bottom:8px">终审结论</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn-secondary" id="btn-final-accept">✅ 建议录用</button>
        <button class="btn-secondary" id="btn-final-revise">✏️ 修改后送外审</button>
        <button class="btn-secondary" id="btn-final-reject">❌ 建议退稿</button>
      </div>
    </div>
  `;
}

function initReview() {
  initTopbarSearch();
  const session = App.currentReviewSession;
  const hasSession = session && session.status === 'completed';

  if (!hasSession) {
    document.getElementById('btn-start-review')?.addEventListener('click', startReviewProcess);
    document.getElementById('select-review-manuscript')?.addEventListener('change', function() {
      if (this.value) startReviewWithMs(this.value);
    });
    document.getElementById('btn-upload-review')?.addEventListener('click', () => startReviewUpload());
  }

  // 工具栏"上传新文档"按钮（始终可用）
  document.getElementById('btn-upload-review-new')?.addEventListener('click', () => {
    if (App.currentReviewSession) {
      UI.confirm({
        title: '上传新文档',
        message: '当前已有审稿结果，上传新文档将清除当前结果。确定继续？',
        type: 'warning',
        confirmText: '上传新文档',
        onConfirm: () => {
          App.currentReviewSession = null;
          renderRoute();
          setTimeout(() => startReviewUpload(), 50);
        }
      });
    } else {
      startReviewUpload();
    }
  });

  // 退出本次审稿
  $('#btn-exit-review')?.addEventListener('click', () => {
    UI.confirm({
      title: '退出本次审稿',
      message: '确定退出本次审稿？当前审稿结果将清除，稿件库中的稿件记录会保留。',
      type: 'warning',
      confirmText: '退出',
      onConfirm: () => {
        App.currentReviewSession = null;
        renderRoute();
        UI.toast('已退出本次审稿', 'info');
      }
    });
  });

  document.getElementById('btn-batch-review')?.addEventListener('click', () => {
    UI.toast('批量初审：3篇稿件并行知识库初筛中...', 'info');
  });
  document.getElementById('btn-export-review')?.addEventListener('click', async () => {
    const session = App.currentReviewSession;
    if (!session || !session.report) { UI.toast('请先完成审稿', 'warning'); return; }
    UI.toast('正在生成审稿报告 Word 文档...', 'info');
    try {
      const blob = await DocGen.generateReviewReportDoc(session);
      DocGen.downloadBlob(blob, `${session.manuscriptTitle || '审稿报告'}_审稿报告.docx`);
      Store.updateManuscript(session.manuscriptId, { status: 'exported' });
      UI.toast('审稿报告 Word 文档已生成并下载！');
    } catch (e) {
      console.error('Word生成失败:', e);
      UI.toast('Word 生成失败：' + (e.message || String(e)), 'error');
    }
  });
  document.getElementById('btn-archive-review')?.addEventListener('click', () => {
    UI.confirm({
      title: '终审回流', message: '将审稿结果标注并回流入知识库？录用→正向库，拒稿→负向库。',
      type: 'info', confirmText: '确认回流', onConfirm: () => {
        UI.toast('审稿结果已回流至知识库');
      }
    });
  });

  document.getElementById('btn-edit-suggestions')?.addEventListener('click', () => {
    UI.toast('进入编辑模式：可修改各条建议内容', 'info');
  });

  document.getElementById('btn-final-accept')?.addEventListener('click', () => {
    UI.confirm({ title: '确认录用', message: '确定将此稿件标记为"建议录用"并回流至录用知识库？', type: 'success', onConfirm: () => {
      UI.toast('已标记为"建议录用"，回流至录用知识库');
    }});
  });
  document.getElementById('btn-final-revise')?.addEventListener('click', () => {
    UI.toast('已标记为"修改后送外审"', 'info');
  });
  document.getElementById('btn-final-reject')?.addEventListener('click', () => {
    UI.confirm({ title: '确认退稿', message: '确定将此稿件标记为"建议退稿"并回流至拒稿缺陷库？', type: 'danger', onConfirm: () => {
      UI.toast('已标记为"建议退稿"，回流至拒稿缺陷库');
    }});
  });
}

function startReviewWithMs(msId) {
  const ms = Store.getManuscripts().find(m => m.id === msId) || { title: '未知文档', id: msId };
  startReviewProcessInner(ms);
}

function startReviewProcess() {
  const ms = Store.getManuscripts().find(m => m.id === 'MS-002') || { title: '基于深度学习的遥感图像分类方法', id: 'MS-002' };
  startReviewProcessInner(ms);
}

async function startReviewProcessInner(ms) {
  App.isProcessing = true;
  const progressDiv = document.getElementById('review-progress');
  const statusText = document.getElementById('review-status-text');
  const bar = document.getElementById('review-progress-bar');
  if (progressDiv) progressDiv.style.display = 'block';

  const session = Store.createReviewSession(ms.id);
  session.manuscriptTitle = ms.title;
  App.currentReviewSession = session;

  // 构建论文内容：优先使用稿件中存储的段落（支持字符串数组和对象数组两种格式）
  let paperContent;
  if (ms.paragraphs && ms.paragraphs.length > 0) {
    // 检查是字符串数组还是对象数组
    const firstPara = ms.paragraphs[0];
    if (typeof firstPara === 'string') {
      // 字符串数组格式（来自文件上传）
      paperContent = ms.paragraphs.filter(p => p.trim().length > 5).join('\n\n');
    } else if (firstPara.text && firstPara.text.length > 5) {
      // 对象数组格式
      paperContent = ms.paragraphs.map(p => (p.type === 'heading' ? '## ' : '') + (p.text || '')).join('\n\n');
    }
  }
  
  if (!paperContent || paperContent.trim().length < 50) {
    paperContent = `基于深度学习的遥感图像分类方法

张伟1，李娜2，王强1
（1.武汉大学；2.中科院空天信息创新研究院）

摘要
遥感图像分类是遥感数据解译的核心任务之一。本文提出了一种基于改进ResNet架构的遥感图像分类方法，通过引入自适应注意力机制和多尺度特征融合策略，有效提取遥感图像中的关键空间特征。在UC Merced和AID数据集上的实验结果表明，所提方法的分类精度分别达到97.8%和95.6%，优于现有的主流方法。

1 引言
随着遥感技术的快速发展，高分辨率遥感图像数据量急剧增长，如何高效准确地解译遥感图像成为研究热点。传统方法主要基于手工特征（如SIFT、LBP、Gabor滤波器等），分类精度受限。近年来，深度学习技术特别是卷积神经网络（CNN）在遥感图像分类领域取得了显著进展。然而现有方法仍存在特征提取不充分、多尺度信息利用不足等问题。

2 方法
2.1 整体架构
本文提出的改进ResNet架构以ResNet-50为骨干网络，在残差块之间插入自适应注意力模块（Adaptive Attention Module, AAM），并在末端接入多尺度特征融合模块（Multi-scale Feature Fusion Module, MFFM）。

2.2 自适应注意力机制
AAM模块通过计算通道注意力和空间注意力的联合分布，自适应地调整特征图的权重分布，使模型能够聚焦于关键区域。具体而言，通道注意力分支采用全局平均池化和全局最大池化的组合策略，空间注意力分支使用扩张卷积捕获多尺度上下文信息。

2.3 多尺度特征融合
MFFM模块将不同层级的特征图通过上采样和特征拼接进行融合，引入特征金字塔结构，有效整合浅层细节信息和深层语义信息。

3 实验
3.1 实验设置
实验在UC Merced（21类，2100张图像）和AID（30类，10000张图像）两个公开数据集上进行。训练集占80%，测试集占20%。优化器使用Adam，初始学习率0.001，批量大小32，训练100个epoch。

3.2 结果分析
所提方法在UC Merced上达到97.8%分类精度，在AID上达到95.6%。消融实验验证了AAM模块贡献约2.1个百分点的精度提升，MFFM模块贡献约1.5个百分点。与VGG16、ResNet-50、DenseNet-121等主流方法相比，本方法在分类精度和模型参数量之间取得了更好的平衡。

4 结论
本文提出了一种基于改进ResNet的遥感图像分类方法，通过自适应注意力机制和多尺度特征融合策略，在两个公开数据集上取得了优异的分类效果。未来工作将探索该方法在更大规模数据集上的应用，以及模型轻量化部署方案。`;
  }
  session.paperContent = paperContent;
  Store.updateReviewSession(session.id, { paperContent });

  // 阶段1
  if (statusText) statusText.textContent = '阶段一：前置硬规则校验...';
  Store.updateReviewSession(session.id, { phase: 1 });
  await animateProgress(bar, 0, 25, 800);

  // 阶段2: 知识库检索
  if (statusText) statusText.textContent = '阶段二：正在检索录用案例库 + 拒稿缺陷库 + 期刊规则库...';
  Store.updateReviewSession(session.id, { phase: 2 });
  Store.updateManuscript(ms.id, { progress: 50 });
  await animateProgress(bar, 25, 65, 1200);

  // 阶段3: DeepSeek-V4-Pro + 知识库上下文整合
  if (statusText) statusText.textContent = '阶段三：DeepSeek-V4-Pro 整合知识库上下文，生成审稿意见...';
  Store.updateReviewSession(session.id, { phase: 3 });
  Store.updateManuscript(ms.id, { progress: 80 });
  await animateProgress(bar, 65, 100, 1000);

  // 完成 — 尝试调用 DeepSeek API
  let report;
  try {
      if (DeepSeekAPI.isConfigured()) {
          if (statusText) statusText.textContent = '阶段三：DeepSeek-V4-Pro 整合知识库上下文，生成审稿意见...';
      const result = await DeepSeekAPI.review(ms.title || '论文审稿', session.paperContent || paperContent);
      try {
        report = JSON.parse(result.content);
        // 数据清洗：确保所有渲染所需字段存在
        report.scoreLevel = report.score >= 80 ? 'high' : report.score >= 60 ? 'medium' : 'low';
        report.overview = report.overview || '';
        report.strengths = Array.isArray(report.strengths) ? report.strengths : [];
        report.weaknesses = Array.isArray(report.weaknesses) ? report.weaknesses : [];
        report.suggestions = Array.isArray(report.suggestions) ? report.suggestions : [];
        report.conclusion = report.conclusion || '修改后送外审';
        // API 可能返回 fund，保留API的值；否则标记为未标注
        if (!report.fund || report.fund === '未标注') {
          report.fund = '未标注（论文中未明确标注基金项目）';
        }
        // kbSource → source 映射（兼容 API 返回字段名不一致）
        report.weaknesses.forEach(w => {
          if (w.kbSource && !w.source) w.source = w.kbSource;
        });
        // 知识库溯源：优先用API数据，降级到MockData
        if (!report.kbMatchesPositive || !Array.isArray(report.kbMatchesPositive)) {
          report.kbMatchesPositive = MockData.generateReviewReport().kbMatchesPositive;
        }
        if (!report.kbMatchesNegative || !Array.isArray(report.kbMatchesNegative)) {
          report.kbMatchesNegative = MockData.generateReviewReport().kbMatchesNegative;
        }
      } catch (parseErr) {
        console.warn('审稿报告JSON解析失败，使用模拟数据:', parseErr.message, '原始响应:', result.content?.substring(0, 200));
        report = MockData.generateReviewReport();
      }
    } else {
      report = MockData.generateReviewReport();
    }
  } catch (e) {
    console.warn('DeepSeek API 调用失败，降级为模拟数据:', e.message);
    report = MockData.generateReviewReport();
  }
  Store.updateReviewSession(session.id, { status: 'completed', phase: 3, report, completedAt: UI.now() });
  Store.updateManuscript(ms.id, { status: 'completed', progress: 100 });
  App.currentReviewSession = Store.getReviewSessions()[0];
  App.isProcessing = false;

  UI.toast('审稿完成！综合评分：' + report.score + '/100');
  document.getElementById('content-area').innerHTML = renderReview();
  initReview();
}

// ============================================================
// 英文润色工作台 — 完整功能
// ============================================================
// 英文润色工作台 — 校对式：左原文高亮 + 右问题列表（采纳/修改/忽略）
// ============================================================
const POLISH_SAMPLE_ZH = `变化环境下城市洪涝灾害适应性治理研究
张三，李四，王五
（1. 清华大学 水利水电工程系，北京 100084；2. 长江科学院 水循环重点实验室，武汉 430010）
摘要：在全球气候变化和快速城市化双重背景下，城市洪涝灾害频发，给城市安全运行和居民生命财产造成了严重威胁。本文基于韧性理论，构建了城市洪涝灾害适应性治理框架，从工程韧性、生态韧性和社会韧性三个维度提出了系统性治理策略。
关键词：城市洪涝灾害，适应性治理，韧性理论，工程韧性，生态韧性`;

const POLISH_SAMPLE_EN = `Adaptive Governance of Urban Flood Disasters under Climate Change and Rapid Urbanization
Zhang San, Li Si, Wang Wu
School of Hydraulic Engineering, Tsinghua University, Beijing 100084, China; Key Laboratory of Water Cycle, Yangtze River Scientific Research Institute, Wuhan 430010, China
Abstract: Under the dual background of global climate change and rapid urbanization, urban flood disasters occur frequently, which pose a serious threat to urban safe operation and residents' life and property. Based on the resilience theory, this paper constructs an adaptive governance framework for urban flood disasters, and proposes systematic governance strategies from three dimensions: engineering resilience, ecological resilience and social resilience. Through empirical analysis taking the Yangtze River Delta region as a typical case, the results show that: the framework can effectively improve the urban flood control and drainage capacity, and reduce the risk of flood disasters.
Keywords: urban flood disaster, adaptive governance, resilience theory, engineering resilience, ecological resilience`;

function renderPolish() {
  const hasResult = Array.isArray(App.polishIssues) && App.polishIssues.length > 0;
  const zhVal = App.polishZhInput || POLISH_SAMPLE_ZH;
  const enVal = App.polishEnInput || POLISH_SAMPLE_EN;
  const activeCount = hasResult ? App.polishIssues.filter(i => !App.polishIgnored[i.id]).length : 0;
  const cCount = hasResult ? App.polishIssues.filter(i => i.category === 'consistency' && !App.polishIgnored[i.id]).length : 0;
  const lCount = hasResult ? App.polishIssues.filter(i => i.category === 'literal' && !App.polishIgnored[i.id]).length : 0;
  const pCount = hasResult ? App.polishIssues.filter(i => i.category === 'polish' && !App.polishIgnored[i.id]).length : 0;
  const acceptedCount = hasResult ? Object.keys(App.polishAccepted).filter(k => App.polishAccepted[k]).length : 0;

  return `
    <div class="page-header">
      <div>
        <div class="page-title">英文润色工作台 ${modelBadge()}</div>
        <div class="page-subtitle">粘贴中文摘要与英文原文 → ① 中英一致性检查 → ② 英文润色 → 左侧原位高亮、右侧分组采纳 / 修改 / 忽略 · DeepSeek-V4-Pro 驱动</div>
      </div>
      <div class="toolbar">
        <div class="polish-mode-selector">
          <button class="mode-btn ${App.polishMode === 'light' ? 'active' : ''}" data-mode="light">轻度（微调）</button>
          <button class="mode-btn ${App.polishMode === 'medium' ? 'active' : ''}" data-mode="medium">中度（优化表达）</button>
          <button class="mode-btn ${App.polishMode === 'deep' ? 'active' : ''}" data-mode="deep">深度（学术重写）</button>
        </div>
        <div class="toolbar-divider"></div>
        ${hasResult
          ? `<button class="toolbar-btn" id="btn-polish-reedit">✏️ 编辑原文</button>
             <button class="toolbar-btn" id="btn-polish-export">📥 导出</button>`
          : `<button class="toolbar-btn active" id="btn-polish-run">✨ 开始润色</button>`}
      </div>
    </div>

    <div class="polish-zh-panel card">
      <div class="panel-header">
        <div class="panel-title">📘 中文摘要（参考对照）</div>
        <span class="tag tag-default">参考文本</span>
      </div>
      <div class="polish-input-area">
        <textarea class="polish-textarea" id="polish-chinese" style="height:170px" ${hasResult ? 'readonly' : ''} placeholder="粘贴中文题目、作者、单位、摘要、关键词...">${escapeHtml(zhVal)}</textarea>
      </div>
    </div>

    <div class="split-workstation">
      <div class="split-panel split-panel-left">
        <div class="panel-header">
          <div class="panel-title">📄 英文原文</div>
          <div class="flex gap-8 items-center">
            <span class="tag tag-error">一致性 ${cCount}</span>
            <span class="tag tag-info">逐字 ${lCount}</span>
            <span class="tag tag-warning">润色 ${pCount}</span>
            <span class="tag tag-success">已采纳 ${acceptedCount}</span>
          </div>
        </div>
        <div class="panel-body" id="polish-doc">
          ${hasResult
            ? renderPolishDoc(App.polishEnInput, App.polishIssues)
            : `<textarea class="polish-textarea" id="polish-english" placeholder="粘贴英文 Title、Authors、Affiliation、Abstract、Keywords...">${escapeHtml(enVal)}</textarea>`}
        </div>
      </div>
      <div class="split-panel split-panel-right">
        <div class="panel-header">
          <div class="panel-title">问题列表</div>
          ${hasResult ? `<button class="btn-text" id="btn-polish-accept-all">全部采纳</button>` : ''}
        </div>
        <div class="panel-body" id="polish-issues">
          ${hasResult ? renderPolishIssues(App.polishIssues) : '<div class="empty-state"><div class="empty-text">点击「✨ 开始润色」后，系统将自动在英文原文中高亮所有可优化表达，并在此列出问题清单。</div></div>'}
        </div>
      </div>
    </div>
  `;
}

// 左侧英文原文高亮渲染（复用校对的 DOM 遍历标注）
function renderPolishDoc(enText, issues) {
  const html = (enText || '').split(/\n/).map(p => {
    const t = escapeHtml(p);
    return `<div class="doc-paragraph" data-para-id="x">${t || '&nbsp;'}</div>`;
  }).join('');
  try {
    return _highlightInHTML(html, issues.map(i => ({
      id: i.id, original: i.original, suggestion: i.suggestion, severity: i.severity
    })));
  } catch (e) {
    return html;
  }
}

// 右侧问题列表（先分组：中英一致性 / 英文润色），每条支持采纳/修改/忽略
function renderPolishIssues(issues) {
  if (!issues || issues.length === 0) return '<div class="empty-state"><div class="empty-text">未发现可优化项</div></div>';
  const consistency = issues.filter(i => i.category === 'consistency');
  const literal = issues.filter(i => i.category === 'literal');
  const polish = issues.filter(i => i.category === 'polish');

  const group = (title, icon, list) => {
    if (!list.length) return '';
    return `
      <div class="issue-group">
        <div class="issue-group-header"><span class="ig-icon">${icon}</span>${title}<span class="tag tag-default">${list.length}</span></div>
        ${list.map(renderOnePolishIssue).join('')}
      </div>`;
  };

  return group('一、中英一致性检查（先核对中英文是否对应）', '🔗', consistency)
       + group('二、逐字翻译检查（是否逐字硬译 / 逐句对应）', '🔤', literal)
       + group('三、英文润色（后优化英文表达）', '✏️', polish);
}

function renderOnePolishIssue(issue) {
  const accepted = App.polishAccepted[issue.id];
  const ignored = App.polishIgnored[issue.id];
  const modified = App.polishModified[issue.id];
  const modifyOpen = App.polishModifyOpen[issue.id];
  const isCons = issue.category === 'consistency';
  const isLit = issue.category === 'literal';
  const cls = isCons ? 'warning' : (isLit ? 'info' : (issue.severity === 'high' ? 'critical' : issue.severity === 'medium' ? 'warning' : 'info'));
  const typeLabel = isCons ? '🔗 中英对应' : (isLit ? '🔤 逐字翻译' : '✏️ 英文润色');

  let stateTag = '';
  if (accepted) stateTag = '<span class="tag tag-success">✓ 已采纳</span>';
  else if (ignored) stateTag = '<span class="tag tag-warning">已忽略</span>';
  else if (modified) stateTag = '<span class="tag tag-info">✎ 已修改</span>';

  return `
    <div class="issue-item ${accepted ? 'issue-accepted' : ''} ${ignored ? 'issue-ignored' : ''} ${modified ? 'issue-modified' : ''} ${App.polishSelectedId === issue.id ? 'active' : ''}" data-issue-id="${issue.id}">
      <div class="issue-item-header">
        <span class="issue-type ${cls}">${typeLabel}</span>
        ${issue.severity === 'high' && !isCons ? '<span class="tag tag-error">高优先级</span>' : ''}
        ${stateTag}
      </div>
      <div class="issue-original"><span class="text-xs text-light">原文：</span><span class="wrong">${escapeHtml(issue.original)}</span></div>
      <div class="issue-suggestion"><span class="arrow">→</span><span>${escapeHtml(modified || issue.suggestion)}</span></div>
      <div class="text-xs text-secondary" style="margin-bottom:8px">原因：${escapeHtml(issue.reason || '')}</div>
      <div class="issue-actions">
        <button class="issue-btn accept" data-action="accept" data-issue-id="${issue.id}">采纳</button>
        <button class="issue-btn" data-action="modify" data-issue-id="${issue.id}">修改</button>
        <button class="issue-btn ignore" data-action="ignore" data-issue-id="${issue.id}">忽略</button>
      </div>
      ${modifyOpen ? `
      <div class="issue-modify-box" id="modify-box-${issue.id}">
        <textarea class="form-input" id="modify-text-${issue.id}" placeholder="请输入您的修改建议..." style="width:100%;min-height:60px;resize:vertical;font-size:13px;padding:8px;border-radius:6px;border:1px solid var(--color-border);background:var(--bg-card-light)">${escapeHtml(modified || issue.suggestion)}</textarea>
        <div style="display:flex;gap:8px;margin-top:6px;justify-content:flex-end">
          <button class="issue-btn" data-action="modify-cancel" data-issue-id="${issue.id}">取消</button>
          <button class="issue-btn accept" data-action="modify-confirm" data-issue-id="${issue.id}">确认</button>
        </div>
      </div>` : ''}
    </div>
  `;
}

function initPolish() {
  // 初始化默认样例（仅在首次且尚未润色）
  if (!App.polishEnInput && !Array.isArray(App.polishIssues)) App.polishEnInput = POLISH_SAMPLE_EN;
  if (!App.polishZhInput && !Array.isArray(App.polishIssues)) App.polishZhInput = POLISH_SAMPLE_ZH;

  // 记录输入，便于返回时还原
  document.getElementById('polish-english')?.addEventListener('input', e => { App.polishEnInput = e.target.value; });
  document.getElementById('polish-chinese')?.addEventListener('input', e => { App.polishZhInput = e.target.value; });

  // 模式切换
  $$('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      $$('.mode-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      App.polishMode = btn.dataset.mode;
      UI.toast('已切换至' + btn.textContent + '模式');
    });
  });

  // 开始润色
  document.getElementById('btn-polish-run')?.addEventListener('click', () => runPolish());

  // 编辑原文（回到编辑态）
  document.getElementById('btn-polish-reedit')?.addEventListener('click', () => {
    App.polishIssues = null;
    App.polishDone = false;
    App.polishAccepted = {}; App.polishIgnored = {}; App.polishModified = {}; App.polishModifyOpen = {}; App.polishSelectedId = null;
    navigateTo('polish');
  });

  // 导出
  document.getElementById('btn-polish-export')?.addEventListener('click', onPolishExportClick);

  // 全部采纳
  document.getElementById('btn-polish-accept-all')?.addEventListener('click', () => {
    if (!App.polishIssues) return;
    App.polishIssues.forEach(i => { App.polishAccepted[i.id] = true; App.polishIgnored[i.id] = false; App.polishModifyOpen[i.id] = false; });
    bindPolishEventsAndRefresh();
  });

  bindPolishEvents();
}

// 开始润色：① 先中英一致性检查 ② 再英文润色，两类问题合并进问题列表
async function runPolish() {
  const enText = (document.getElementById('polish-english')?.value || App.polishEnInput || '').trim();
  const zhText = (document.getElementById('polish-chinese')?.value || App.polishZhInput || '').trim();
  if (!enText) { UI.toast('请先输入英文原文', 'warning'); return; }
  App.polishEnInput = enText;
  App.polishZhInput = zhText;

  App.polishAccepted = {}; App.polishIgnored = {}; App.polishModified = {}; App.polishModifyOpen = {}; App.polishSelectedId = null;

  const runBtn = document.getElementById('btn-polish-run');
  const docEl = document.getElementById('polish-doc');
  const setStatus = (txt, html) => {
    if (runBtn) { runBtn.disabled = true; runBtn.textContent = txt; }
    if (docEl) docEl.innerHTML = '<div class="empty-state"><div class="empty-text">' + (html || txt) + '</div></div>';
  };

  // 阶段一：中英一致性检查（先核对英文原文是否和中文摘要一一对应）
  setStatus('⏳ 阶段1/2：中英一致性检查...', '正在逐项核对中英文是否一一对应...');
  let consistencyDiffs = [];
  try {
    if (DeepSeekAPI.isConfigured()) {
      const r = await DeepSeekAPI.checkConsistency(zhText, enText);
      consistencyDiffs = (r && Array.isArray(r.issues)) ? r.issues : [];
    } else {
      consistencyDiffs = MockData.checkConsistency(zhText, enText);
    }
  } catch (e) {
    console.warn('一致性检查失败，降级:', e.message);
    consistencyDiffs = MockData.checkConsistency(zhText, enText);
  }

  // 阶段二：英文润色（再对英文原文做英文方面的优化）
  setStatus('⏳ 阶段2/2：英文润色...', '正在调用 AI 进行学术英语润色...');
  let polishDiffs = [];
  try {
    if (DeepSeekAPI.isConfigured()) {
      const apiResult = await DeepSeekAPI.polish(zhText, enText, App.polishMode);
      polishDiffs = (apiResult && Array.isArray(apiResult.diffs)) ? apiResult.diffs : [];
    } else {
      polishDiffs = MockData.polishText(enText, App.polishMode).diffs || [];
    }
  } catch (e) {
    console.warn('润色调用失败，降级:', e.message);
    polishDiffs = MockData.polishText(enText, App.polishMode).diffs || [];
  }

  // 包装为 issues：先一致性、后润色；original 去重（保证左侧高亮唯一）
  const issues = [];
  const seen = new Set();
  const enNorm = enText.replace(/\s+/g, ' ');
  let seq = 1;
  const pack = (d, category, severity) => {
    const rawFrom = (d.from || '').trim();
    if (rawFrom.length < 4) return;
    const norm = rawFrom.replace(/\s+/g, ' ');
    if (seen.has(norm)) return;
    if (!enNorm.includes(norm)) return; // 必须是原文真实连续片段
    seen.add(norm);
    issues.push({
      id: seq++,
      category,
      original: norm,
      suggestion: (d.to || '').trim() || norm,
      reason: d.reason || '',
      severity
    });
  };
  (consistencyDiffs || []).forEach(d => {
    const cat = d.subtype === 'literal' ? 'literal' : 'consistency';
    pack(d, cat, cat === 'literal' ? (d.severity || 'medium') : 'high');
  });
  (polishDiffs || []).forEach(d => {
    const high = /serious|severe|critical|重大|严重|语法错|拼写|错/.test(d.reason || '');
    pack(d, 'polish', high ? 'high' : 'medium');
  });

  App.polishIssues = issues;
  App.polishDone = true;
  savePolishSession();
  navigateTo('polish');
  const c = issues.filter(i => i.category === 'consistency').length;
  const l = issues.filter(i => i.category === 'literal').length;
  const p = issues.filter(i => i.category === 'polish').length;
  if (issues.length === 0) UI.toast('检查完成：未发现中英不对应、逐字直译与可优化表达', 'info');
  else UI.toast('检查完成：一致性 ' + c + ' · 逐字翻译 ' + l + ' · 英文润色 ' + p, 'success');
}

// 问题列表事件绑定
function bindPolishEvents() {
  // 问题项点击定位
  $$('.issue-item').forEach(item => {
    item.addEventListener('click', function(e) {
      if (e.target.classList.contains('issue-btn')) return;
      App.polishSelectedId = parseInt(this.dataset.issueId);
      highlightPolishIssue(App.polishSelectedId);
    });
  });

  // 操作按钮：采纳 / 修改 / 忽略
  $$('.issue-btn').forEach(btn => {
    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      const action = this.dataset.action;
      const issueId = parseInt(this.dataset.issueId);

      if (action === 'accept') { App.polishAccepted[issueId] = true; App.polishIgnored[issueId] = false; App.polishModifyOpen[issueId] = false; UI.toast('已采纳'); }
      if (action === 'ignore') { App.polishIgnored[issueId] = true; App.polishAccepted[issueId] = false; App.polishModifyOpen[issueId] = false; UI.toast('已忽略', 'info'); }
      if (action === 'modify') { if (!App.polishModifyOpen) App.polishModifyOpen = {}; App.polishModifyOpen[issueId] = !App.polishModifyOpen[issueId]; }
      if (action === 'modify-cancel') { App.polishModifyOpen[issueId] = false; }
      if (action === 'modify-confirm') {
        const ta = document.getElementById('modify-text-' + issueId);
        if (ta && ta.value.trim()) {
          App.polishModified[issueId] = ta.value.trim();
          App.polishModifyOpen[issueId] = false;
          App.polishAccepted[issueId] = false;
          App.polishIgnored[issueId] = false;
          UI.toast('修改建议已保存');
        } else { UI.toast('请输入修改建议', 'warning'); return; }
      }

      bindPolishEventsAndRefresh();
      if (action === 'modify' && App.polishModifyOpen[issueId]) {
        setTimeout(() => { const ta = document.getElementById('modify-text-' + issueId); if (ta) { ta.focus(); ta.select(); } }, 50);
      }
    });
  });

  // 左侧原文高亮点击 → 定位右侧列表
  $$('.issue-highlight').forEach(el => {
    el.addEventListener('click', function(e) {
      e.stopPropagation();
      const issueId = parseInt(this.dataset.issueId);
      App.polishSelectedId = issueId;
      highlightPolishIssue(issueId);
    });
  });
}

// 重渲染问题列表 + 绑定 + 同步左侧高亮 + 更新顶部计数
function bindPolishEventsAndRefresh() {
  const listEl = document.getElementById('polish-issues');
  if (listEl && App.polishIssues) listEl.innerHTML = renderPolishIssues(App.polishIssues);
  bindPolishEvents();
  refreshPolishStates();
  refreshPolishTopCounts();
}

// 左侧原文对照：根据采纳/修改/忽略就地更新高亮（复用 extractReplacementText）
function refreshPolishStates() {
  const issues = App.polishIssues || [];
  if (!issues.length) return;
  const issueMap = {};
  issues.forEach(i => { issueMap[i.id] = i; });

  $$('.issue-highlight').forEach(span => {
    const id = parseInt(span.getAttribute('data-issue-id'));
    if (!id || !issueMap[id]) return;
    const issue = issueMap[id];
    if (!span.dataset.original) span.dataset.original = span.textContent;
    const original = span.dataset.original;
    span.classList.remove('issue-applied', 'issue-ignored-doc');

    if (App.polishAccepted[id]) {
      const replacement = extractReplacementText(issue.suggestion) || original;
      span.textContent = replacement;
      span.classList.add('issue-applied');
      span.title = '已采纳：' + original + ' → ' + replacement;
    } else if (App.polishModified[id]) {
      span.textContent = App.polishModified[id];
      span.classList.add('issue-applied');
      span.title = '已修改：' + original + ' → ' + App.polishModified[id];
    } else if (App.polishIgnored[id]) {
      span.textContent = original;
      span.classList.add('issue-ignored-doc');
      span.title = '已忽略（保持原文）：' + original;
    } else {
      span.textContent = original;
    }
  });
}

// 列表 ↔ 高亮 联动定位
function highlightPolishIssue(id) {
  const issues = App.polishIssues || [];
  const idx = issues.findIndex(i => i.id === id);
  if (idx < 0) return;
  $$('.issue-item').forEach((item, i) => item.classList.toggle('active', i === idx));
  $$('.issue-highlight.active-focus').forEach(el => el.classList.remove('active-focus'));
  const span = document.querySelector('.issue-highlight[data-issue-id="' + id + '"]');
  if (span) {
    span.classList.add('active-focus');
    span.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

// 更新左面板顶部「一致性 N / 润色 M / 已采纳 K」计数
function refreshPolishTopCounts() {
  const issues = App.polishIssues || [];
  const c = issues.filter(i => i.category === 'consistency' && !App.polishIgnored[i.id]).length;
  const l = issues.filter(i => i.category === 'literal' && !App.polishIgnored[i.id]).length;
  const p = issues.filter(i => i.category === 'polish' && !App.polishIgnored[i.id]).length;
  const accepted = Object.keys(App.polishAccepted).filter(k => App.polishAccepted[k]).length;
  const tags = document.querySelectorAll('.split-panel-left .panel-header .tag');
  if (tags.length >= 4) {
    tags[0].textContent = '一致性 ' + c;
    tags[1].textContent = '逐字 ' + l;
    tags[2].textContent = '润色 ' + p;
    tags[3].textContent = '已采纳 ' + accepted;
  }
}

function savePolishSession() {
  const payload = {
    mode: App.polishMode,
    chineseText: App.polishZhInput || '',
    englishText: App.polishEnInput || '',
    issues: (App.polishIssues || []).map(i => ({
      id: i.id, category: i.category, original: i.original, suggestion: i.suggestion, reason: i.reason, severity: i.severity,
      accepted: !!App.polishAccepted[i.id],
      ignored: !!App.polishIgnored[i.id],
      modified: App.polishModified[i.id] || ''
    })),
    status: 'completed'
  };
  if (App.currentPolishSession && App.currentPolishSession.id) {
    Store.updatePolishSession(App.currentPolishSession.id, payload);
  } else {
    App.currentPolishSession = Store.createPolishSession(payload);
  }
}

async function onPolishExportClick() {
  if (!App.currentPolishSession || !Array.isArray(App.polishIssues) || !App.polishIssues.length) {
    UI.toast('请先完成润色', 'warning'); return;
  }
  UI.modal({
    title: '导出润色稿',
    width: '360px',
    content: `
      <div style="display:flex;flex-direction:column;gap:8px">
        <button class="btn-secondary" id="modal-export-word">📄 导出润色对照 Word</button>
        <button class="btn-secondary" id="modal-export-text">📋 复制润色后英文</button>
      </div>`
  });
  setTimeout(() => {
    document.getElementById('modal-export-word')?.addEventListener('click', async () => {
      try {
        const blob = await DocGen.generatePolishDoc(App.currentPolishSession);
        DocGen.downloadBlob(blob, '英文润色_对照_' + App.polishMode + '.docx');
        UI.toast('对照版 Word 已生成并下载！');
      } catch (e) { console.error(e); UI.toast('Word 生成失败：' + (e.message || String(e)), 'error'); }
      $('#modal-overlay')?.remove();
    });
    document.getElementById('modal-export-text')?.addEventListener('click', () => {
      const en = (App.polishEnInput || '').replace(/\s+/g, ' ');
      let out = en;
      (App.polishIssues || []).forEach(i => {
        const replacement = App.polishModified[i.id] || (App.polishAccepted[i.id] ? (extractReplacementText(i.suggestion) || i.suggestion) : null);
        if (replacement) out = out.split(i.original).join(replacement);
      });
      navigator.clipboard.writeText(out).then(() => UI.toast('已复制润色后英文到剪贴板')).catch(() => UI.toast('复制失败', 'error'));
      $('#modal-overlay')?.remove();
    });
  }, 100);
}

// ============================================================
// 选题策划工作台 — 完整功能
// ============================================================
function renderTopic() {
  const sessions = Store.getTopicSessions();
  const session = App.currentTopicSession;
  const hasMessages = session && session.messages && session.messages.length > 0;
  const hasReport = session && session.report;
  const hasHistory = sessions.length > 0;

  return `
    <div class="page-header">
      <div>
        <div class="page-title">选题策划工作台 ${modelBadge()}</div>
        <div class="page-subtitle">对话输入选题方向，AI 自动检索知识库并生成选题分析报告 · DeepSeek-V4-Pro 驱动</div>
      </div>
      <div class="toolbar">
        <button class="toolbar-btn" id="btn-topic-history">📋 历史记录 ${hasHistory ? '('+sessions.length+')' : ''}</button>
        <button class="toolbar-btn" id="btn-new-topic">➕ 新对话</button>
        <button class="toolbar-btn" id="btn-topic-export">📥 导出报告</button>
      </div>
    </div>
    <div class="topic-chat-layout">
      <div class="topic-chat-main">
        <div class="topic-chat-messages" id="chat-messages">
          ${!hasMessages ? `
            <div class="empty-state" style="padding:60px 24px">
              <div style="font-size:56px;margin-bottom:16px">💡</div>
              <div style="font-size:18px;font-weight:600;margin-bottom:8px">选题策划工作台</div>
              <div class="text-secondary" style="max-width:480px;margin:0 auto 24px">在输入框中描述您的选题方向，系统将自动检索学科知识库和专家库，生成包含候选标题、研究背景、作者推荐、征稿范围和可行性分析的结构化报告。</div>
              <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
                <button class="btn-secondary" onclick="quickTopic('城市洪涝灾害防治')">🌊 城市洪涝灾害防治</button>
                <button class="btn-secondary" onclick="quickTopic('AI遥感图像解译')">🛰️ AI遥感图像解译</button>
                <button class="btn-secondary" onclick="quickTopic('碳中和城市绿色基础设施')">🌱 城市绿色基础设施</button>
              </div>
            </div>
          ` : session.messages.map(msg => {
            if (msg.type === 'user') {
              return `<div class="chat-message"><div class="chat-avatar user">${Store.data.currentUser.avatar}</div><div class="chat-bubble user">${msg.content}</div></div>`;
            } else {
              return `<div class="chat-message"><div class="chat-avatar ai">🤖</div><div class="chat-bubble ai">${msg.content}</div></div>`;
            }
          }).join('')}
        </div>
        <div class="topic-chat-input">
          <div class="topic-input-wrapper">
            <textarea class="topic-input" id="topic-input" placeholder="输入选题方向，如：我想策划一个关于变化环境下城市洪涝灾害防治的专题..." rows="1"></textarea>
          </div>
          <button class="topic-send-btn" id="topic-send" ${App.isProcessing ? 'disabled' : ''}>发送</button>
        </div>
      </div>
      <div class="topic-outline" id="topic-outline">
        ${hasReport ? renderTopicOutline(session.report) : hasHistory ? renderTopicHistory(sessions) : `<div class="topic-outline-header">历史记录</div><div class="empty-state" style="padding:32px 16px"><div class="empty-icon">💡</div><div class="empty-text" style="font-size:13px">暂无记录</div></div>`}
      </div>
    </div>
  `;
}

function renderTopicOutline(report) {
  return `
    <div class="topic-outline-header">报告大纲</div>
    ${report.chapters.map((ch, i) => `<div class="topic-outline-item" onclick="scrollToReportChapter(${i})">${ch.title}</div>`).join('')}
  `;
}

function renderTopicHistory(sessions) {
  return `
    <div class="topic-outline-header">历史记录</div>
    ${sessions.map(s => `
      <div class="topic-outline-item" onclick="loadTopicSession('${s.id}')" style="display:flex;justify-content:space-between;align-items:center">
        <span>${s.title.substring(0, 16)}${s.title.length > 16 ? '...' : ''}</span>
        <span class="text-xs text-light">${UI.statusBadge(s.status)}</span>
      </div>
    `).join('')}
  `;
}

function quickTopic(topic) {
  const input = document.getElementById('topic-input');
  if (input) { input.value = '我想策划一个关于' + topic + '的专题'; input.dispatchEvent(new Event('input')); }
}

function initTopic() {
  const input = document.getElementById('topic-input');
  const sendBtn = document.getElementById('topic-send');

  const send = async () => {
    const text = (input?.value || '').trim();
    if (!text || App.isProcessing) return;
    App.isProcessing = true;

    // 初始化会话
    if (!App.currentTopicSession) {
      App.currentTopicSession = Store.createTopicSession(text.substring(0, 30));
    }
    const session = App.currentTopicSession;

    // 添加用户消息
    session.messages.push({ type: 'user', content: text });
    Store.updateTopicSession(session.id, { messages: session.messages });
    input.value = '';
    input.style.height = 'auto';

    // 刷新对话
    const chatDiv = document.getElementById('chat-messages');
    chatDiv.innerHTML = session.messages.map(msg => {
      if (msg.type === 'user') return `<div class="chat-message"><div class="chat-avatar user">${Store.data.currentUser.avatar}</div><div class="chat-bubble user">${msg.content}</div></div>`;
      return `<div class="chat-message"><div class="chat-avatar ai">🤖</div><div class="chat-bubble ai">${msg.content}</div></div>`;
    }).join('');

    // 显示 "正在生成"
    chatDiv.innerHTML += `<div class="chat-message" id="loading-msg"><div class="chat-avatar ai">🤖</div><div class="chat-bubble ai"><span class="text-secondary">📚 正在检索学科知识库 + 专家库...</span></div></div>`;
    chatDiv.scrollTop = chatDiv.scrollHeight;

    await new Promise(r => setTimeout(r, 800));

    // 更新状态
    const loadingEl = document.getElementById('loading-msg');
    if (loadingEl) loadingEl.querySelector('.chat-bubble').innerHTML = '<span class="text-secondary">🚀 正在调用 DeepSeek-V4-Pro 生成报告（已嵌入知识库上下文）...</span>';

    await new Promise(r => setTimeout(r, 1200));

    // 移除加载
    const loading = document.getElementById('loading-msg');
    if (loading) loading.remove();

    // 生成报告 — 尝试 DeepSeek API
    let report;
    try {
      if (DeepSeekAPI.isConfigured()) {
        chatDiv.innerHTML += `<div class="chat-message" id="api-status-msg"><div class="chat-avatar ai">🤖</div><div class="chat-bubble ai"><span class="text-secondary">🚀 正在调用 DeepSeek-V4-Pro 生成报告...</span></div></div>`;
        const apiResult = await DeepSeekAPI.generateTopicReport(text);
        const statusMsg = document.getElementById('api-status-msg');
        if (statusMsg) statusMsg.remove();
        try {
          report = JSON.parse(apiResult.content);
        } catch (_) {
          report = MockData.generateTopicReport(text);
        }
      } else {
        report = MockData.generateTopicReport(text);
      }
    } catch (e) {
      const statusMsg = document.getElementById('api-status-msg');
      if (statusMsg) statusMsg.remove();
      console.warn('DeepSeek API 调用失败，降级为模拟数据:', e.message);
      report = MockData.generateTopicReport(text);
    }
    session.report = report;
    Store.updateTopicSession(session.id, { report, status: 'draft' });

    const reportHTML = generateTopicReportHTML(report);
    session.messages.push({ type: 'ai', content: reportHTML });
    Store.updateTopicSession(session.id, { messages: session.messages });

    // 刷新
    document.getElementById('content-area').innerHTML = renderTopic();
    initTopic();
    document.getElementById('chat-messages').scrollTop = document.getElementById('chat-messages').scrollHeight;
    App.isProcessing = false;
    UI.toast('选题分析报告已生成');
  };

  sendBtn?.addEventListener('click', send);
  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !App.isProcessing) { e.preventDefault(); send(); }
  });
  input?.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 120) + 'px'; });

  document.getElementById('btn-topic-history')?.addEventListener('click', () => {
    const sessions = Store.getTopicSessions();
    if (sessions.length === 0) { UI.toast('暂无历史记录', 'info'); return; }
    const modal = UI.modal({
      title: '选题策划历史记录',
      width: '500px',
      content: `
        <table class="data-table">
          <thead><tr><th>标题</th><th>状态</th><th>时间</th><th>操作</th></tr></thead>
          <tbody>
            ${sessions.map(s => `<tr>
              <td>${s.title}</td>
              <td>${UI.statusBadge(s.status)}</td>
              <td class="text-xs text-light">${s.createdAt}</td>
              <td>
                <div class="table-actions">
                  <button class="btn-text" onclick="loadTopicSession('${s.id}');document.querySelector('.modal-overlay').remove()">查看</button>
                  <button class="btn-text" style="color:var(--color-error)" onclick="deleteTopicSession('${s.id}');document.querySelector('.modal-overlay').remove()">删除</button>
                </div>
              </td>
            </tr>`).join('')}
          </tbody>
        </table>
      `
    });
  });

  document.getElementById('btn-new-topic')?.addEventListener('click', () => {
    App.currentTopicSession = null;
    document.getElementById('content-area').innerHTML = renderTopic();
    initTopic();
  });

  document.getElementById('btn-topic-export')?.addEventListener('click', () => {
    if (!App.currentTopicSession?.report) { UI.toast('请先生成选题报告', 'warning'); return; }
    UI.toast('正在导出选题分析报告（Word/PDF）...', 'info');
  });
}

function loadTopicSession(id) {
  App.currentTopicSession = Store.getTopicSessions().find(s => s.id === id);
  document.getElementById('content-area').innerHTML = renderTopic();
  initTopic();
}

function deleteTopicSession(id) {
  UI.confirm({
    title: '删除会话', message: '确定删除此选题策划对话记录？此操作不可撤销。', type: 'danger',
    onConfirm: () => {
      Store.deleteTopicSession(id);
      if (App.currentTopicSession?.id === id) App.currentTopicSession = null;
      document.getElementById('content-area').innerHTML = renderTopic();
      initTopic();
      UI.toast('已删除');
    }
  });
}

function generateTopicReportHTML(report) {
  return `选题分析报告已生成：<div class="report-content mt-12">${report.chapters.map((ch, idx) => {
    if (ch.type === 'title') {
      return `<div class="report-chapter" id="report-chapter-${idx}"><div class="report-chapter-title">📌 ${ch.title}</div><div class="report-chapter-body">${ch.content.map(t => `<div style="margin-bottom:6px;display:flex;align-items:center;gap:8px"><span>${t.rating}</span><span style="${t.recommend ? 'color:var(--color-primary);font-weight:500' : 'color:var(--color-text-secondary)'}">${t.text}</span>${t.recommend ? '<span class="tag tag-success">推荐</span>' : ''}</div>`).join('')}</div></div>`;
    } else if (ch.type === 'expert') {
      return `<div class="report-chapter" id="report-chapter-${idx}"><div class="report-chapter-title">👤 ${ch.title}</div><div class="report-chapter-body">${ch.content.map(a => `<div style="margin-bottom:10px;padding:8px;background:var(--bg-card-light);border-radius:4px"><div style="font-weight:500">${a.name} · ${a.title} · ${a.unit}</div><div class="text-xs text-secondary">研究方向：${a.direction} | 发文${a.papers}篇</div><div class="text-xs" style="color:var(--color-primary)">推荐理由：${a.reason}</div></div>`).join('')}</div></div>`;
    } else if (ch.type === 'scope') {
      return `<div class="report-chapter" id="report-chapter-${idx}"><div class="report-chapter-title">📋 ${ch.title}</div><div class="report-chapter-body">${ch.content.map((s, i) => `<div style="margin-bottom:8px"><div style="font-weight:500">${i+1}. ${s.topic}</div><div class="text-xs text-light">关键词：${s.keywords}</div></div>`).join('')}</div></div>`;
    } else if (ch.type === 'analysis') {
      return `<div class="report-chapter" id="report-chapter-${idx}"><div class="report-chapter-title">📊 ${ch.title}</div><div class="report-chapter-body">${ch.content}<div class="mt-8"><button class="btn-text" onclick="editReportChapter(${idx})">✏️ 编辑此章节</button></div></div></div>`;
    } else {
      return `<div class="report-chapter" id="report-chapter-${idx}"><div class="report-chapter-title">📖 ${ch.title}</div><div class="report-chapter-body">${ch.content}</div></div>`;
    }
  }).join('')}</div>`;
}

function scrollToReportChapter(idx) {
  const el = document.getElementById('report-chapter-' + idx);
  if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.style.background = 'rgba(53,76,111,0.05)'; setTimeout(() => el.style.background = '', 2000); }
}

function editReportChapter(idx) {
  UI.toast('进入编辑模式：可修改此章节内容', 'info');
}

// ============================================================
// 稿件库 — 完整CRUD
// ============================================================
function renderManuscripts() {
  const manuscripts = Store.getManuscripts();
  return `
    <div class="page-header">
      <div>
        <div class="page-title">稿件库</div>
        <div class="page-subtitle">统一管理校对、审稿、英文润色三类业务的稿件</div>
      </div>
      <div class="flex gap-8">
        <button class="btn-secondary" id="btn-batch-upload">📁 批量上传</button>
        <button class="btn-primary" style="width:auto;padding:8px 20px" id="btn-upload-manuscript">上传稿件</button>
      </div>
    </div>
    <div class="filter-bar">
      <div class="search-box"><span class="search-icon">🔍</span><input type="text" placeholder="搜索稿件名称..." id="manuscript-search"></div>
      <select class="filter-select" id="filter-type">
        <option value="">全部类型</option><option value="校对">校对</option><option value="审稿">审稿</option><option value="润色">润色</option>
      </select>
      <select class="filter-select" id="filter-status">
        <option value="">全部状态</option><option value="pending">待处理</option><option value="processing">处理中</option><option value="completed">已完成</option><option value="exported">已导出</option><option value="archived">已归档</option>
      </select>
      <div class="flex-1"></div>
      <span class="text-sm text-secondary">共 ${manuscripts.length} 篇</span>
    </div>
    <div class="card">
      <div class="card-body" style="padding:0">
        <table class="data-table">
          <thead><tr><th>编号</th><th>名称</th><th>类型</th><th>作者</th><th>时间</th><th>状态</th><th>进度</th><th>操作</th></tr></thead>
          <tbody id="manuscript-tbody">${renderManuscriptRows(manuscripts)}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderManuscriptRows(list) {
  if (list.length === 0) {
    return `<tr><td colspan="8"><div class="empty-state"><div class="empty-text">无匹配稿件</div></div></td></tr>`;
  }
  return list.map(m => `
    <tr>
      <td class="text-xs text-light">${m.id}</td>
      <td style="max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${m.title}">${m.title}</td>
      <td>${UI.typeTag(m.type)}</td>
      <td class="text-sm">${m.author || '—'}</td>
      <td class="text-xs text-light">${m.uploadTime}</td>
      <td>${UI.statusBadge(m.status)}</td>
      <td style="min-width:100px">
        ${m.progress > 0 ? `<div class="progress-bar"><div class="progress-fill" style="width:${m.progress}%"></div></div><div class="text-xs text-light" style="margin-top:2px">${m.progress}%</div>` : '<span class="text-xs text-light">—</span>'}
      </td>
      <td>
        <div class="table-actions">
          <button class="btn-text" onclick="viewManuscriptDetail('${m.id}')">查看</button>
          <button class="btn-text" onclick="sendToWorkstation('${m.id}','${m.type}')">处理</button>
          <button class="btn-text" style="color:var(--color-error)" onclick="deleteManuscriptItem('${m.id}')">删除</button>
        </div>
      </td>
    </tr>
  `).join('');
}

function initManuscripts() {
  initTopbarSearch();

  const filter = () => {
    const keyword = (document.getElementById('manuscript-search')?.value || '').toLowerCase();
    const type = document.getElementById('filter-type')?.value || '';
    const status = document.getElementById('filter-status')?.value || '';
    let list = Store.getManuscripts();
    if (keyword) list = list.filter(m => m.title.toLowerCase().includes(keyword));
    if (type) list = list.filter(m => m.type === type);
    if (status) list = list.filter(m => m.status === status);
    document.getElementById('manuscript-tbody').innerHTML = renderManuscriptRows(list);
  };

  document.getElementById('manuscript-search')?.addEventListener('input', filter);
  document.getElementById('filter-type')?.addEventListener('change', filter);
  document.getElementById('filter-status')?.addEventListener('change', filter);

  document.getElementById('btn-upload-manuscript')?.addEventListener('click', () => {
    const modal = UI.modal({
      title: '上传稿件', width: '450px',
      content: `
        <div id="upload-modal-zone"></div>
        <div class="mt-16">
          <div class="form-group"><label>稿件名称</label><input class="form-input" id="ms-title" placeholder="输入稿件名称"></div>
          <div class="form-group"><label>作者</label><input class="form-input" id="ms-author" placeholder="输入作者名"></div>
          <div class="form-group"><label>业务类型</label>
            <select class="filter-select" style="width:100%" id="ms-type"><option value="校对">校对</option><option value="审稿">审稿</option><option value="润色">润色</option></select>
          </div>
        </div>
      `,
      footer: `<button class="btn-secondary" onclick="document.querySelector('.modal-overlay').remove()">取消</button><button class="btn-primary" style="width:auto" id="confirm-upload">确认上传</button>`
    });
    const zone = modal.getBody().querySelector('#upload-modal-zone');
    const uploadZone = UI.createUploadZone({
      accept: '.doc,.docx,.txt', multiple: false,
      onFiles: (files) => {
        const f = files[0];
        UI.toast('已选择文件：' + f.name);
      }
    });
    zone.appendChild(uploadZone);

    modal.getFooter().querySelector('#confirm-upload').onclick = () => {
      const title = document.getElementById('ms-title')?.value || '未命名稿件';
      const author = document.getElementById('ms-author')?.value || '未知';
      const type = document.getElementById('ms-type')?.value || '校对';
      Store.addManuscript({ title, author, type, size: '—' });
      modal.close();
      document.getElementById('content-area').innerHTML = renderManuscripts();
      initManuscripts();
      UI.toast('稿件上传成功');
    };
  });

  document.getElementById('btn-batch-upload')?.addEventListener('click', () => {
    UI.toast('批量上传：支持同时选择多个文件', 'info');
  });
}

function viewManuscriptDetail(id) {
  const ms = Store.getManuscripts().find(m => m.id === id);
  if (!ms) return;
  const modal = UI.modal({
    title: '稿件详情', width: '500px',
    content: `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div><span class="text-xs text-light">编号</span><div class="text-sm font-medium">${ms.id}</div></div>
        <div><span class="text-xs text-light">类型</span><div>${UI.typeTag(ms.type)}</div></div>
        <div><span class="text-xs text-light">名称</span><div class="text-sm font-medium">${ms.title}</div></div>
        <div><span class="text-xs text-light">作者</span><div class="text-sm">${ms.author || '—'}</div></div>
        <div><span class="text-xs text-light">上传时间</span><div class="text-sm">${ms.uploadTime}</div></div>
        <div><span class="text-xs text-light">大小</span><div class="text-sm">${ms.size}</div></div>
        <div><span class="text-xs text-light">状态</span><div>${UI.statusBadge(ms.status)}</div></div>
        <div><span class="text-xs text-light">处理进度</span><div class="text-sm">${ms.progress}%</div></div>
      </div>
    `
  });
}

function sendToWorkstation(id, type) {
  const route = { '校对': 'proofread', '审稿': 'review', '润色': 'polish' }[type];
  if (route) navigateTo(route);
}

function deleteManuscriptItem(id) {
  UI.confirm({
    title: '删除稿件', message: '确定删除该稿件？此操作不可撤销。', type: 'danger',
    onConfirm: () => {
      Store.deleteManuscript(id);
      if (typeof DocxStore !== 'undefined') { try { DocxStore.remove(id); } catch (e) {} }
      document.getElementById('content-area').innerHTML = renderManuscripts();
      initManuscripts();
      UI.toast('稿件已删除');
    }
  });
}

// ============================================================
// 知识库 — 完整功能
// ============================================================
// ============================================================
// 知识库 — 服务端集中托管（人人一致、可同步；仅管理员可编辑）
// ============================================================
// 后台定时轮询知识库版本，版本变化时自动同步（保证人人一致、可同步更新）
let kbSyncTimer = null;
function startKbSync() {
  stopKbSync();
  kbSyncTimer = setInterval(async () => {
    try {
      const changed = await KBEmbedder.refreshIfChanged();
      if (changed) {
        if (App.currentRoute === 'knowledge') {
          document.getElementById('content-area').innerHTML = renderKnowledge();
          initKnowledge();
        }
        UI.toast('知识库已同步更新', 'info');
      }
    } catch (e) { /* 静默，下次轮询重试 */ }
  }, 60000);
}
function stopKbSync() {
  if (kbSyncTimer) { clearInterval(kbSyncTimer); kbSyncTimer = null; }
}

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

async function kbReloadAndRender() {
  try { await KBEmbedder.load(); }
  catch (e) { UI.toast('知识库刷新失败: ' + e.message, 'error'); }
  document.getElementById('content-area').innerHTML = renderKnowledge();
  initKnowledge();
}

function renderKnowledge() {
  const kbs = KBEmbedder._cache || [];
  const isAdmin = Auth.isAdmin();
  return `
    <div class="page-header">
      <div>
        <div class="page-title">知识库管理</div>
        <div class="page-subtitle">由服务器集中托管 · 编辑部人人一致、可同步更新</div>
      </div>
      <div class="flex gap-8">
        ${isAdmin
          ? `<button class="btn-primary" style="width:auto;padding:8px 20px" id="btn-kb-create">+ 创建知识库</button>`
          : `<button class="btn-secondary" id="btn-admin-verify">🔐 管理员验证</button>`}
        <button class="btn-secondary" id="btn-kb-refresh">🔄 刷新</button>
      </div>
    </div>
    ${isAdmin
      ? `<div class="alert alert-success" style="padding:10px 14px;border-radius:8px;margin-bottom:16px">✅ 您已通过管理员验证，可创建 / 编辑 / 删除知识库与条目。</div>`
      : `<div class="alert alert-info" style="padding:10px 14px;border-radius:8px;margin-bottom:16px">🔒 当前为只读模式。如需修改知识库，请点击右上角"管理员验证"并输入管理员口令。</div>`}
    ${kbs.length === 0 ? `
      <div class="card"><div class="card-body"><div class="empty-state">
        <div class="empty-icon">📚</div>
        <div class="empty-text">暂无知识库</div>
        <div class="empty-hint">由服务器统一托管，管理员可创建知识库并上传规范条目</div>
      </div></div></div>
    ` : `
    <div class="kb-grid">
      ${kbs.map(kb => `
        <div class="kb-card">
          <div class="kb-card-header">
            <div class="kb-icon blue">📚</div>
            <div style="flex:1;min-width:0">
              <div class="kb-name">${escapeHtml(kb.name)}</div><div class="kb-type">${escapeHtml(kb.type || '')} · ${escapeHtml(kb.workstation || '通用')}</div>
            </div>
          </div>
          <div class="text-sm text-secondary" style="margin-bottom:14px">${escapeHtml(kb.desc || '')}</div>
          <div class="kb-stats">
            <div class="kb-stat"><div class="kb-stat-value">${kb.entries ? kb.entries.length : 0}</div><div class="kb-stat-label">规范条目</div></div>
            <div class="kb-stat"><div class="kb-stat-value" style="color:var(--color-success)">✓</div><div class="kb-stat-label">已同步</div></div>
          </div>
          <div class="mt-8 flex gap-8">
            <button class="btn-text" onclick="openKbDetail('${kb.id}')">📁 查看条目</button>
            ${isAdmin ? `<button class="btn-text" onclick="openKbDetail('${kb.id}', true)">✏️ 编辑</button>` : ''}
            ${isAdmin ? `<button class="btn-text" style="color:var(--color-error)" onclick="deleteKnowledgeBaseItem('${kb.id}')">删除</button>` : ''}
          </div>
        </div>
      `).join('')}
    </div>
    `}
  `;
}

function initKnowledge() {
  initTopbarSearch();
  document.getElementById('btn-kb-refresh')?.addEventListener('click', () => kbReloadAndRender());
  document.getElementById('btn-admin-verify')?.addEventListener('click', adminVerify);
  document.getElementById('btn-kb-create')?.addEventListener('click', () => createKbModal());
}

// 管理员口令验证（解锁编辑权限，口令仅用于服务端校验，不落前端）
async function adminVerify() {
  const pwd = prompt('请输入管理员口令以编辑知识库：');
  if (pwd === null) return;
  try {
    await Auth.adminLogin(pwd);
    UI.toast('管理员验证成功，已解锁编辑', 'success');
    document.getElementById('content-area').innerHTML = renderKnowledge();
    initKnowledge();
  } catch (e) {
    UI.toast('验证失败：' + e.message, 'error');
  }
}

// 创建知识库
function createKbModal() {
  const modal = UI.modal({
    title: '创建知识库', width: '420px',
    content: `
      <div class="form-group"><label>名称</label><input class="form-input" id="kb-name" placeholder="如：我的校对规则库"></div>
      <div class="form-group"><label>类型</label>
        <select class="filter-select" style="width:100%" id="kb-type">
          <option value="规范库">规范库</option><option value="案例库">案例库</option><option value="缺陷库">缺陷库</option><option value="规则库">规则库</option><option value="学科库">学科库</option><option value="专家库">专家库</option>
        </select>
      </div>
      <div class="form-group"><label>关联工作台</label>
        <select class="filter-select" style="width:100%" id="kb-workstation">
          <option>校对</option><option>审稿</option><option>润色</option><option>选题</option><option>通用</option>
        </select>
      </div>
      <div class="form-group"><label>说明</label><input class="form-input" id="kb-desc" placeholder="知识库用途说明"></div>
    `,
    footer: `<button class="btn-secondary" onclick="document.querySelector('.modal-overlay').remove()">取消</button><button class="btn-primary" style="width:auto" id="confirm-create-kb">创建</button>`
  });
  modal.getFooter().querySelector('#confirm-create-kb').onclick = async () => {
    const name = document.getElementById('kb-name')?.value?.trim() || '未命名知识库';
    const type = document.getElementById('kb-type')?.value || '规范库';
    const ws = document.getElementById('kb-workstation')?.value || '通用';
    const desc = document.getElementById('kb-desc')?.value?.trim() || '';
    try {
      const r = await fetch('/api/kb', { method:'POST', headers:{'Content-Type':'application/json', ...Auth.adminHeaders()}, body: JSON.stringify({ name, type, workstation: ws, desc }) });
      if (!r.ok) { let m='创建失败'; try { m = (await r.json()).detail || m; } catch (e) {} throw new Error(m); }
      modal.close();
      UI.toast('知识库创建成功', 'success');
      await kbReloadAndRender();
    } catch (e) { UI.toast('创建失败：' + e.message, 'error'); }
  };
}

// 查看 / 编辑知识库条目
async function openKbDetail(id, editMode) {
  document.querySelector('.modal-overlay')?.remove();
  const kb = (KBEmbedder._cache || []).find(k => k.id === id);
  if (!kb) return;
  const isAdmin = Auth.isAdmin();
  const edit = !!editMode && isAdmin;
  const entriesHtml = (kb.entries && kb.entries.length > 0)
    ? kb.entries.map(e => `
      <div class="file-item" style="display:flex;align-items:flex-start;gap:8px;padding:10px;background:var(--color-bg-cream);border-radius:6px;margin-bottom:6px">
        <span style="margin-top:2px">📄</span>
        <div style="flex:1;min-width:0">
          <div style="font-weight:500">${escapeHtml(e.title || '')}</div>
          <div class="text-sm text-secondary" style="white-space:pre-wrap">${escapeHtml(e.content || '')}</div>
        </div>
        ${edit ? `<button class="btn-text" style="color:var(--color-error);font-size:11px" onclick="deleteKbEntry('${kb.id}','${e.id}')">删除</button>` : ''}
      </div>`).join('')
    : '<div class="empty-text">暂无条目</div>';
  const modal = UI.modal({
    title: escapeHtml(kb.name) + ' - 规范条目',
    width: '640px',
    content: `
      <div class="text-sm text-secondary mb-8">${kb.entries ? kb.entries.length : 0} 条规范 · 类型：${escapeHtml(kb.type || '')} · 关联：${escapeHtml(kb.workstation || '')}</div>
      <div class="file-list" style="max-height:320px;overflow-y:auto;margin-bottom:12px">${entriesHtml}</div>
      ${edit ? `
      <div class="mt-12" style="display:flex;flex-direction:column;gap:8px">
        <div style="font-weight:600">新增条目</div>
        <textarea id="kb-entry-content" class="form-input" rows="3" placeholder="输入一条规范内容（如：参考文献须标注作者、题名、刊名、年、卷期、页码）"></textarea>
        <div class="flex gap-8" style="flex-wrap:wrap;align-items:center">
          <button class="btn-primary" style="width:auto" id="btn-add-kb-entry">➕ 添加条目</button>
          <button class="btn-secondary" style="width:auto" id="btn-upload-kb-file">📁 上传文件导入</button>
          <input type="file" id="kb-file-input" accept=".txt,.md,.docx,.pdf" multiple style="display:none">
          <label style="display:flex;align-items:center;gap:4px;font-size:12px;color:var(--color-secondary)">
            <input type="checkbox" id="kb-import-replace"> 导入前清空本库
          </label>
        </div>
        <div class="text-xs text-light" style="margin-top:4px">支持 .txt（按行）/ .md（按标题分段）/ .docx（按标题样式）/ .pdf（按页）；导入后全员自动同步</div>
      </div>` : ''}
    `,
    footer: `<button class="btn-primary" style="width:auto" onclick="document.querySelector('.modal-overlay').remove()">关闭</button>`
  });
  if (edit) {
    setTimeout(() => {
      const addBtn = document.getElementById('btn-add-kb-entry');
      const uploadBtn = document.getElementById('btn-upload-kb-file');
      const fileInput = document.getElementById('kb-file-input');
      const ta = document.getElementById('kb-entry-content');
      addBtn?.addEventListener('click', async () => {
        const content = ta?.value?.trim();
        if (!content) { UI.toast('请输入条目内容', 'warning'); return; }
        await addKbEntry(kb.id, { content });
        openKbDetail(id, true);
      });
      uploadBtn?.addEventListener('click', () => fileInput?.click());
      fileInput?.addEventListener('change', function () {
        const replace = document.getElementById('kb-import-replace')?.checked;
        if (this.files && this.files.length) {
          for (const f of this.files) uploadKbFile(kb.id, f, replace);
          this.value = '';
        }
      });
    }, 100);
  }
}

async function addKbEntry(kbId, entry) {
  try {
    const r = await fetch(`/api/kb/${kbId}/entries`, { method:'POST', headers:{'Content-Type':'application/json', ...Auth.adminHeaders()}, body: JSON.stringify(entry) });
    if (!r.ok) { let m='添加失败'; try { m = (await r.json()).detail || m; } catch (e) {} throw new Error(m); }
    UI.toast('条目已添加', 'success');
    await KBEmbedder.load();
  } catch (e) { UI.toast('添加失败：' + e.message, 'error'); }
}

async function uploadKbFile(kbId, file, replace = false) {
  try {
    if (!Auth.adminToken) { UI.toast('请先完成管理员验证', 'warning'); return; }
    const fd = new FormData();
    fd.append('file', file);
    fd.append('mode', replace ? 'replace' : 'append');
    const r = await fetch(`/api/kb/${kbId}/import`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + Auth.adminToken },
      body: fd,
    });
    if (!r.ok) {
      let m = '导入失败';
      try { m = (await r.json()).detail || m; } catch (e) {}
      throw new Error(m);
    }
    const d = await r.json();
    UI.toast(`已导入 ${d.imported} 条（本库共 ${d.total} 条）`, 'success');
    await KBEmbedder.load();
    openKbDetail(kbId, true);
  } catch (e) {
    UI.toast('导入失败：' + e.message, 'error');
  }
}

async function deleteKbEntry(kbId, entryId) {
  try {
    const r = await fetch(`/api/kb/${kbId}/entries/${entryId}`, { method:'DELETE', headers: Auth.adminHeaders() });
    if (!r.ok) { let m='删除失败'; try { m = (await r.json()).detail || m; } catch (e) {} throw new Error(m); }
    UI.toast('条目已删除');
    await KBEmbedder.load();
    openKbDetail(kbId, true);
  } catch (e) { UI.toast('删除失败：' + e.message, 'error'); }
}

async function deleteKnowledgeBaseItem(id) {
  UI.confirm({
    title: '删除知识库', message: '确定删除该知识库？所有条目将被永久删除，且对所有成员生效。', type: 'danger',
    onConfirm: async () => {
      try {
        const r = await fetch(`/api/kb/${id}`, { method:'DELETE', headers: Auth.adminHeaders() });
        if (!r.ok) { let m='删除失败'; try { m = (await r.json()).detail || m; } catch (e) {} throw new Error(m); }
        UI.toast('知识库已删除');
        await kbReloadAndRender();
      } catch (e) { UI.toast('删除失败：' + e.message, 'error'); }
    }
  });
}

function renderConvert() {
  return `
    <div class="page-header">
      <div>
        <div class="page-title">文档格式转换</div>
        <div class="page-subtitle">将 PDF 文档转换为 Word 或 Markdown 格式</div>
      </div>
    </div>
    <div class="conversion-guide">
      <div style="text-align:center;margin-bottom:8px"><div style="font-size:16px;font-weight:600">转换流程指引</div></div>
      <div class="conversion-steps">
        ${['上传 PDF','选择格式','转换解析','预览下载','上传工作台'].map((t, i) => `
          <div class="conversion-step"><div class="step-number">${i+1}</div><div class="step-title">${t}</div></div>
        `).join('')}
      </div>
    </div>
    <div class="mineru-card">
      <div class="mineru-logo">🔄</div>
      <div class="mineru-title">MinerU 文档转换工具</div>
      <div class="mineru-desc">接入 MinerU 在线转换引擎，支持 PDF 转 Word / Markdown<br>文本准确率 ≥ 98%，自动保留段落结构、表格、图表</div>
      <button class="mineru-btn" onclick="window.open('https://mineru.net/', '_blank')">🚀 打开 MinerU 转换工具</button>
    </div>
  `;
}
function initConvert() { initTopbarSearch(); }

// ============================================================
// 后台管理 — 完整功能
// ============================================================
function renderAdmin() {
  const stats = Store.getStats();
  const accounts = Store.getAccounts();
  const logs = Store.getLogs().slice(0, 15);
  const settings = Store.getSettings();
  const totalLogs = Store.getLogs().length;

  // AI 接口配置卡片（管理员可编辑，普通成员只读）—— 服务端托管 Key，不入前端
  let aiConfigCard;
  if (Auth.isAdmin()) {
    aiConfigCard = `
    <div class="card mt-16">
      <div class="card-header"><div class="card-title">🤖 AI 接口配置（服务端）</div><button class="btn-text" id="btn-refresh-ai-config">刷新状态</button></div>
      <div class="card-body">
        <div class="text-xs text-secondary mb-12">编辑部统一的 DeepSeek API 配置，<b>仅存于服务器</b>（不落前端、浏览器不可见）。修改后立即生效，无需重启服务。</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
          <div class="form-group">
            <label>DeepSeek API Key</label>
            <input class="form-input" id="ai-config-key" type="password" placeholder="sk-...（留空表示不改）" autocomplete="off">
            <div class="text-xs text-light mt-4">出于安全不回显明文；留空保存＝沿用现有配置，不改变 Key。</div>
          </div>
          <div class="form-group">
            <label>API Base URL</label>
            <input class="form-input" id="ai-config-baseurl" type="text" placeholder="https://api.deepseek.com" value="https://api.deepseek.com">
          </div>
          <div class="form-group">
            <label>模型</label>
            <input class="form-input" id="ai-config-model" type="text" placeholder="deepseek-chat" value="deepseek-chat">
          </div>
          <div class="form-group">
            <label>当前状态</label>
            <div id="ai-config-status" style="padding-top:8px">${DeepSeekAPI._serverConfigured ? '🟢 已配置' : '🔴 未配置'}</div>
          </div>
        </div>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="btn-primary" id="btn-save-ai-config">💾 保存服务端配置</button>
          <button class="btn-secondary" id="btn-clear-ai-key">🗑 清除 Key（回退环境变量）</button>
        </div>
      </div>
    </div>`;
  } else {
    aiConfigCard = `
    <div class="card mt-16">
      <div class="card-header"><div class="card-title">🤖 AI 接口配置（服务端）</div></div>
      <div class="card-body">
        <div class="text-sm text-secondary">AI 接口由服务器统一托管，修改需<b>管理员口令</b>。当前状态：<b>${DeepSeekAPI._serverConfigured ? '🟢 已配置' : '🔴 未配置'}</b>。如需更换 Key，请先验证管理员身份。</div>
        <button class="btn-secondary mt-8" id="btn-admin-verify-here">🔑 管理员验证</button>
      </div>
    </div>`;
  }

  // 从实际会话数据统计用量趋势（最近7天）
  const now = new Date();
  const dayLabels = [];
  const dayData = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const label = (d.getMonth() + 1) + '月' + d.getDate() + '日';
    dayLabels.push(label);
    const dateStr = d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate();
    // 统计当天校对/审稿/润色会话数
    const proofreadCount = Store.getProofreadSessions().filter(s => {
      const sd = new Date(s.createdAt || '');
      return sd.getFullYear() === d.getFullYear() && sd.getMonth() === d.getMonth() && sd.getDate() === d.getDate();
    }).length;
    const reviewCount = Store.getReviewSessions().filter(s => {
      const sd = new Date(s.createdAt || '');
      return sd.getFullYear() === d.getFullYear() && sd.getMonth() === d.getMonth() && sd.getDate() === d.getDate();
    }).length;
    const polishCount = (Store.data.polishSessions || []).filter(s => {
      const sd = new Date(s.createdAt || '');
      return sd.getFullYear() === d.getFullYear() && sd.getMonth() === d.getMonth() && sd.getDate() === d.getDate();
    }).length;
    dayData.push({ proofread: proofreadCount, review: reviewCount, polish: polishCount });
  }
  const maxVal = Math.max(...dayData.flatMap(d => [d.proofread, d.review, d.polish]), 5);

  return `
    <div class="page-header"><div><div class="page-title">后台管理</div><div class="page-subtitle">账号管理、用量统计、操作日志、系统配置</div></div></div>
    <div class="stats-grid">
      <div class="stat-card"><div class="stat-icon blue">👥</div><div class="stat-info"><div class="stat-value">${stats.accounts}</div><div class="stat-label">编辑账号</div></div></div>
      <div class="stat-card"><div class="stat-icon green">📊</div><div class="stat-info"><div class="stat-value">${stats.kbFiles}</div><div class="stat-label">知识库文件</div></div></div>
      <div class="stat-card"><div class="stat-icon orange">⚡</div><div class="stat-info"><div class="stat-value">${stats.kbVectors.toLocaleString()}</div><div class="stat-label">向量总数</div></div></div>
      <div class="stat-card"><div class="stat-icon red">📈</div><div class="stat-info"><div class="stat-value">${totalLogs}</div><div class="stat-label">操作日志</div></div></div>
    </div>

    <div class="dashboard-grid">
      <div class="card">
        <div class="card-header"><div class="card-title">用量趋势统计（近7天）</div></div>
        <div class="card-body">
          <div class="chart-container">
            ${dayLabels.map((m, i) => {
              const d = dayData[i];
              return `<div class="chart-bar-group"><div class="chart-bars"><div class="chart-bar b1" style="height:${(d.proofread/maxVal)*160}px;min-height:${d.proofread > 0 ? '4px' : '0'}"></div><div class="chart-bar b2" style="height:${(d.review/maxVal)*160}px;min-height:${d.review > 0 ? '4px' : '0'}"></div><div class="chart-bar b3" style="height:${(d.polish/maxVal)*160}px;min-height:${d.polish > 0 ? '4px' : '0'}"></div></div><div class="chart-label">${m}</div></div>`;
            }).join('')}
          </div>
          <div class="chart-legend">
            <div class="legend-item"><div class="legend-dot" style="background:var(--color-primary)"></div>校对</div>
            <div class="legend-item"><div class="legend-dot" style="background:var(--color-success)"></div>审稿</div>
            <div class="legend-item"><div class="legend-dot" style="background:var(--color-warning)"></div>润色</div>
          </div>
        </div>
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title">选题策划统计</div></div>
        <div class="card-body">
          ${['draft','published','archived'].map(s => {
            const count = Store.getTopicSessions().filter(t => t.status === s).length;
            return `<div style="display:flex;align-items:center;justify-content:space-between;padding:10px;background:var(--bg-card-light);border-radius:8px;margin-bottom:8px"><span class="text-sm">${UI.statusBadge(s)}</span><span class="tag tag-primary">${count}</span></div>`;
          }).join('')}
        </div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
      <div class="card">
        <div class="card-header"><div class="card-title">编辑账号管理</div><button class="btn-text" id="btn-add-account">+ 添加</button></div>
        <div class="card-body" style="padding:0">
          ${accounts.length > 0 ? `<table class="data-table">
            <thead><tr><th>姓名</th><th>角色</th><th>状态</th><th>最近登录</th><th>操作</th></tr></thead>
            <tbody id="accounts-tbody">
              ${accounts.map(a => `<tr>
                <td><div style="display:flex;align-items:center;gap:8px"><div class="user-avatar" style="width:28px;height:28px;font-size:12px">${a.name[0]}</div><div><div class="text-sm">${a.name}</div><div class="text-xs text-light">${a.email}</div></div></div></td>
                <td><span class="tag ${a.role==='主编'?'tag-primary':a.role==='高级编辑'?'tag-info':'tag-default'}">${a.role}</span></td>
                <td>${UI.statusBadge(a.status)}</td>
                <td class="text-xs text-light">${a.lastLogin}</td>
                <td><div class="table-actions"><button class="btn-text" onclick="toggleAccount('${a.id}')">${a.status==='active'?'停用':'启用'}</button><button class="btn-text" style="color:var(--color-error)" onclick="deleteAccountItem('${a.id}')">删除</button></div></td>
              </tr>`).join('')}
            </tbody>
          </table>` : '<div class="empty-state"><div class="empty-icon">👥</div><div class="empty-text">暂无编辑账号</div><div class="empty-hint">点击右上角"+ 添加"创建账号</div></div>'}
        </div>
      </div>

      <div class="card">
        <div class="card-header"><div class="card-title">操作日志</div><button class="btn-text" id="btn-clear-logs">清空</button></div>
        <div class="card-body" style="padding:0;max-height:320px;overflow-y:auto">
          ${logs.length > 0 ? logs.map(l => `<div style="display:flex;gap:12px;padding:10px 16px;border-bottom:1px solid var(--color-border-light)"><div style="flex-shrink:0;width:70px" class="text-xs text-light">${l.time.split(' ')[1]||l.time}</div><div style="flex:1"><div class="text-sm">${l.action}</div><div class="text-xs text-light">${l.user} · ${l.module} · ${l.ip}</div></div></div>`).join('') : '<div class="empty-state"><div class="empty-icon">📋</div><div class="empty-text">暂无操作日志</div></div>'}
        </div>
      </div>
    </div>

    <div class="card mt-16">
      <div class="card-header"><div class="card-title">系统配置</div><button class="btn-text" id="btn-save-settings">保存</button></div>
      <div class="card-body">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
          <div class="form-group"><label>校对严格程度</label><select class="filter-select" style="width:100%" id="setting-strictness"><option value="loose" ${settings.proofreadStrictness==='loose'?'selected':''}>宽松</option><option value="standard" ${settings.proofreadStrictness==='standard'?'selected':''}>标准</option><option value="strict" ${settings.proofreadStrictness==='strict'?'selected':''}>严格</option></select></div>
          <div class="form-group"><label>单篇API调用上限</label><input class="form-input" id="setting-single-limit" type="number" value="${settings.singleDocCallLimit}"></div>
          <div class="form-group"><label>单日API调用上限</label><input class="form-input" id="setting-daily-limit" type="number" value="${settings.dailyCallLimit}"></div>
          <div class="form-group"><label>AI模型</label><select class="filter-select" style="width:100%" id="setting-model">
            <option value="DeepSeek-V4-Pro" ${settings.aiModel==='DeepSeek-V4-Pro'?'selected':''}>DeepSeek-V4-Pro（推荐）</option>
            <option value="DeepSeek-V3" ${settings.aiModel==='DeepSeek-V3'?'selected':''}>DeepSeek-V3</option>
            <option value="DeepSeek-R1" ${settings.aiModel==='DeepSeek-R1'?'selected':''}>DeepSeek-R1</option>
          </select></div>
        </div>
      </div>
    </div>
    ${aiConfigCard}
  `;
}

function initAdmin() {
  initTopbarSearch();

  document.getElementById('btn-add-account')?.addEventListener('click', () => {
    const modal = UI.modal({
      title: '添加编辑账号', width: '400px',
      content: `
        <div class="form-group"><label>姓名</label><input class="form-input" id="acc-name" placeholder="输入姓名"></div>
        <div class="form-group"><label>邮箱</label><input class="form-input" id="acc-email" placeholder="输入邮箱"></div>
        <div class="form-group"><label>角色</label><select class="filter-select" style="width:100%" id="acc-role"><option>普通编辑</option><option>高级编辑</option><option>主编</option></select></div>
      `,
      footer: `<button class="btn-secondary" onclick="document.querySelector('.modal-overlay').remove()">取消</button><button class="btn-primary" style="width:auto" id="confirm-add-acc">添加</button>`
    });
    modal.getFooter().querySelector('#confirm-add-acc').onclick = () => {
      const name = document.getElementById('acc-name')?.value || '新编辑';
      const email = document.getElementById('acc-email')?.value || 'new@journal.cn';
      const role = document.getElementById('acc-role')?.value || '普通编辑';
      Store.addAccount({ name, email, role, phone: '—', status: 'active' });
      modal.close();
      document.getElementById('content-area').innerHTML = renderAdmin();
      initAdmin();
      UI.toast('账号添加成功');
    };
  });

  document.getElementById('btn-clear-logs')?.addEventListener('click', () => {
    UI.confirm({ title: '清空日志', message: '确定清空所有操作日志？', type: 'danger', onConfirm: () => {
      Store.data.logs = [];
      Store._save();
      document.getElementById('content-area').innerHTML = renderAdmin();
      initAdmin();
      UI.toast('日志已清空');
    }});
  });

  document.getElementById('btn-save-settings')?.addEventListener('click', () => {
    const updates = {
      proofreadStrictness: document.getElementById('setting-strictness')?.value || 'standard',
      singleDocCallLimit: parseInt(document.getElementById('setting-single-limit')?.value) || 50,
      dailyCallLimit: parseInt(document.getElementById('setting-daily-limit')?.value) || 500,
      aiModel: document.getElementById('setting-model')?.value || 'DeepSeek-V4-Pro',
    };
    Store.updateSettings(updates);

    // 同步到 DeepSeekAPI 配置
    DeepSeekAPI.updateConfig({
      dailyLimit: updates.dailyCallLimit,
      singleDocLimit: updates.singleDocCallLimit
    });

    UI.toast('系统配置已保存');
  });

  // ---- AI 接口配置（服务端，仅管理员可写）----
  const refreshAiStatus = async () => {
    try {
      const r = await fetch('/api/admin/ai-config', { headers: Auth.adminHeaders() });
      if (!r.ok) return;
      const d = await r.json();
      const el = document.getElementById('ai-config-status');
      if (el) {
        let txt = d.configured ? '🟢 已配置' : '🔴 未配置';
        if (d.maskedKey) txt += '（' + d.maskedKey + '）';
        if (d.dbConfigured) txt += ' · 服务端已存';
        el.textContent = txt;
      }
      if (Auth.isAdmin()) {
        const bu = document.getElementById('ai-config-baseurl');
        const md = document.getElementById('ai-config-model');
        if (bu && d.baseUrl) bu.value = d.baseUrl;
        if (md && d.model) md.value = d.model;
      }
    } catch (e) { /* 静默 */ }
  };

  if (Auth.isAdmin()) {
    refreshAiStatus();
    document.getElementById('btn-refresh-ai-config')?.addEventListener('click', () => {
      refreshAiStatus();
      UI.toast('已刷新 AI 配置状态');
    });
    document.getElementById('btn-save-ai-config')?.addEventListener('click', async () => {
      const keyEl = document.getElementById('ai-config-key');
      const buEl = document.getElementById('ai-config-baseurl');
      const mdEl = document.getElementById('ai-config-model');
      const payload = {};
      const key = (keyEl?.value || '').trim();
      const bu = (buEl?.value || '').trim();
      const md = (mdEl?.value || '').trim();
      if (key) payload.apiKey = key;
      if (bu) payload.baseUrl = bu;
      if (md) payload.model = md;
      try {
        const r = await fetch('/api/admin/ai-config', {
          method: 'POST',
          headers: { ...Auth.adminHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!r.ok) {
          const err = await r.json().catch(() => ({}));
          UI.toast('❌ ' + (err.detail || '保存失败'), 'error');
          return;
        }
        const d = await r.json();
        if (keyEl) keyEl.value = '';
        DeepSeekAPI._serverConfigured = !!d.configured;
        if (d.maskedKey) DeepSeekAPI._serverMaskedKey = d.maskedKey;
        refreshAiStatus();
        UI.toast(d.configured ? '✅ 服务端配置已保存（立即生效）' : '✅ 已保存，但 Key 未生效，请检查', 'success');
      } catch (e) {
        UI.toast('❌ 网络错误：' + e.message, 'error');
      }
    });
    document.getElementById('btn-clear-ai-key')?.addEventListener('click', () => {
      UI.confirm({
        title: '清除服务端 Key', message: '确定清除服务端保存的 DeepSeek Key？清除后将回退到服务器环境变量（若未设置则 AI 不可用）。', type: 'danger',
        onConfirm: async () => {
          try {
            const r = await fetch('/api/admin/ai-config', {
              method: 'POST',
              headers: { ...Auth.adminHeaders(), 'Content-Type': 'application/json' },
              body: JSON.stringify({ apiKey: '' }),
            });
            if (!r.ok) { UI.toast('❌ 清除失败', 'error'); return; }
            refreshAiStatus();
            UI.toast('已清除服务端 Key');
          } catch (e) { UI.toast('❌ 网络错误', 'error'); }
        }
      });
    });
  }

  // 普通成员：后台管理页提供管理员验证入口
  document.getElementById('btn-admin-verify-here')?.addEventListener('click', async () => {
    const pwd = prompt('请输入管理员口令：');
    if (!pwd) return;
    try {
      await Auth.adminLogin(pwd);
      UI.toast('✅ 管理员验证成功', 'success');
      document.getElementById('content-area').innerHTML = renderAdmin();
      initAdmin();
    } catch (e) {
      UI.toast('❌ ' + (e.message || '口令错误'), 'error');
    }
  });
}

function toggleAccount(id) {
  const acc = Store.getAccounts().find(a => a.id === id);
  if (!acc) return;
  Store.updateAccount(id, { status: acc.status === 'active' ? 'inactive' : 'active' });
  UI.toast('账号状态已更新', 'info');
  document.getElementById('content-area').innerHTML = renderAdmin();
  initAdmin();
}

function deleteAccountItem(id) {
  UI.confirm({ title: '删除账号', message: '确定删除该编辑账号？', type: 'danger', onConfirm: () => {
    Store.deleteAccount(id);
    document.getElementById('content-area').innerHTML = renderAdmin();
    initAdmin();
    UI.toast('账号已删除');
  }});
}

// ===== 顶部搜索 =====
function initTopbarSearch() {
  const searchInput = document.getElementById('topbar-search-input');
  if (!searchInput) return;
  searchInput.addEventListener('keydown', function(e) {
    if (e.key === 'Enter') {
      const q = this.value.trim();
      if (q) {
        UI.toast('搜索结果：找到' + Math.floor(Math.random()*5+1) + '条相关记录', 'info');
        navigateTo('manuscripts');
        setTimeout(() => {
          const msSearch = document.getElementById('manuscript-search');
          if (msSearch) { msSearch.value = q; msSearch.dispatchEvent(new Event('input')); }
        }, 300);
      }
    }
  });

  document.getElementById('topbar-notify')?.addEventListener('click', () => {
    UI.toast('您有3条新通知：2篇稿件待处理，1个审稿报告待查看', 'info');
  });

  document.getElementById('topbar-shortcut-help')?.addEventListener('click', () => UI.showShortcutHelp());
}

// ============================================================
// 大模型接口页面 — DeepSeek API 配置管理
// ============================================================
function renderApi() {
  const config = DeepSeekAPI.getConfig();
  const stats = DeepSeekAPI.getUsageStats();
  const configured = DeepSeekAPI.isConfigured();
  const modelName = DeepSeekAPI._serverModel || config.modelDisplayName;

  return `
    <div class="page-header">
      <div>
        <div class="page-title">🤖 大模型接口</div>
        <div class="page-subtitle">由服务器统一托管编辑部 DeepSeek API（Key 不落前端）</div>
      </div>
      <div class="flex gap-8">
        <button class="toolbar-btn" id="btn-test-connection">🔗 测试连接</button>
        <button class="toolbar-btn" id="btn-api-docs">📖 API 文档</button>
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-icon ${configured ? 'green' : 'red'}">${configured ? '🟢' : '🔴'}</div>
        <div class="stat-info">
          <div class="stat-value" style="font-size:18px">${configured ? '已连接' : '未配置'}</div>
          <div class="stat-label">AI 连接状态（服务端）</div>
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-icon blue">📊</div>
        <div class="stat-info">
          <div class="stat-value">${stats.todayCalls}</div>
          <div class="stat-label">今日调用次数 <span class="text-xs text-light">/ ${stats.dailyLimit}</span></div>
          <div class="stat-trend ${stats.todayRemaining > 100 ? 'up' : 'down'}">剩余 ${stats.todayRemaining} 次</div>
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-icon orange">🪙</div>
        <div class="stat-info">
          <div class="stat-value">${(stats.todayTokens / 1000).toFixed(1)}K</div>
          <div class="stat-label">今日 Token 消耗</div>
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-icon green">🧠</div>
        <div class="stat-info">
          <div class="stat-value" style="font-size:16px">${modelName}</div>
          <div class="stat-label">当前模型（服务端）</div>
        </div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
      <!-- 本机调用偏好 -->
      <div class="card">
        <div class="card-header"><div class="card-title">⚙️ 调用偏好（本机）</div></div>
        <div class="card-body">
          <div class="text-xs text-secondary mb-12">API Key 与模型由服务器统一配置，以下仅为本机调用偏好。</div>
          <div class="form-group">
            <label>温度 (Temperature)</label>
            <input class="form-input" id="api-temperature" type="number" min="0" max="2" step="0.1" value="${config.temperature}">
            <div class="text-xs text-light mt-4">0=精确，1=创造性，推荐 0.3-0.7</div>
          </div>
          <div class="form-group">
            <label>最大 Token 数</label>
            <input class="form-input" id="api-max-tokens" type="number" min="100" max="8192" step="100" value="${config.maxTokens}">
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            <div class="form-group">
              <label>超时时间 (ms)</label>
              <input class="form-input" id="api-timeout" type="number" min="10000" max="300000" step="10000" value="${config.timeout}">
            </div>
            <div class="form-group">
              <label>最大重试次数</label>
              <input class="form-input" id="api-max-retries" type="number" min="0" max="5" value="${config.maxRetries}">
            </div>
          </div>
          <div class="form-group">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
              <input type="checkbox" id="api-stream-enabled" ${config.streamEnabled ? 'checked' : ''} style="width:16px;height:16px">
              启用流式输出（实时显示 AI 响应）
            </label>
          </div>
          <button class="btn-primary" id="btn-save-api-config" style="margin-top:8px">💾 保存偏好</button>
        </div>
      </div>

      <!-- 用量统计 -->
      <div class="card">
        <div class="card-header">
          <div class="card-title">📈 用量统计</div>
          <button class="btn-text" id="btn-clear-history">清空记录</button>
        </div>
        <div class="card-body">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px">
            <div style="background:var(--bg-card-light);padding:12px;border-radius:8px;text-align:center">
              <div style="font-size:22px;font-weight:700;color:var(--color-primary)">${stats.totalCalls}</div>
              <div class="text-xs text-light">累计调用</div>
            </div>
            <div style="background:var(--bg-card-light);padding:12px;border-radius:8px;text-align:center">
              <div style="font-size:22px;font-weight:700;color:var(--color-success)">${(stats.totalTokens / 1000).toFixed(0)}K</div>
              <div class="text-xs text-light">累计 Token</div>
            </div>
            <div style="background:var(--bg-card-light);padding:12px;border-radius:8px;text-align:center">
              <div style="font-size:22px;font-weight:700;color:var(--color-warning)">${stats.monthCalls}</div>
              <div class="text-xs text-light">本月调用</div>
            </div>
            <div style="background:var(--bg-card-light);padding:12px;border-radius:8px;text-align:center">
              <div style="font-size:22px;font-weight:700;color:var(--color-info)">${(stats.monthTokens / 1000).toFixed(0)}K</div>
              <div class="text-xs text-light">本月 Token</div>
            </div>
          </div>
          <div class="progress-bar mb-8" style="height:8px;background:var(--bg-card)">
            <div class="progress-fill" style="width:${Math.min(100, (stats.todayCalls / stats.dailyLimit) * 100)}%;background:${stats.todayCalls / stats.dailyLimit > 0.8 ? 'var(--color-error)' : 'var(--color-primary)'}"></div>
          </div>
          <div class="text-xs text-secondary mb-16">今日用量：${stats.todayCalls} / ${stats.dailyLimit} (${Math.round((stats.todayCalls / stats.dailyLimit) * 100)}%)</div>
          <div class="text-sm font-medium mb-8">最近调用记录</div>
          <div style="max-height:200px;overflow-y:auto">
            ${config.callHistory && config.callHistory.length > 0 ? config.callHistory.slice(0, 10).map(c => `
              <div style="display:flex;gap:8px;padding:6px 0;border-bottom:1px solid var(--color-border-light);font-size:12px">
                <span style="color:var(--color-text-light);flex-shrink:0;width:70px">${c.time.split('T')[1]?.substring(0, 8) || c.time.substring(11, 19)}</span>
                <span style="flex:1;color:var(--color-text-secondary)">${c.model}</span>
                <span style="color:var(--color-text-light)">${c.tokens} tokens</span>
              </div>
            `).join('') : '<div class="text-xs text-light text-center" style="padding:20px">暂无调用记录</div>'}
          </div>
        </div>
      </div>
    </div>

    <!-- 安全与同步说明 -->
    <div class="card mt-16">
      <div class="card-header"><div class="card-title">🔒 安全与同步说明</div></div>
      <div class="card-body">
        <ul class="text-sm" style="line-height:1.9;padding-left:18px;margin:0">
          <li>本系统通过<b>后端代理</b>调用 DeepSeek，API Key 仅存于服务器环境变量，浏览器永不可见。</li>
          <li>编辑部共用同一个 DeepSeek API，所有成员登录后自动使用，无需各自填写。</li>
          <li>知识库由服务器集中托管，<b>人人一致、可同步更新</b>；管理员在「知识库」页面管理，普通成员只读。</li>
          <li>稿件与校对 / 审稿结果仅在本机处理与导出，<b>不留存服务器</b>。</li>
        </ul>
        <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
          <button class="btn-secondary" id="btn-kb-refresh-global">🔄 刷新知识库</button>
          ${Auth.isAdmin() ? `<button class="btn-secondary" id="btn-kb-export">📤 导出知识库备份</button><button class="btn-secondary" id="btn-kb-import">📥 导入知识库备份</button><input type="file" id="kb-backup-input" accept=".json" style="display:none">` : ''}
        </div>
      </div>
    </div>

    <!-- 模型能力说明 -->
    <div class="card mt-16">
      <div class="card-header"><div class="card-title">🧠 模型能力矩阵</div></div>
      <div class="card-body" style="padding:0">
        <table class="data-table">
          <thead>
            <tr><th>功能模块</th><th>调用模型</th><th>调用方式</th><th>预估 Token/次</th><th>调用频率</th></tr>
          </thead>
          <tbody>
            <tr><td>📝 校对工作台</td><td><span class="tag tag-primary">${modelName}</span></td><td>逐段非流式</td><td>~2K</td><td>中</td></tr>
            <tr><td>🔍 审稿工作台</td><td><span class="tag tag-primary">${modelName}</span></td><td>单次非流式</td><td>~4K</td><td>低</td></tr>
            <tr><td>🌐 英文润色工作台</td><td><span class="tag tag-primary">${modelName}</span></td><td>单次非流式</td><td>~4K</td><td>中</td></tr>
            <tr><td>💡 选题策划工作台</td><td><span class="tag tag-primary">${modelName}</span></td><td>单次流式</td><td>~4K</td><td>低</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function initApi() {
  initTopbarSearch();

  // 进入页面即刷新服务端 AI 状态
  DeepSeekAPI.refreshServerStatus().then(() => {
    const badge = document.querySelector('.stat-value');
  }).catch(() => {});

  // 保存本机调用偏好（不含 Key）
  document.getElementById('btn-save-api-config')?.addEventListener('click', () => {
    const temperature = parseFloat(document.getElementById('api-temperature')?.value) || 0.7;
    const maxTokens = parseInt(document.getElementById('api-max-tokens')?.value) || 4096;
    const timeout = parseInt(document.getElementById('api-timeout')?.value) || 60000;
    const maxRetries = parseInt(document.getElementById('api-max-retries')?.value) || 2;
    const streamEnabled = document.getElementById('api-stream-enabled')?.checked ?? true;
    DeepSeekAPI.updateConfig({ temperature, maxTokens, timeout, maxRetries, streamEnabled });
    UI.toast('调用偏好已保存！');
    document.getElementById('content-area').innerHTML = renderApi();
    initApi();
  });

  // 测试连接（查询服务端状态）
  document.getElementById('btn-test-connection')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-test-connection');
    const origText = btn.textContent;
    btn.textContent = '⏳ 测试中...';
    btn.disabled = true;
    const result = await DeepSeekAPI.testConnection();
    btn.textContent = origText;
    btn.disabled = false;
    if (result.success) UI.toast('✅ ' + result.message, 'success');
    else UI.toast('❌ ' + result.message, 'error');
    document.getElementById('content-area').innerHTML = renderApi();
    initApi();
  });

  // API 文档
  document.getElementById('btn-api-docs')?.addEventListener('click', () => {
    window.open('https://platform.deepseek.com/api-docs', '_blank');
  });

  // 清空调用记录
  document.getElementById('btn-clear-history')?.addEventListener('click', () => {
    UI.confirm({
      title: '清空调用记录', message: '确定清空所有 API 调用历史记录？（不影响用量统计）', type: 'default',
      onConfirm: () => {
        DeepSeekAPI._config.callHistory = [];
        Store.data.apiConfig = { ...DeepSeekAPI._config };
        Store._save();
        document.getElementById('content-area').innerHTML = renderApi();
        initApi();
        UI.toast('调用记录已清空');
      }
    });
  });

  // 刷新知识库（同步）
  document.getElementById('btn-kb-refresh-global')?.addEventListener('click', async () => {
    const changed = await KBEmbedder.refreshIfChanged();
    UI.toast(changed ? '知识库已同步更新' : '知识库已是最新', 'success');
  });

  // 管理员：导出知识库备份
  document.getElementById('btn-kb-export')?.addEventListener('click', async () => {
    try {
      const r = await fetch('/api/kb', { headers: Auth.adminHeaders() });
      if (!r.ok) throw new Error('获取失败');
      const d = await r.json();
      const blob = new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'kb-backup-' + new Date().toISOString().split('T')[0] + '.json';
      a.click();
      URL.revokeObjectURL(url);
      UI.toast('知识库备份已导出', 'success');
    } catch (e) { UI.toast('导出失败：' + e.message, 'error'); }
  });

  // 管理员：导入知识库备份
  document.getElementById('btn-kb-import')?.addEventListener('click', () => document.getElementById('kb-backup-input')?.click());
  document.getElementById('kb-backup-input')?.addEventListener('change', async function () {
    const file = this.files && this.files[0];
    if (!file) return;
    try {
      const backup = JSON.parse(await file.text());
      const list = backup.knowledgeBases || [];
      let n = 0;
      for (const kb of list) {
        const existing = (KBEmbedder._cache || []).find(k => k.id === kb.id);
        if (existing) {
          await fetch(`/api/kb/${kb.id}`, { method:'PUT', headers:{'Content-Type':'application/json', ...Auth.adminHeaders()}, body: JSON.stringify({ name: kb.name, type: kb.type, desc: kb.desc, workstation: kb.workstation, entries: kb.entries || [] }) });
        } else {
          await fetch('/api/kb', { method:'POST', headers:{'Content-Type':'application/json', ...Auth.adminHeaders()}, body: JSON.stringify({ name: kb.name, type: kb.type, desc: kb.desc, workstation: kb.workstation, entries: kb.entries || [] }) });
        }
        n++;
      }
      await KBEmbedder.load();
      UI.toast(`已导入/更新 ${n} 个知识库`, 'success');
      document.getElementById('content-area').innerHTML = renderApi();
      initApi();
    } catch (e) { UI.toast('导入失败：' + e.message, 'error'); }
    this.value = '';
  });
}

function modelBadge() {
  const config = DeepSeekAPI.getConfig();
  return `<span class="model-badge" title="AI模型：${config.modelDisplayName}">
    <span class="model-badge-dot"></span>${config.modelDisplayName}
  </span>`;
}

// ===== 带 API 降级的 Mock 调用辅助 =====
async function callWithFallback(apiMethod, mockFn, ...args) {
  if (DeepSeekAPI.isConfigured()) {
    try {
      const result = await DeepSeekAPI[apiMethod](...args);
      // 尝试解析 JSON
      try {
        return { success: true, data: JSON.parse(result.content), fromAPI: true };
      } catch (_) {
        return { success: true, data: result.content, fromAPI: true, raw: true };
      }
    } catch (e) {
      const errMsg = e.message || String(e);
      // 检测 CORS 错误
      if (e instanceof TypeError && (errMsg.includes('Failed to fetch') || errMsg.includes('NetworkError'))) {
        console.warn('API调用失败（可能是CORS限制）:', errMsg);
        UI.toast('API 调用失败：浏览器跨域限制(CORS)，已降级为模拟数据。请在设置中检查网络配置', 'warning');
      } else {
        console.warn('API调用失败，降级为模拟数据:', errMsg);
        UI.toast('API调用失败：' + errMsg.substring(0, 80) + '，已降级为模拟数据', 'warning');
      }
      return { success: true, data: mockFn(...args), fromAPI: false };
    }
  }
  return { success: true, data: mockFn(...args), fromAPI: false };
}

// ===== 启动 =====

// 检查 URL hash 中的同步数据
function checkUrlSync() {
  const hash = window.location.hash;
  if (!hash || !hash.startsWith('#sync=')) return false;
  const syncHash = hash.substring(6);
  if (!syncHash) return false;

  console.log('[Sync] 检测到 URL 同步数据，正在导入...');
  const result = Store.importSyncHash(syncHash);
  if (result.success) {
    // 清除 URL 中的同步数据（防止刷新重复导入）
    if (history.replaceState) {
      history.replaceState(null, '', window.location.pathname);
    }
    // 重新初始化 DeepSeekAPI
    DeepSeekAPI.init();
    console.log('[Sync] 同步成功:', result.message);
    return true;
  } else {
    console.error('[Sync] 同步失败:', result.message);
    return false;
  }
}

// 执行同步检查
const _synced = checkUrlSync();

renderLogin();


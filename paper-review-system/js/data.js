/* ===========================
   模拟数据
   =========================== */

// 当前用户
const currentUser = {
  name: '张编辑',
  role: '主编',
  avatar: '张',
  initials: 'Z'
};

// 统计数据
const dashboardStats = {
  proofreading: { count: 128, trend: '+12%', trendUp: true },
  review: { count: 86, trend: '+8%', trendUp: true },
  polishing: { count: 54, trend: '+23%', trendUp: true },
  topicPlanning: { count: 17, trend: '+5%', trendUp: true }
};

// 稿件列表
const manuscripts = [
  { id: 'MS-2026-001', title: '变化环境下城市洪涝灾害适应性治理研究', type: '校对', status: 'processing', progress: 65, author: '李明华', uploadTime: '2026-07-28 09:15', size: '2.3MB' },
  { id: 'MS-2026-002', title: '基于深度学习的遥感图像分类方法', type: '审稿', status: 'completed', progress: 100, author: '王芳', uploadTime: '2026-07-27 14:30', size: '1.8MB' },
  { id: 'MS-2026-003', title: '长三角地区极端暴雨时空分布特征分析', type: '校对', status: 'completed', progress: 100, author: '陈志远', uploadTime: '2026-07-27 10:22', size: '3.1MB' },
  { id: 'MS-2026-004', title: '海绵城市建设绩效评估指标体系构建', type: '审稿', status: 'pending', progress: 0, author: '刘建国', uploadTime: '2026-07-28 16:45', size: '2.7MB' },
  { id: 'MS-2026-005', title: 'Urban Flood Risk Assessment Based on GIS', type: '润色', status: 'exported', progress: 100, author: '赵雪梅', uploadTime: '2026-07-26 11:08', size: '0.5MB' },
  { id: 'MS-2026-006', title: '气候变化对流域水文过程的影响机制', type: '校对', status: 'archived', progress: 100, author: '孙伟', uploadTime: '2026-07-25 09:30', size: '2.9MB' },
  { id: 'MS-2026-007', title: '城市内涝模拟模型优化与应用', type: '审稿', status: 'processing', progress: 40, author: '周琳', uploadTime: '2026-07-28 13:20', size: '4.2MB' },
  { id: 'MS-2026-008', title: '排水系统韧性评估方法综述', type: '润色', status: 'completed', progress: 100, author: '吴昊', uploadTime: '2026-07-27 15:50', size: '0.3MB' },
];

// 校对工作台 - 论文原文
const proofreadDoc = {
  title: '变化环境下城市洪涝灾害适应性治理研究',
  paragraphs: [
    { id: 1, type: 'title', text: '变化环境下城市洪涝灾害适应性治理研究' },
    { id: 2, type: 'author', text: '李明华1，王建国2' },
    { id: 3, type: 'affiliation', text: '（1. 清华大学 水利水电工程系，北京 100084；2. 同济大学 环境科学与工程学院，上海 200092）' },
    { id: 4, type: 'heading', text: '摘要' },
    { id: 5, type: 'body', text: '在全球气候变化和快速城市化双重背景下，城市洪涝灾害频发，给城市安全运行和居民生命财产造成了严重威胁。本文基于韧性理论，构建了城市洪涝灾害适应性治理框架，从工程韧性、生态韧性和社会韧性三个维度提出了系统性治理策略。通过以长三角地区为典型案例进行实证分析，结果表明：该框架能有效提升城市防洪排涝能力，降低洪涝灾害风险。研究结果可为城市洪涝灾害防治提供理论参考和实践指导。' },
    { id: 6, type: 'heading', text: '关键词' },
    { id: 7, type: 'body', text: '城市洪涝；适应性治理；韧性理论；气候变化；长三角地区' },
    { id: 8, type: 'heading', text: '1 引言' },
    { id: 9, type: 'body', text: '近年来，全球气候变化加剧，极端降雨事件频发，城市内涝问题日益突出。据统计，2020-2025年间，全国共有超过300个城市发生不同程度的洪涝灾害，直接经济损失超过5000亿元。传统的"以排为主"的城市雨水管理理念已难以适应新形势下的防洪需求，亟需探索新的治理模式。' },
    { id: 10, type: 'body', text: '韧性理论起源于生态系统研究，后被引入城市防灾领域。Holling（1973）首次提出韧性概念，认为韧性是系统在受到干扰后恢复原有状态的能力。随着理论发展，韧性逐渐从工程韧性扩展到生态韧性和演进韧性。目前，韧性理论已在城市规划、灾害管理等领域得到广泛应用，但针对城市洪涝灾害的适应性治理研究仍相对不足。' },
    { id: 11, type: 'heading', text: '2 研究方法' },
    { id: 12, type: 'body', text: '2.1 研究框架构建' },
    { id: 13, type: 'body', text: '本文基于文献综述和理论分析，构建了包含工程韧性、生态韧性和社会韧性三个维度的城市洪涝灾害适应性治理框架。工程韧性侧重于基础设施的抗洪能力，生态韧性强调自然系统的调节功能，社会韧性关注制度和组织体系的响应能力。' },
    { id: 14, type: 'body', text: '2.2 实证分析方法' },
    { id: 15, type: 'body', text: '选取长三角地区27个地级市为研究对象，收集2015-2025年洪涝灾害数据、城市基础设施数据和社会经济数据。采用层次分析法（AHP）确定各指标权重，运用综合评价模型计算城市洪涝韧性指数。' },
    { id: 16, type: 'heading', text: '3 结果与分析' },
    { id: 17, type: 'body', text: '3.1 长三角地区洪涝灾害特征分析' },
    { id: 18, type: 'body', text: '分析结果显示，长三角地区洪涝灾害呈现频次增加、强度增强的趋势。2015-2025年间，该区域共发生较大洪涝灾害37次，年均3.7次，较2005-2015年的年均2.1次显著增加。其中，2020年和2024年分别发生特大暴雨灾害，造成严重损失。' },
    { id: 19, type: 'body', text: '3.2 城市洪涝韧性评估结果' },
    { id: 20, type: 'body', text: '评估结果表明，27个城市的洪涝韧性指数介于0.42-0.78之间，平均值为0.61。上海、杭州、南京等中心城市韧性指数较高（>0.70），而部分中小城市韧性指数偏低（<0.50）。工程韧性方面，各城市排水管网覆盖率差异较大，从35%到92%不等；生态韧性方面，城市绿地率和水面率与洪涝韧性呈显著正相关；社会韧性方面，应急管理体系完善的城市表现出更强的适应能力。' },
    { id: 21, type: 'heading', text: '4 结论' },
    { id: 22, type: 'body', text: '本文构建了城市洪涝灾害适应性治理框架，并通过实证分析验证了其有效性。主要结论如下：（1）城市洪涝灾害适应性治理需要工程、生态、社会三维度协同推进；（2）长三角地区洪涝灾害风险呈上升趋势，中心城市应对能力较强，中小城市亟待提升；（3）建议加强城市排水基础设施建设，增加生态空间，完善应急管理体系，提升城市整体洪涝韧性。' },
  ]
};

// 校对问题列表
const proofreadIssues = [
  { id: 1, paraId: 5, type: 'typo', typeLabel: '错别字', location: '第1段', original: '造成了严重威胁', suggestion: '造成严重威胁', reason: '"了"字冗余，学术写作宜简洁', severity: 'low' },
  { id: 2, paraId: 5, type: 'grammar', typeLabel: '语病', location: '第1段', original: '构建了城市洪涝灾害适应性治理框架，从工程韧性、生态韧性和社会韧性三个维度提出了系统性治理策略', suggestion: '构建城市洪涝灾害适应性治理框架，从工程韧性、生态韧性和社会韧性三个维度提出系统性治理策略', reason: '学术摘要中"了"字不宜过多使用', severity: 'low' },
  { id: 3, paraId: 9, type: 'logic', typeLabel: '逻辑一致性', location: '第3段', original: '2020-2025年间，全国共有超过300个城市发生不同程度的洪涝灾害', suggestion: '2020-2025年间，全国共有300余个城市发生不同程度的洪涝灾害', reason: '"超过300个"与"300余个"表义更精确', severity: 'medium' },
  { id: 4, paraId: 9, type: 'term', typeLabel: '术语规范', location: '第3段', original: '"以排为主"的城市雨水管理理念', suggestion: '"以排为主"的城市雨水管理理念', reason: '术语使用规范，建议确认是否为本刊术语表收录表述', severity: 'low' },
  { id: 5, paraId: 10, type: 'ref', typeLabel: '参考文献', location: '第4段', original: 'Holling（1973）首次提出韧性概念', suggestion: 'Holling（1973）[1]首次提出韧性概念', reason: '正文引用需标注文献编号，与文末参考文献列表对应', severity: 'high' },
  { id: 6, paraId: 10, type: 'format', typeLabel: '格式序号', location: '第4段', original: 'Holling（1973）', suggestion: 'Holling（1973）', reason: '参考文献引用格式：作者（年份）后应加文献编号[1]', severity: 'high' },
  { id: 7, paraId: 13, type: 'logic', typeLabel: '逻辑一致性', location: '第7段', original: '工程韧性侧重于基础设施的抗洪能力，生态韧性强调自然系统的调节功能，社会韧性关注制度和组织体系的响应能力', suggestion: '工程韧性侧重于基础设施的抗洪排涝能力，生态韧性强调自然系统的调节功能，社会韧性关注制度和组织体系的响应能力', reason: '"抗洪能力"表述不够准确，建议改为"抗洪排涝能力"以与上下文一致', severity: 'medium' },
  { id: 8, paraId: 15, type: 'format', typeLabel: '格式序号', location: '第9段', original: '层次分析法（AHP）', suggestion: '层次分析法（analytic hierarchy process，AHP）', reason: '缩略语首次出现时应给出英文全称', severity: 'medium' },
  { id: 9, paraId: 18, type: 'logic', typeLabel: '逻辑一致性', location: '第12段', original: '年均3.7次，较2005-2015年的年均2.1次显著增加', suggestion: '年均3.7次，较2005-2015年的年均2.1次显著增加', reason: '数据对比合理，但建议补充统计检验方法说明', severity: 'low' },
  { id: 10, paraId: 20, type: 'term', typeLabel: '术语规范', location: '第14段', original: '排水管网覆盖率', suggestion: '排水管网覆盖率', reason: '建议统一使用"排水管网覆盖率"或"排水管网密度"，全文保持一致', severity: 'low' },
  { id: 11, paraId: 20, type: 'logic', typeLabel: '逻辑一致性', location: '第14段', original: '从35%到92%不等', suggestion: '介于35%~92%之间', reason: '数值范围表述方式应统一，建议使用"~"连接', severity: 'low' },
  { id: 12, paraId: 22, type: 'format', typeLabel: '格式序号', location: '第16段', original: '（1）（2）（3）', suggestion: '（1）（2）（3）', reason: '结论分点编号格式正确，建议确认全文编号体例一致性', severity: 'low' },
];

// 审稿报告
const reviewReport = {
  title: '基于深度学习的遥感图像分类方法',
  score: 72,
  scoreLevel: 'medium',
  overview: '本文提出了一种基于改进ResNet架构的遥感图像分类方法，通过引入注意力机制和多尺度特征融合策略，在UC Merced和AID数据集上取得了较好的分类效果。研究方法具有一定的创新性，实验设计较为完整。',
  fund: '国家自然科学基金面上项目（42171325）；中央高校基本科研业务费专项资金（2023XKJS0312）',
  strengths: [
    { title: '方法创新性', desc: '提出的自适应注意力机制能够有效提取遥感图像中的关键空间特征，与传统CNN方法相比，在复杂场景下的分类精度提升了3.2个百分点。', location: '第3.2节' },
    { title: '实验充分性', desc: '在两个公开数据集上进行了充分的对比实验，消融实验设计合理，验证了各模块的有效性。', location: '第4节' },
    { title: '写作质量', desc: '论文结构清晰，逻辑连贯，图表规范，参考文献引用充分。', location: '全文' },
  ],
  weaknesses: [
    { title: '创新点表述不够突出', desc: '引言部分对现有方法的局限性分析不够深入，建议增加与最新SOTA方法的对比讨论，明确本文方法的核心创新点。', location: '第1节', source: '拒稿缺陷库-案例#KD-0089' },
    { title: '数据集规模有限', desc: '仅在两个数据集上验证，缺少在实际遥感应用场景中的测试。建议增加NWPU-RESISC45数据集的实验结果。', location: '第4.1节', source: '拒稿缺陷库-案例#KD-0124' },
    { title: '计算复杂度分析缺失', desc: '未讨论所提方法的计算开销和推理速度，对于遥感图像实时处理场景的适用性不明确。', location: '第4节', source: '录用案例库-审稿意见#AC-0231' },
    { title: '注意力机制可解释性不足', desc: '注意力模块的可视化分析较为简单，建议增加Grad-CAM等可视化方法，提升模型的可解释性。', location: '第3.3节', source: '拒稿缺陷库-案例#KD-0067' },
  ],
  suggestions: [
    '在引言中增加近两年（2024-2025）相关研究的综述，突出本文创新点。',
    '补充NWPU-RESISC45数据集实验，增强方法的泛化性验证。',
    '增加计算复杂度分析，包括参数量、FLOPs和推理时间。',
    '丰富注意力机制的可视化分析，提升论文的学术深度。',
  ],
  conclusion: '修改后送外审',
  knowledgeBaseMatches: {
    positive: [
      { title: '基于多尺度特征融合的高分遥感分类', similarity: 0.87, year: 2024, id: 'AC-0156' },
      { title: '注意力机制在遥感图像解译中的应用', similarity: 0.82, year: 2023, id: 'AC-0189' },
      { title: '改进ResNet的遥感场景分类方法', similarity: 0.79, year: 2024, id: 'AC-0203' },
    ],
    negative: [
      { title: '创新点不突出-遥感分类', similarity: 0.85, case: 'KD-0089' },
      { title: '数据集验证不充分', similarity: 0.78, case: 'KD-0124' },
      { title: '可解释性分析缺失', similarity: 0.71, case: 'KD-0067' },
    ]
  }
};

// 英文润色示例
const polishData = {
  chineseAbstract: '在全球气候变化和快速城市化双重背景下，城市洪涝灾害频发，给城市安全运行和居民生命财产造成严重威胁。本文基于韧性理论，构建了城市洪涝灾害适应性治理框架，从工程韧性、生态韧性和社会韧性三个维度提出了系统性治理策略。通过以长三角地区为典型案例进行实证分析，结果表明：该框架能有效提升城市防洪排涝能力，降低洪涝灾害风险。',
  englishOriginal: `Under the dual background of global climate change and rapid urbanization, urban flood disasters occur frequently, which pose a serious threat to urban safe operation and residents' life and property. Based on the resilience theory, this paper constructs an adaptive governance framework for urban flood disasters, and proposes systematic governance strategies from three dimensions: engineering resilience, ecological resilience and social resilience. Through empirical analysis taking the Yangtze River Delta region as a typical case, the results show that: the framework can effectively improve the urban flood control and drainage capacity, and reduce the risk of flood disasters.`,
  englishPolished: `Against the backdrop of global climate change and rapid urbanization, urban flood disasters have become increasingly frequent, posing severe threats to urban safety and residents' livelihoods. Drawing upon resilience theory, this study develops an adaptive governance framework for urban flood disasters, proposing systematic governance strategies across three dimensions: engineering resilience, ecological resilience, and social resilience. An empirical analysis of the Yangtze River Delta region demonstrates that this framework can effectively enhance urban flood control and drainage capacity, thereby mitigating flood disaster risks.`
};

// 选题策划报告
const topicReport = {
  title: '变化环境下城市洪涝灾害防治',
  chapters: [
    {
      title: '候选标题',
      content: [
        { text: '变化环境下城市洪涝灾害适应性治理与韧性提升策略', rating: '★★★★★', recommend: true },
        { text: '气候变化背景下城市内涝风险防控与适应性管理', rating: '★★★★☆', recommend: true },
        { text: '城市洪涝灾害韧性评估与适应性治理路径研究', rating: '★★★★☆', recommend: true },
        { text: '极端暴雨条件下城市防洪排涝体系优化研究', rating: '★★★☆☆', recommend: false },
        { text: '基于韧性理论的城市洪涝灾害防治专题', rating: '★★★☆☆', recommend: false },
      ]
    },
    {
      title: '一、研究背景',
      content: '近年来，全球气候变化加剧，极端降雨事件频发，城市内涝问题日益突出。国家"十四五"规划明确提出"建设海绵城市，提升城市防洪排涝能力"的战略目标。2024年住建部发布的《城市排水防涝设施建设标准》进一步强化了城市防洪排涝的技术要求。当前，城市洪涝灾害研究已成为地理学、水利学、城市规划等多学科交叉的热点领域。从研究现状来看，国内外学者在城市洪涝风险评估、排水系统优化、海绵城市建设等方面取得了丰富成果，但针对气候变化背景下城市洪涝灾害适应性治理的系统性研究仍存在不足，特别是在多尺度韧性评估、工程-生态-社会协同治理机制等方面尚有较大研究空间。',
      type: 'text'
    },
    {
      title: '二、作者推荐',
      content: [
        { name: '李明华', unit: '清华大学', title: '教授', direction: '城市水利、洪涝灾害防治', reason: '长期从事城市洪涝研究，发表相关论文40余篇，与本期主题高度契合', papers: 42 },
        { name: '王建国', unit: '同济大学', title: '教授', direction: '环境工程、海绵城市', reason: '海绵城市领域权威专家，主持多项国家级课题', papers: 38 },
        { name: '陈志远', unit: '南京大学', title: '研究员', direction: '气候变化、极端天气', reason: '聚焦极端降雨研究，成果发表于Nature Climate Change等期刊', papers: 25 },
        { name: '刘建国', unit: '武汉大学', title: '教授', direction: '水文水资源、城市内涝', reason: '城市内涝模拟领域知名学者，开发多个洪涝模型', papers: 35 },
        { name: '赵雪梅', unit: '中国科学院', title: '研究员', direction: '遥感、GIS、城市灾害', reason: '利用遥感技术进行城市洪涝监测，技术路线新颖', papers: 30 },
      ]
    },
    {
      title: '三、征稿范围',
      content: [
        { topic: '城市洪涝灾害风险评估与区划', keywords: '风险评估, 灾害区划, 洪涝模型' },
        { topic: '海绵城市建设与绩效评估', keywords: '海绵城市, 低影响开发, 绩效评估' },
        { topic: '城市排水系统优化与韧性提升', keywords: '排水管网, 韧性评估, 系统优化' },
        { topic: '极端暴雨条件下城市内涝应对', keywords: '极端降雨, 内涝模拟, 应急响应' },
        { topic: '气候变化对城市洪涝的影响机制', keywords: '气候变化, 洪涝机理, 趋势分析' },
        { topic: '城市洪涝适应性治理与政策', keywords: '适应性治理, 政策分析, 制度创新' },
      ]
    },
    {
      title: '四、可行性分析',
      content: '选题价值：城市洪涝灾害防治是国家重大战略需求，本刊此前已发表多篇相关论文，读者关注度高，选题具有显著的学术价值和现实意义。作者资源：已推荐5位领域专家，均有丰富的发文经验，可保障稿源质量。竞争期刊：《水利学报》《地理学报》等均有相关专题，但本刊在城市洪涝适应性治理方面尚属空白，具有差异化优势。风险点：选题范围较广，需在征稿启事中明确聚焦方向，避免稿件主题分散。综合评分：85/100。建议结论：推荐立项，建议将征稿范围适当收窄至"韧性视角下的城市洪涝适应性治理"，以提升专题聚焦度。',
      type: 'analysis'
    }
  ]
};

// 知识库列表
const knowledgeBases = [
  { id: 'kb1', name: '校对规范库', type: '共享库', icon: '📚', color: 'blue', desc: '期刊编排规范、术语表、常见错误手册', files: 156, vectors: 8920, relatedWorkstation: '校对工作台' },
  { id: 'kb2', name: '录用案例库', type: '共享库', icon: '✅', color: 'green', desc: '历史录用论文 + 正面审稿意见', files: 342, vectors: 18560, relatedWorkstation: '审稿工作台' },
  { id: 'kb3', name: '拒稿缺陷库', type: '共享库', icon: '❌', color: 'red', desc: '拒稿案例 + 标准化缺陷词条', files: 218, vectors: 12340, relatedWorkstation: '审稿工作台' },
  { id: 'kb4', name: '期刊规则库', type: '共享库', icon: '📋', color: 'orange', desc: '收稿范围、字数、图表、重复率等规则', files: 28, vectors: 450, relatedWorkstation: '审稿初审' },
  { id: 'kb5', name: '英文润色库', type: '共享库', icon: '🌐', color: 'info', desc: '英文术语对照、表达规范、英文体例', files: 89, vectors: 3260, relatedWorkstation: '英文润色工作台' },
  { id: 'kb6', name: '学科知识库', type: '共享库', icon: '🎓', color: 'blue', desc: '已发表论文元数据、政策文件、竞品期刊', files: 1250, vectors: 45600, relatedWorkstation: '选题策划工作台' },
  { id: 'kb7', name: '专家库', type: '共享库', icon: '👥', color: 'green', desc: '专家信息、研究方向、代表作、审稿记录', files: 468, vectors: 8920, relatedWorkstation: '选题策划/审稿' },
];

// 用量统计
const usageData = {
  monthly: [
    { month: '1月', proofreading: 45, review: 32, polishing: 18, topic: 5 },
    { month: '2月', proofreading: 52, review: 38, polishing: 22, topic: 8 },
    { month: '3月', proofreading: 48, review: 35, polishing: 25, topic: 6 },
    { month: '4月', proofreading: 61, review: 42, polishing: 28, topic: 10 },
    { month: '5月', proofreading: 58, review: 45, polishing: 30, topic: 9 },
    { month: '6月', proofreading: 72, review: 51, polishing: 35, topic: 12 },
    { month: '7月', proofreading: 68, review: 48, polishing: 42, topic: 15 },
  ]
};

// 账号列表
const accounts = [
  { name: '张编辑', role: '主编', email: 'zhang@journal.cn', phone: '138****8888', status: 'active', lastLogin: '2026-07-28 09:15' },
  { name: '李编辑', role: '高级编辑', email: 'li@journal.cn', phone: '139****6666', status: 'active', lastLogin: '2026-07-28 08:30' },
  { name: '王编辑', role: '普通编辑', email: 'wang@journal.cn', phone: '137****5555', status: 'active', lastLogin: '2026-07-27 16:45' },
  { name: '赵编辑', role: '普通编辑', email: 'zhao@journal.cn', phone: '135****3333', status: 'inactive', lastLogin: '2026-07-20 10:22' },
  { name: '陈编辑', role: '普通编辑', email: 'chen@journal.cn', phone: '136****2222', status: 'active', lastLogin: '2026-07-28 11:08' },
];

// 操作日志
const operationLogs = [
  { time: '2026-07-28 09:15:32', user: '张编辑', action: '登录系统', module: '系统', ip: '10.20.30.101' },
  { time: '2026-07-28 09:18:45', user: '张编辑', action: '上传稿件《变化环境下城市洪涝灾害适应性治理研究》', module: '稿件库', ip: '10.20.30.101' },
  { time: '2026-07-28 09:22:10', user: '张编辑', action: '启动校对任务', module: '校对工作台', ip: '10.20.30.101' },
  { time: '2026-07-28 09:25:33', user: '李编辑', action: '查看审稿报告', module: '审稿工作台', ip: '10.20.30.102' },
  { time: '2026-07-28 09:30:15', user: '王编辑', action: '导出润色稿', module: '英文润色工作台', ip: '10.20.30.103' },
  { time: '2026-07-28 09:35:48', user: '张编辑', action: '生成选题策划报告', module: '选题策划工作台', ip: '10.20.30.101' },
  { time: '2026-07-28 09:42:20', user: '陈编辑', action: '更新知识库文件', module: '知识库', ip: '10.20.30.104' },
  { time: '2026-07-28 09:48:55', user: '张编辑', action: '导出审稿报告（PDF）', module: '审稿工作台', ip: '10.20.30.101' },
];

/* ===========================
   DeepSeek API 集成模块
   支持 Chat Completions / 流式输出 / Token 计数 / 知识库嵌入
   =========================== */

/* ===========================
   知识库检索与嵌入模块
   在调用 DeepSeek API 前检索知识库内容，注入 system prompt
   =========================== */
const KBEmbedder = {
  // 知识库内容缓存（来自服务端，登录时加载，版本号驱动同步）
  _cache: null,
  _version: 0,
  _cacheTime: 0,
  _loading: null,

  // 清除缓存（知识库变更时调用）
  clearCache() {
    this._cache = null;
    this._version = 0;
    this._cacheTime = 0;
  },

  // 从服务端拉取知识库（人人一致、可同步）
  async load() {
    if (this._loading) return this._loading;
    this._loading = (async () => {
      const r = await fetch('/api/kb', { headers: Auth.headers() });
      if (!r.ok) throw new Error('知识库加载失败（' + r.status + '）');
      const d = await r.json();
      this._cache = d.knowledgeBases || [];
      this._version = d.version || 0;
      this._cacheTime = Date.now();
      console.log('[KBEmbedder] 已加载知识库', this._cache.length, '个，版本', this._version);
      return this._cache;
    })();
    try { return await this._loading; }
    finally { this._loading = null; }
  },

  // 检测服务端知识库版本变化，变化则重新拉取（同步核心）
  async refreshIfChanged() {
    try {
      const r = await fetch('/api/kb/version', { headers: Auth.headers() });
      if (!r.ok) return false;
      const d = await r.json();
      if (d.version && d.version !== this._version) {
        await this.load();
        return true;
      }
    } catch (e) { console.warn('[KBEmbedder] 版本检测失败', e); }
    return false;
  },

  _getKBData() {
    return this._cache;
  },

  /**
   * 根据文本内容检索相关库条目并构建强制上下文
   * @param {string} text - 输入文本（文档全文）
   * @param {string} taskType - 'proofread'|'review'|'polish'|'topic'
   * @returns {string} 格式化的知识库上下文（嵌入 system prompt）
   */
  // 内置知识库元数据（当 Store 中无知识库时作为回退使用）
  _builtinKBMeta: {
    '校对规范库': { type: '规范库', desc: '学术论文校对规范（语言文字/语法句法/术语/格式/学术/数据表达）', workstation: '校对' },
    '录用案例库': { type: '案例库', desc: '已录用论文的正面特征与评审意见参考', workstation: '审稿' },
    '拒稿缺陷库': { type: '缺陷库', desc: '常见拒稿原因与缺陷模式参考', workstation: '审稿' },
    '期刊规则库': { type: '规则库', desc: '期刊收稿范围、字数/图表/文献要求', workstation: '审稿' },
    '英文润色库': { type: '规范库', desc: '英文学术写作术语对照与表达规范', workstation: '润色' },
    '学科知识库': { type: '学科库', desc: '已发表论文与学科研究热点趋势', workstation: '选题' },
    '专家库': { type: '专家库', desc: '学科领域专家信息与研究方向', workstation: '选题' }
  },

  // 当 Store 中无知识库时，构建内置虚拟知识库条目
  _getBuiltinKBs(taskType) {
    const taskKBMap = {
      proofread: ['校对规范库'],
      review: ['录用案例库', '拒稿缺陷库', '期刊规则库'],
      polish: ['英文润色库'],
      topic: ['学科知识库', '专家库']
    };
    const names = taskKBMap[taskType] || [];
    return names.map(name => {
      const meta = this._builtinKBMeta[name] || {};
      // 从 snippetsMap 获取条目数作为向量数
      const snippets = this._getBuiltinSnippets(name);
      return {
        id: 'builtin-' + name,
        name,
        type: meta.type || '规范库',
        desc: meta.desc || '',
        workstation: meta.workstation || '',
        filesList: [],
        vectors: snippets.length
      };
    });
  },

  // 获取内置规范条目（供 _getBuiltinKBs 使用）
  _getBuiltinSnippets(kbName) {
    // 复用 _generateSnippets 中的 snippetsMap 定义
    // 由于 snippetsMap 是 _generateSnippets 的局部变量，这里重新定义一份
    const snippetsMap = this._snippetsMap || (this._snippetsMap = this._buildSnippetsMap());
    const candidates = snippetsMap[kbName] || (kbName.includes('校对') ? snippetsMap['校对规范库'] : []);
    return candidates;
  },

  // 构建 snippetsMap（延迟初始化，供 _getBuiltinSnippets 和 _generateSnippets 共用）
  _buildSnippetsMap() {
    return {
      '校对规范库': [
        '语言文字 #L-0001: 不得出现错别字、多字、漏字。常见易错词："的/地/得"、"做/作"、"即/既"、"在/再"。',
        '语言文字 #L-0002: 标点符号使用须规范——中文使用全角标点（，。；：！？），英文使用半角标点（,.;:!?）。',
        '语言文字 #L-0003: 引号嵌套：外层用双引号\u201C\u201D，内层用单引号\u2018\u2019。书名号《》不得用于非书名场景。',
        '语言文字 #L-0004: 并列项之间使用顿号（、），最后两项用"和"或"及"连接，不用顿号。',
        '语法句法 #G-0001: 主语残缺检查——"通过……使……"、"由于……因此……"等句式常导致主语缺失。',
        '语法句法 #G-0002: 动宾搭配——检查"进行+动词"冗余结构，如"进行了分析"→"分析了"或"进行了……分析"→去除冗余量词。',
        '语法句法 #G-0003: 句式杂糅——避免"其原因是由于"→"其原因是"或"这是由于"，"据……显示"→"据……报道"或"……显示"。',
        '语法句法 #G-0004: 句式完整性——每个句子必须有明确主谓结构，避免长句中谓语缺失或逻辑跳跃。',
        '术语规范 #T-0001: 术语全称首次出现必须标注英文全称，格式：中文全称（English Full Name, 简称）。后续可使用简称。',
        '术语规范 #T-0002: 同一术语全文统一——同一概念不得使用多个不同中文译名，如不能同时用"深度学习"和"深度神经网络"指同一事物。',
        '术语规范 #T-0003: 专业术语须使用学科标准译名，不使用生造词或非主流译法。',
        '格式规范 #F-0001: 标题层级——一级标题用"1"，二级用"1.1"，三级用"1.1.1"，不使用"一、"或"(一)"。',
        '格式规范 #F-0002: 图号与文字间不应有空格——"如图1所示"而非"如图 1 所示"。表序号同理。',
        '格式规范 #F-0003: 图题位于图下方以"图X"开头，表题位于表上方以"表X"开头。',
        '格式规范 #F-0004: 数值范围使用"~"连接，如"35%~92%"，不使用"到"或"—"。单位与数值之间空半角空格，如"35 km"。',
        '格式规范 #F-0005: 参考文献编号格式：[序号] 作者. 题名[J]. 刊名, 年, 卷(期): 起止页码。英文参考文献作者姓在前名在后缩写。',
        '学术规范 #A-0001: 摘要中避免使用"了"、"的"等口语化助词，保持客观陈述语气。摘要不超过300字。',
        '学术规范 #A-0002: 引言须包含：研究背景→研究现状与不足→本文贡献→论文结构。缺一不可。',
        '学术规范 #A-0003: 结论须与摘要和研究目标呼应，不得引入新概念或新数据。',
        '学术规范 #A-0004: 引用他人工作必须标注参考文献，直接引用需加引号并注明页码。',
        '数据表达 #D-0001: 百分数保留1位小数，如"35.2%"；p值精确到3位小数，如"p=0.023"。',
        '数据表达 #D-0002: 表格数据须注明单位，统计检验须报告检验统计量和p值。',
        '数据表达 #D-0003: 数据呈现要有明确的测量精度和有效数字位数，不随意增减小数位数。',
      ],
      '录用案例库': [
        '录用案例 #AC-0156: 创新点突出的文章，评审关注方法的原创性和实验充分性。正面意见：方法设计合理，对比实验全面。',
        '录用案例 #AC-0189: 写作规范、逻辑清晰是录用的重要加分项。文献综述全面，讨论深入透彻。',
        '录用案例 #AC-0203: 数据集验证充分（≥3个公开数据集）的文章录取率高出平均35%。',
        '录用案例 #AC-0231: 计算复杂度分析和可解释性讨论是高分区论文的常见特征。',
      ],
      '拒稿缺陷库': [
        '缺陷条目 #KD-0089: 创新点不突出——引言未充分分析现有方法的局限性，未与最新SOTA方法对比。',
        '缺陷条目 #KD-0124: 数据集验证不充分——仅在1-2个数据集上验证，缺少实际应用场景测试。',
        '缺陷条目 #KD-0067: 可解释性分析缺失——未使用Grad-CAM等可视化方法进行特征分析。',
        '缺陷条目 #KD-0145: 实验对比不公平——对比方法参数未调优，导致结果偏差。',
        '缺陷条目 #KD-0078: 文献综述陈旧——近2年相关文献引用不足（<5篇），研究现状分析不够。',
      ],
      '期刊规则库': [
        '规则 #R-0001: 收稿范围——城市科学、地理学、环境科学、水利工程、城乡规划等相关领域。',
        '规则 #R-0005: 正文字数——研究论文8000-12000字，综述论文10000-15000字。',
        '规则 #R-0012: 图表数量——研究论文不超过12幅图表，综述不超过15幅。',
        '规则 #R-0018: 参考文献——研究论文30-50篇，近5年文献占比≥50%。',
        '规则 #R-0022: 重复率——全文总重复率<15%，单篇重复率<3%。',
      ],
      '英文润色库': [
        '术语对照 #E-0101: "城市洪涝"→"urban flood" (非"urban waterlogging")',
        '术语对照 #E-0155: "韧性理论"→"resilience theory"',
        '术语对照 #E-0203: "适应性治理"→"adaptive governance"',
        '表达规范 #E-0052: 避免"which pose a serious threat to"→使用"posing threats to"更简洁。',
        '表达规范 #E-0088: "Under the dual background"→"Against the backdrop"更地道。',
        '体例规范 #E-0030: 英文摘要300词以内，使用过去时描述方法，现在时描述结论。',
      ],
      '学科知识库': [
        '已发表论文 #DP-0342: 《变化环境下城市洪涝风险管理》2024，作者: 刘建国等，被引56次。',
        '政策文件 #P-0012: 国家"十四五"规划——建设海绵城市，提升城市防洪排涝能力。',
        '竞争期刊分析: 《水利学报》2024-2025年已发表8篇城市洪涝专题论文；《地理学报》5篇。',
        '研究热点趋势: 2024-2025年"城市洪涝+韧性+气候变化"为SCI/SSCI高被引关键词组合。',
      ],
      '专家库': [
        '专家 #EX-0089: 李明华，清华大学教授，城市水利方向，H指数34，近3年发表论文12篇。',
        '专家 #EX-0123: 王建国，同济大学教授，海绵城市方向，主持国自然重点项目。',
        '专家 #EX-0156: 陈志远，南京大学研究员，极端降雨方向，Nature子刊发文3篇。',
        '专家 #EX-0201: 刘建国，武汉大学教授，城市内涝模拟方向，开发SWMM改进模型。',
      ]
    };
  },

  search(text, taskType) {
    const allKB = this._getKBData();
    if (!allKB || allKB.length === 0) {
      console.warn('[KBEmbedder] 知识库尚未加载，无法注入规范上下文');
      return '';
    }
    const taskKBMap = {
      proofread: ['校对规范库', '校对知识库'],
      review: ['录用案例库', '拒稿缺陷库', '期刊规则库'],
      polish: ['英文润色库'],
      topic: ['学科知识库', '专家库']
    };
    const targetNames = taskKBMap[taskType] || [];
    let relevantKB = allKB.filter(kb => targetNames.some(n => kb.name.includes(n)));
    if (taskType === 'proofread') {
      relevantKB = relevantKB.filter(kb =>
        !kb.workstation || kb.workstation.includes('校对')
      );
    }
    if (relevantKB.length === 0) return '';
    return this._buildKBContext(text, taskType, relevantKB);
  },

  // 构建知识库上下文文本（抽取公共逻辑）
  _buildKBContext(text, taskType, relevantKB) {
    console.log(`[KBEmbedder] 已匹配知识库（${taskType}）：${relevantKB.map(k => k.name).join(', ')}`);

    // 先提取关键词
    const keywords = this._extractKeywords(text);

    // 构建知识库上下文
    const parts = [];
    parts.push('\n══════════════════════════════════════');
    parts.push('【知识库强制规范 — 你必须严格执行以下规则】');
    parts.push('以下内容来自系统知识库，是你进行校对工作的核心依据。');
    parts.push('每发现一个问题时，必须对照知识库中对应的规范条目。');
    parts.push('══════════════════════════════════════\n');

    relevantKB.forEach(kb => {
      const entryCount = kb.entries ? kb.entries.length : 0;
      parts.push(`\n▸ ${kb.name}（${kb.type}，${entryCount}条规范）`);
      parts.push(`  用途：${kb.desc || ''}`);

      const snippets = this._generateSnippets(kb, keywords);
      parts.push(snippets);
    });

    parts.push('\n──────────────────────────────────────');
    parts.push('【重要提醒】校对输出时，每条修改建议的 reason 字段应引用具体规范编号（如 #L-0001）。');
    parts.push('──────────────────────────────────────\n');
    return parts.join('\n');
  },

  /**
   * 从文本中提取关键词（支持中文分词）
   */
  _extractKeywords(text) {
    if (!text) return [];
    // 混合提取：中文按常见学术词汇切分，英文按空格分词
    const cleaned = text.replace(/[，。、；：""''！？\n\r（）\(\)\[\]【】\d+]/g, ' ').replace(/\s+/g, ' ').trim();
    // 提取2-6字的中文词组和英文单词
    const segments = [];
    // 匹配中文连续字符：2-6个字
    const chineseMatches = cleaned.match(/[\u4e00-\u9fff]{2,6}/g);
    if (chineseMatches) segments.push(...chineseMatches);
    // 匹配英文单词
    const englishMatches = cleaned.match(/[a-zA-Z]{2,}/g);
    if (englishMatches) segments.push(...englishMatches);
    const freq = {};
    segments.forEach(w => { freq[w] = (freq[w] || 0) + 1; });
    return Object.entries(freq)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(e => e[0]);
  },

  /**
   * 根据库类型生成规范条目（基于服务端真实知识库条目）
   */
  _generateSnippets(kb, keywords) {
    const entries = ((kb.entries || []).map(e => e.content || '')).filter(Boolean);
    let relevant = entries;
    if (keywords.length > 0 && entries.length > 0) {
      const scored = entries.map(s => {
        let score = 0;
        keywords.forEach(kw => {
          if (s.includes(kw)) score += 2;
          if (kw.length >= 2) {
            for (let i = 0; i < kw.length - 1; i++) {
              if (s.includes(kw.substring(i, i + 2))) score += 0.5;
            }
          }
        });
        return { s, score };
      });
      const sorted = scored.sort((a, b) => b.score - a.score);
      const topN = sorted.slice(0, 12);
      const selectedSet = new Set(topN.map(x => x.s));
      relevant = entries.filter(s => selectedSet.has(s));
      if (relevant.length === 0) relevant = entries.slice(0, 10);
    }

    const parts = [];
    parts.push('【规范条目】以下规范必须严格遵守：');
    parts.push(relevant.map(s => '  • ' + s).join('\n'));

    // 附加：引用知识库中已上传的真实文件
    if (kb.filesList && kb.filesList.length > 0) {
      parts.push('\n【已上传知识库文档】校对时请结合以下文档中的规范：');
      kb.filesList.forEach((f, i) => {
        parts.push(`  ${i + 1}. ${f}`);
      });
    }

    return parts.join('\n');
  }
};

// 问题类型中文标签映射（客户端映射，减少API输出token浪费）
const ISSUE_TYPE_LABELS = {
  text_basic: '文字基础错误',
  grammar_logic: '语句语法与逻辑',
  heading_seq: '标题层级与序号',
  chart_formula: '图表公式核查',
  english: '英文内容准确性',
  terminology: '专业术语规范',
  number_unit: '数字与计量单位',
  reference: '参考文献与引用',
  consistency: '全文表述统一性',
  redundancy: '冗余与学术严谨性',
  // 向后兼容旧类型
  typo: '错别字',
  grammar: '语病',
  term: '术语规范',
  format: '格式序号',
  logic: '逻辑一致性',
  ref: '参考文献',
};

function getIssueTypeLabel(type) {
  return ISSUE_TYPE_LABELS[type] || type || '其他';
}

// 从模型输出中稳健提取 JSON（兼容 ```json 代码块包裹、裸 JSON、前后多余文字）
function _extractJSON(text) {
  if (!text) return null;
  let s = String(text).trim();
  // 去除 ```json ... ``` 或 ``` ... ``` 包裹
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fence) s = fence[1].trim();
  // 尝试直接解析
  try { return JSON.parse(s); } catch (_) { /* continue */ }
  // 截取第一个 { 或 [ 到最后一个 } 或 ]
  const startObj = s.indexOf('{');
  const startArr = s.indexOf('[');
  let start = -1, endChar = '';
  if (startObj >= 0 && (startArr < 0 || startObj < startArr)) { start = startObj; endChar = '}'; }
  else if (startArr >= 0) { start = startArr; endChar = ']'; }
  if (start < 0) return null;
  const end = s.lastIndexOf(endChar);
  if (end > start) {
    try { return JSON.parse(s.slice(start, end + 1)); } catch (_) { /* give up */ }
  }
  return null;
}

const DeepSeekAPI = {
  // 默认配置（注意：DeepSeek API Key 仅存于服务端，浏览器不持有）
  _config: {
    model: 'deepseek-chat',            // 映射为 DeepSeek-V4-Pro
    modelDisplayName: 'DeepSeek-V4-Pro',
    temperature: 0.7,
    maxTokens: 4096,
    streamEnabled: true,
    timeout: 60000,
    maxRetries: 2,

    // 用量统计
    totalCalls: 0,
    totalTokens: 0,
    callHistory: [],
    dailyLimit: 500,
    singleDocLimit: 50
  },

  // 服务端配置状态（登录后由 refreshServerStatus 填充）
  _serverConfigured: false,
  _serverModel: 'deepseek-chat',

  // 初始化：从 Store 加载本地偏好（温度/上限等），不再加载 Key
  init() {
    let saved = Store.data.apiConfig;
    if (!saved || Object.keys(saved).length === 0) {
      const backup = localStorage.getItem('paper_review_api_config');
      if (backup) {
        try { saved = JSON.parse(backup); } catch (e) { /* ignore */ }
      }
    }
    if (saved && Object.keys(saved).length > 0) {
      delete saved.apiKey; // 不再保留任何 Key 在浏览器
      Object.assign(this._config, saved);
    }
    const settings = Store.getSettings();
    if (settings.dailyCallLimit) this._config.dailyLimit = settings.dailyCallLimit;
    if (settings.singleDocCallLimit) this._config.singleDocLimit = settings.singleDocLimit;
  },

  // 获取配置
  getConfig() {
    return { ...this._config };
  },

  // 更新配置并持久化（本地偏好，不含 Key）
  updateConfig(updates) {
    Object.assign(this._config, updates);
    const toSave = { ...this._config };
    delete toSave.apiKey;
    Store.data.apiConfig = toSave;
    Store._save();
  },

  // 是否已可调用：需已登录且服务端已配置 Key
  isConfigured() {
    return Auth.isAuthed() && !!this._serverConfigured;
  },

  // 从服务端获取 AI 状态（Key 是否配置、模型名）
  async refreshServerStatus() {
    try {
      const r = await fetch('/api/ai/status', { headers: Auth.headers() });
      if (!r.ok) { this._serverConfigured = false; return null; }
      const d = await r.json();
      this._serverConfigured = !!d.configured;
      this._serverModel = d.model || this._config.modelDisplayName;
      return d;
    } catch (e) {
      this._serverConfigured = false;
      return null;
    }
  },

  // 检查速率限制
  checkRateLimit() {
    const today = new Date().toISOString().split('T')[0];
    const todayCalls = this._config.callHistory.filter(
      c => c.time.startsWith(today)
    ).length;
    if (todayCalls >= this._config.dailyLimit) {
      return { allowed: false, reason: `已达到单日调用上限 (${this._config.dailyLimit})` };
    }
    return { allowed: true, remaining: this._config.dailyLimit - todayCalls };
  },

  // 基础调用（非流式）—— 经服务端代理，浏览器不持有 Key
  async chat(messages, options = {}) {
    const rateCheck = this.checkRateLimit();
    if (!rateCheck.allowed) {
      throw new Error(rateCheck.reason);
    }

    const config = {
      model: this._config.model,
      temperature: options.temperature ?? this._config.temperature,
      max_tokens: options.maxTokens ?? this._config.maxTokens,
      stream: false,
      messages
    };

    let lastError = null;
    for (let attempt = 0; attempt <= this._config.maxRetries; attempt++) {
      try {
        const response = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...Auth.headers() },
          body: JSON.stringify(config),
          signal: AbortSignal.timeout(this._config.timeout)
        });

        if (!response.ok) {
          let errMsg = `AI 请求失败 (${response.status})`;
          try { const j = await response.json(); errMsg = j.error || j.detail || errMsg; } catch (_) {}
          throw new Error(errMsg);
        }

        const data = await response.json();
        const content = data.content || '';
        const finishReason = data.finishReason || 'stop';
        const usage = data.usage || {};

        this._recordCall(config.model, usage.total_tokens || this._estimateTokens(JSON.stringify(messages) + content));

        if (finishReason === 'length') {
          console.warn(`[DeepSeek] 响应被截断(finish_reason=length)`);
        }

        return {
          content,
          finishReason,
          truncated: finishReason === 'length',
          usage: {
            promptTokens: usage.prompt_tokens || 0,
            completionTokens: usage.completion_tokens || 0,
            totalTokens: usage.total_tokens || 0
          },
          model: data.model || config.model
        };
      } catch (e) {
        lastError = e;
        if (attempt < this._config.maxRetries) {
          console.warn(`AI 调用失败，第${attempt + 1}次重试...`, e.message);
          await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
        }
      }
    }
    throw lastError;
  },

  // 流式调用 —— 经服务端代理（SSE 透传，浏览器不持有 Key）
  async chatStream(messages, onChunk, options = {}) {
    const rateCheck = this.checkRateLimit();
    if (!rateCheck.allowed) {
      throw new Error(rateCheck.reason);
    }

    const config = {
      model: this._config.model,
      temperature: options.temperature ?? this._config.temperature,
      max_tokens: options.maxTokens ?? this._config.maxTokens,
      stream: true,
      messages
    };

    let lastError = null;
    for (let attempt = 0; attempt <= this._config.maxRetries; attempt++) {
      try {
        const response = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...Auth.headers() },
          body: JSON.stringify(config),
          signal: AbortSignal.timeout(this._config.timeout * 2)
        });

        if (!response.ok) {
          let errMsg = `AI 请求失败 (${response.status})`;
          try { const j = await response.json(); errMsg = j.error || j.detail || errMsg; } catch (_) {}
          throw new Error(errMsg);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let fullContent = '';
        let totalTokens = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          const chunk = decoder.decode(value, { stream: true });
          const lines = chunk.split('\n').filter(line => line.trim().startsWith('data: '));

          for (const line of lines) {
            const jsonStr = line.replace('data: ', '').trim();
            if (jsonStr === '[DONE]') break;

            try {
              const parsed = JSON.parse(jsonStr);
              const delta = parsed.choices?.[0]?.delta?.content || '';
              if (delta) {
                fullContent += delta;
                if (onChunk) onChunk(delta, fullContent);
              }
            } catch (e) {
              // 跳过解析错误的行
            }
          }
        }

        totalTokens = this._estimateTokens(JSON.stringify(messages)) + this._estimateTokens(fullContent);
        this._recordCall(config.model, totalTokens);

        return {
          content: fullContent,
          usage: { totalTokens },
          model: config.model
        };
      } catch (e) {
        lastError = e;
        if (attempt < this._config.maxRetries) {
          console.warn(`流式AI调用失败，第${attempt + 1}次重试...`, e.message);
          await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
        }
      }
    }
    throw lastError;
  },

  // 连接测试（查询服务端 AI 状态，不再直连 DeepSeek）
  async testConnection() {
    if (!Auth.isAuthed()) {
      return { success: false, message: '请先登录' };
    }
    try {
      const d = await this.refreshServerStatus();
      if (d && d.configured) {
        return { success: true, message: `连接成功！服务端模型: ${d.model}` };
      }
      return { success: false, message: '服务端未配置 DeepSeek API Key，请联系部署者' };
    } catch (e) {
      return { success: false, message: `连接失败: ${e.message}` };
    }
  },

  // 记录调用
  _recordCall(model, tokens) {
    this._config.totalCalls++;
    this._config.totalTokens += tokens || 0;
    this._config.callHistory.unshift({
      time: new Date().toISOString(),
      model: model || this._config.model,
      tokens: tokens || 0
    });
    // 最多保留500条记录
    if (this._config.callHistory.length > 500) {
      this._config.callHistory = this._config.callHistory.slice(0, 500);
    }
    // 持久化
    Store.data.apiConfig = { ...this._config };
    Store._save();
  },

  // 获取用量统计
  getUsageStats() {
    const today = new Date().toISOString().split('T')[0];
    const todayCalls = this._config.callHistory.filter(c => c.time.startsWith(today));
    const todayTokens = todayCalls.reduce((sum, c) => sum + (c.tokens || 0), 0);

    // 本月统计
    const thisMonth = today.substring(0, 7);
    const monthCalls = this._config.callHistory.filter(c => c.time.startsWith(thisMonth));
    const monthTokens = monthCalls.reduce((sum, c) => sum + (c.tokens || 0), 0);

    return {
      totalCalls: this._config.totalCalls,
      totalTokens: this._config.totalTokens,
      todayCalls: todayCalls.length,
      todayTokens,
      todayRemaining: Math.max(0, this._config.dailyLimit - todayCalls.length),
      monthCalls: monthCalls.length,
      monthTokens,
      dailyLimit: this._config.dailyLimit,
      model: this._config.modelDisplayName
    };
  },

  // 估算 Token 数（粗略：中文 ~1.5 token/字，英文 ~1.3 token/词）
  _estimateTokens(text) {
    if (!text) return 0;
    const chineseChars = (text.match(/[\u4e00-\u9fff]/g) || []).length;
    const englishWords = (text.match(/[a-zA-Z]+/g) || []).length;
    return Math.ceil(chineseChars * 1.5 + englishWords * 1.3 + 50);
  },

  // ===== 便捷方法：针对四大工作台 =====

  // 校对：逐段检测问题（先检索知识库）
  /**
   * 校对：逐段分块发送给 DeepSeek，每块返回带段落索引的问题列表
   * @param {string[]} paragraphs - 文档段落数组
   * @param {string} strictness - 严格程度
   * @returns {Promise<Object[]>} 合并后的问题列表，每条含 paraId
   */

  // 解析校对API返回的JSON（支持精简格式和完整格式，含截断恢复）
  _parseProofreadJSON(result, chunkIndex) {
    let jsonStr = result.content || '';
    if (!jsonStr || jsonStr.trim().length === 0) return [];

    // 提取代码块中的JSON
    const jsonMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    if (jsonMatch) jsonStr = jsonMatch[1];
    jsonStr = jsonStr.trim();

    // 如果不以[开头，尝试找到第一个[
    const firstBracket = jsonStr.indexOf('[');
    if (firstBracket > 0) jsonStr = jsonStr.substring(firstBracket);

    // 尝试直接解析
    try {
      return JSON.parse(jsonStr);
    } catch (_) {
      // 截断恢复：找到最后一个完整的 } 并补上 ]
      const lastBrace = jsonStr.lastIndexOf('}');
      if (lastBrace > 0) {
        try {
          const recovered = jsonStr.substring(0, lastBrace + 1) + ']';
          const issues = JSON.parse(recovered);
          console.warn(`[DeepSeek] 第${chunkIndex + 1}部分JSON被截断，已恢复 ${issues.length} 条问题`);
          return issues;
        } catch (_2) {
          // 尝试逐个对象提取（暴力恢复）
          const issues = [];
          const objRegex = /\{[^{}]+\}/g;
          let match;
          while ((match = objRegex.exec(jsonStr)) !== null) {
            try {
              issues.push(JSON.parse(match[0]));
            } catch (_) {}
          }
          if (issues.length > 0) {
            console.warn(`[DeepSeek] 第${chunkIndex + 1}部分JSON暴力恢复 ${issues.length} 条问题`);
            return issues;
          }
        }
      }
      console.warn(`[DeepSeek] 第${chunkIndex + 1}部分JSON解析失败，返回空数组`);
      return [];
    }
  },

  // 标准化问题对象：精简格式(p/t/o/s/r/v) → 完整格式(paraIndex/type/original/suggestion/reason/severity/typeLabel/paraId/location)
  _normalizeIssue(iss, chunk) {
    // 兼容两种格式
    const paraIndex = iss.p ?? iss.paraIndex ?? (chunk.startIndex + 1);
    const type = iss.t ?? iss.type ?? 'text_basic';
    const original = iss.o ?? iss.original ?? '';
    const suggestion = iss.s ?? iss.suggestion ?? '';
    const reason = iss.r ?? iss.reason ?? '';
    const severity = iss.v ?? iss.severity ?? 'medium';

    return {
      paraIndex,
      type,
      typeLabel: getIssueTypeLabel(type),
      original,
      suggestion,
      reason,
      severity,
      paraId: paraIndex,
      location: `第${paraIndex}段`
    };
  },

  // 二次深度扫描：当首次校对问题过少时，用更激进的prompt重新校对
  async _deepRetryProofread(chunk, chunkIndex, totalChunks, kbContext, strictnessMap, strictness) {
    const retryPrompt = `【角色】你是严谨的专业学术论文校对编辑（${this._config.modelDisplayName}）。前一次校对未发现问题，请再做一次仔细复核，重点排查是否遗漏了明显的文字、语法、术语或表述问题。

${kbContext}

【本次复核范围（仅内容质量，不含排版格式）】
- 错别字、漏字、多字、形近字、音近字、繁简混用
- 语法：句式杂糅/成分残缺/语义重复/搭配不当/逻辑断层
- 英文拼写/大小写/单复数/时态/标点空格/中式英语
- 术语：同概念术语统一、专有名词准确、缩略语规范
- 表述：冗余、绝对化、主观臆断、前后不一致

【要求】
- 只补充你确信遗漏的真实问题；若确认无误，返回空数组即可，不要凑数
- 出错原文(o)必须逐字对应文档真实文本

【输出格式】只返回JSON数组：
\`\`\`json
[{"p":段落编号,"t":"类型代码","o":"出错原文","s":"修改建议","r":"原因(简短)","v":"high|medium|low"}]
\`\`\`
类型代码：text_basic,grammar_logic,english,terminology,consistency,redundancy`;

    try {
      const result = await this.chat([
        { role: 'system', content: retryPrompt },
        { role: 'user', content: `这是文档的第${chunkIndex + 1}/${totalChunks}部分。请仔细复核，仅补充遗漏的真实问题：\n\n${chunk.text}` }
      ], { temperature: 0.4, maxTokens: 8192 });

      const retryIssues = this._parseProofreadJSON(result, chunkIndex);
      if (Array.isArray(retryIssues) && retryIssues.length > 0) {
        return retryIssues.map(iss => this._normalizeIssue(iss, chunk));
      }
    } catch (e) {
      console.warn(`[DeepSeek] 二次扫描失败:`, e.message);
    }
    return [];
  },

  // 全文一致性专项校验：跨段落术语统一/表述一致（分块校对无法覆盖，单独对全文做一次）
  async _checkGlobalConsistency(fullText, issues, kbContext) {
    if (!this.isConfigured()) return [];
    const MAX = 16000;
    const text = fullText.length > MAX
      ? fullText.slice(0, MAX) + '\n\n[注：原文较长，以上为前部分内容，请结合已知问题判断后续一致性]'
      : fullText;

    const known = (issues || [])
      .filter(i => ['terminology', 'consistency', 'english'].includes(i.type))
      .map(i => `- "${(i.original || '').substring(0, 60)}" → "${(i.suggestion || '').substring(0, 60)}" (${i.type})`)
      .join('\n');

    const prompt = `你是专业学术论文校对编辑（${this._config.modelDisplayName}）。已对全文做了分段校对，现在请你基于【完整全文】做一次"跨段落一致性"专项检查——这是分块校对无法覆盖的盲区。

【检查重点】
1. 术语/译名一致性：同一概念在全文是否用了不同中文译名或不同英文写法
2. 缩略语一致性：同一缩略语全文写法与含义是否统一
3. 表述一致性：同一指标、方法、结论在不同段落的表述是否矛盾
4. 指称一致性：变量符号、专有名词、关键结论前后是否统一

【已知问题（供参考，请勿重复报告）】
${known || '（无）'}

【核心原则】
- 只报告跨段落才能发现的、分段校对遗漏的真实不一致；分段内已报过的问题不要重复
- 出错原文(o)必须逐字精确对应全文真实文本，并标注其所在段落号(p)
- 没有跨段落问题就返回空数组 []，不要凑数

【输出格式】只返回JSON数组：
\`\`\`json
[{"p":段落编号,"t":"consistency","o":"出错原文(逐字)","s":"修改建议","r":"原因(30字内)","v":"high|medium|low"}]
\`\`\`
不要输出多余文字。`;

    try {
      const result = await this.chat([
        { role: 'system', content: prompt },
        { role: 'user', content: `【完整全文】\n${text}` }
      ], { temperature: 0.3, maxTokens: 4096 });

      const consIssues = this._parseProofreadJSON(result, -1);
      if (Array.isArray(consIssues) && consIssues.length > 0) {
        const normalized = consIssues.map(iss => {
          const norm = this._normalizeIssue(iss, { startIndex: 0 });
          norm.crossChunk = true;
          return norm;
        });
        console.log(`[DeepSeek] 全文一致性校验发现 ${normalized.length} 个跨段落问题`);
        return normalized;
      }
    } catch (e) {
      console.warn('[DeepSeek] 全文一致性校验失败:', e.message);
    }
    return [];
  },

  async proofread(paragraphs, strictness = 'standard', onProgress = null) {
    const strictnessMap = {
      loose: '校对范围：仅检查文字基础错误（错别字/漏字/多字）和明显语病，其余维度从简。',
      standard: '校对范围：全覆盖六大内容维度（文字基础/语法逻辑/英文/术语/表述统一/学术严谨），重点排查明显错误与术语一致性。',
      strict: '校对范围：六大内容维度逐句严格检查，特别关注术语全文统一、逻辑连贯、表述严谨等深层问题。'
    };

    if (!Array.isArray(paragraphs) || paragraphs.length === 0) {
      return [];
    }

    // 先检索校对规范库（基于全部段落提取关键词）
    // 校对工作台仅参考校对知识库，不嵌入任何其他知识库（录用库/拒稿库/润色库等）
    const fullText = paragraphs.join('\n');
    const kbContext = KBEmbedder.search(fullText, 'proofread');

    // 按约800字拆分文档（平衡聚焦度与语义完整性，避免切断论证段落）
    const TARGET_CHARS = 800;
    const chunks = [];
    let currentParas = [];
    let currentChars = 0;
    let chunkStartIndex = 0;

    for (let i = 0; i < paragraphs.length; i++) {
      const para = paragraphs[i];
      const paraLen = String(para).length;

      // 累计超过目标字数且当前块已有内容 → 结束当前块，开启新块
      if (currentChars + paraLen > TARGET_CHARS && currentParas.length > 0) {
        chunks.push({
          startIndex: chunkStartIndex,
          text: currentParas.map((p, j) => `[段落${chunkStartIndex + j + 1}] ${p}`).join('\n\n')
        });
        currentParas = [];
        currentChars = 0;
        chunkStartIndex = i;
      }

      currentParas.push(para);
      currentChars += paraLen;
    }
    // 最后一批
    if (currentParas.length > 0) {
      chunks.push({
        startIndex: chunkStartIndex,
        text: currentParas.map((p, j) => `[段落${chunkStartIndex + j + 1}] ${p}`).join('\n\n')
      });
    }

    console.log(`[DeepSeek] 文档已拆分为 ${chunks.length} 部分（每部分约${TARGET_CHARS}字），开始逐部分校对。API已配置: ${this.isConfigured() ? '是' : '否'}`);

    const allIssues = [];
    let idCounter = 1;

    // 逐块调用 DeepSeek
    for (let c = 0; c < chunks.length; c++) {
      const chunk = chunks[c];

      // 进度回调
      if (typeof onProgress === 'function') {
        onProgress(c + 1, chunks.length);
      }

      const systemPrompt = `【角色】你是深耕各学科的专业学术论文校对编辑（${this._config.modelDisplayName}），擅长学术论文的语言文字与内容质量校对。

${kbContext}

【校对范围说明】
本次校对聚焦于语言文字与内容表达质量，不检查排版格式类问题（标题序号格式、图表公式编号、数字单位格式、参考文献著录格式等由专门格式环节处理，不在本次范围内）。

【校对维度（逐段、逐句覆盖）】
1.文字基础：错别字/漏字/多字/形近字/音近字/繁简混用
2.语法逻辑：句式杂糅/成分残缺/语义重复/语序颠倒/搭配不当/逻辑断层/主观臆断
3.英文内容：拼写/大小写/单复数/时态/标点空格/中式英语
4.术语规范：关注"译名/用法是否正确"——专有名词与英译准确性、缩略语首次出现须标注全称
5.表述统一：关注"前后是否一致"——同一概念全文须用同一表述，禁止同一意思出现多种写法
6.学术严谨：绝对化表述/冗余语句/不严谨表述/主观臆断

【核心原则】
- 只报告你确信真实存在的具体问题；没有问题的段落就返回空数组 []，绝不臆造或凑数
- 逐段、逐句扫描：每个句子从错别字→语法→标点→术语→表述冗余逐项排查
- 准确性优先于召回率：宁可少报已确认的，绝不误报不确定的
- 每条问题的"出错原文(o)"必须逐字精确对应文档中真实存在的文本，不得改写、概括或臆造
- 英文术语/译法若你不确定其正误，按"建议核对"标注（severity 用 low），不要断言为错误
- 严重程度(v)判定：high=明显错误影响理解；medium=表述不当但不影响理解；low=建议优化项
${strictnessMap[strictness] || strictnessMap.standard}

【输出格式】只返回JSON数组，每条问题用简洁格式：
\`\`\`json
[{"p":段落编号,"t":"类型代码","o":"出错原文(逐字精确且必须真实存在)","s":"修改建议","r":"原因(30字以内简要说明)","v":"high|medium|low"}]
\`\`\`
类型代码从以下选择：text_basic,grammar_logic,english,terminology,consistency,redundancy
原因(r)用30字以内简要说明修改理由，如"了字冗余，建议删除"、"术语前后不一致，全文应统一"

【示例】
片段："本研究采用了CNN网络进行特征提取。CNN模型在图像识别中表现良好。卷积神经网络是深度学习的重要方法。"
输出：
\`\`\`json
[{"p":3,"t":"consistency","o":"卷积神经网络是深度学习的重要方法","s":"建议统一为CNN表述，前文已用CNN指代","r":"同一概念前后表述不一致","v":"medium"}]
\`\`\`
不要输出typeLabel，不要输出多余文字。`;

      try {
        const result = await this.chat([
          { role: 'system', content: systemPrompt },
          { role: 'user', content: chunk.text }
        ], { temperature: 0.3, maxTokens: 8192 });

        // 解析 API 返回的 JSON（支持精简格式 p/t/o/s/r/v 和完整格式）
        let chunkIssues = this._parseProofreadJSON(result, c);

        if (Array.isArray(chunkIssues) && chunkIssues.length > 0) {
          // 标准化字段：精简格式 → 完整格式
          chunkIssues = chunkIssues.map(iss => this._normalizeIssue(iss, chunk));

          console.log(`[DeepSeek] 第${c + 1}/${chunks.length}部分：发现 ${chunkIssues.length} 个问题${result.truncated ? '(响应被截断!)' : ''}`);

          chunkIssues.forEach(iss => {
            allIssues.push({ ...iss, id: idCounter++ });
          });
        } else {
          console.warn(`[DeepSeek] 第${c + 1}/${chunks.length}部分：首次未发现问题，启动二次复核...`);
          // 首次未发现问题，二次仔细复核（仅补齐真实遗漏，不凑数）
          const retryIssues = await this._deepRetryProofread(chunk, c, chunks.length, kbContext, strictnessMap, strictness);
          if (retryIssues && retryIssues.length > 0) {
            const normalized = retryIssues.map(iss => this._normalizeIssue(iss, chunk));
            console.log(`[DeepSeek] 二次复核补充 ${normalized.length} 个问题`);
            normalized.forEach(iss => {
              allIssues.push({ ...iss, id: idCounter++ });
            });
          }
        }
      } catch (e) {
        console.warn(`DeepSeek proofread chunk ${c} failed:`, e.message);
        continue;
      }
    }

    console.log(`[DeepSeek] 全部 ${chunks.length} 部分校对完成，原始问题 ${allIssues.length} 个，正在去重与汇总...`);

    // === 汇总步骤1：去重（相同 original + 相同 type 视为重复） ===
    const seen = new Set();
    let dedupedIssues = [];
    for (const iss of allIssues) {
      const key = (iss.original || '').trim() + '|' + (iss.type || '');
      if (!seen.has(key)) {
        seen.add(key);
        dedupedIssues.push(iss);
      }
    }
    console.log(`[DeepSeek] 去重后剩余 ${dedupedIssues.length} 个问题（去除 ${allIssues.length - dedupedIssues.length} 个重复）`);

    // 重新编号
    dedupedIssues.forEach((iss, i) => { iss.id = i + 1; });

    // === 汇总步骤1.5：全文一致性专项校验（跨段落/术语统一是分块校对盲区） ===
    if (this.isConfigured() && chunks.length > 1) {
      try {
        const crossIssues = await this._checkGlobalConsistency(fullText, dedupedIssues, kbContext);
        if (crossIssues.length > 0) {
          crossIssues.forEach(iss => {
            const key = (iss.original || '').trim() + '|' + (iss.type || '');
            if (!seen.has(key)) {
              seen.add(key);
              dedupedIssues.push(iss);
            }
          });
          dedupedIssues.forEach((iss, i) => { iss.id = i + 1; });
          console.log(`[DeepSeek] 合并跨段落一致性问题后共 ${dedupedIssues.length} 个`);
        }
      } catch (e) {
        console.warn('[DeepSeek] 全文一致性校验未生效:', e.message);
      }
    }

    // === 汇总步骤2：调用 DeepSeek 生成整体校对总结 ===
    let summary = null;
    if (typeof onProgress === 'function') {
      onProgress(chunks.length, chunks.length);
    }
    try {
      const issuesBrief = dedupedIssues.map((iss, i) => {
        const tag = iss.crossChunk ? ' [跨段落]' : '';
        return `${i + 1}. [${iss.typeLabel || iss.type}] "${(iss.original || '').substring(0, 50)}" → "${(iss.suggestion || '').substring(0, 50)}"（${iss.severity || 'medium'}${tag}）`;
      }).join('\n');

      const summaryPrompt = `你是专业学术论文校对编辑（${this._config.modelDisplayName}）。你刚刚完成了对一篇论文的分段校对（仅内容质量维度，不含排版格式），共发现 ${dedupedIssues.length} 个问题。请根据以下问题清单，生成一份整体校对总结报告。

【发现的问题清单】
${issuesBrief}

【输出要求】严格返回以下JSON格式，不要任何其他内容：
\`\`\`json
{
  "overallSummary": "整体校对总结（200-300字，概括论文整体质量、主要问题类型分布、修改紧迫程度）",
  "dimensionStats": {
    "text_basic": {"count": 数字, "label": "文字基础错误", "severity": "high|medium|low"},
    "grammar_logic": {"count": 数字, "label": "语句语法与逻辑", "severity": "high|medium|low"},
    "english": {"count": 数字, "label": "英文内容准确性", "severity": "high|medium|low"},
    "terminology": {"count": 数字, "label": "专业术语规范", "severity": "high|medium|low"},
    "consistency": {"count": 数字, "label": "全文表述统一性", "severity": "high|medium|low"},
    "redundancy": {"count": 数字, "label": "冗余与学术严谨性", "severity": "high|medium|low"}
  },
  "priorityFixes": ["最紧迫需修改的问题1", "最紧迫需修改的问题2", "最紧迫需修改的问题3"],
  "qualityRating": "优秀|良好|合格|需大幅修改",
  "crossChunkNotes": ["跨段落一致性问题1（如有）", "跨段落一致性问题2（如有）"]
}
\`\`\`
只返回JSON，没有问题的维度 count 填 0。`;

      const summaryResult = await this.chat([
        { role: 'system', content: summaryPrompt },
        { role: 'user', content: `请根据上述 ${dedupedIssues.length} 个问题生成整体校对总结。` }
      ], { temperature: 0.4, maxTokens: 4096 });

      let summaryJsonStr = summaryResult.content || '';
      const summaryMatch = summaryJsonStr.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
      if (summaryMatch) summaryJsonStr = summaryMatch[1];
      summary = JSON.parse(summaryJsonStr.trim());
      console.log('[DeepSeek] 整体校对总结生成完成');
    } catch (e) {
      console.warn('[DeepSeek] 整体校对总结生成失败，仅返回问题列表:', e.message);
    }

    return { issues: dedupedIssues, summary };
  },

  // 审稿：生成结构化报告（先检索录用库+拒稿缺陷库+期刊规则库）
  async review(paperTitle, paperContent) {
    // 先检索知识库
    const kbContext = KBEmbedder.search((paperTitle + ' ' + paperContent), 'review');

    const systemPrompt = `你是专业学术期刊审稿专家（${this._config.modelDisplayName}），你必须严格依据下方【知识库强制规范】和【审稿标准】对论文进行全面、深入的结构化审稿。

${kbContext}

══════════════════════════════════════
【审稿任务要求】
══════════════════════════════════════
请对以下论文进行结构化审稿评审。评审须涵盖：创新性评价、方法科学性、实验充分性、写作规范性、文献综述质量等维度。

【核心原则】
1. 每条优缺点必须有理有据，引用知识库中的对应案例或规范条目
2. weaknesses 中的 kbSource 字段标注知识库来源（如"拒稿缺陷库#KD-0089"）
3. 评分客观公正，85分以上为高质量论文，60-85为中等，60以下建议退稿
4. suggestions 建议须具体可操作，不少于3条
5. overview 概述须精准概括论文内容，不超过150字

【输出格式】严格返回如下 JSON，不要任何其他内容：

\`\`\`json
{
  "overview": "文章概述（150字以内）",
  "score": 0-100的整数,
  "scoreLevel": "high|medium|low",
  "conclusion": "建议录用|修改后送外审|建议退稿",
  "strengths": [{"title": "优点标题", "desc": "详细描述（50-100字）", "location": "章节位置"}],
  "weaknesses": [{"title": "缺点标题", "desc": "详细描述（50-100字）", "location": "章节位置", "kbSource": "知识库来源（如拒稿缺陷库#KD-0089）"}],
  "suggestions": ["具体可操作的改进建议1", "建议2", "建议3"],
  "fund": "基金信息（如论文中有标注则提取，无则填'未标注'）"
}
\`\`\`

只返回JSON，不要其他内容。`;

    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `论文标题：${paperTitle}\n\n论文内容：\n${(paperContent || '').substring(0, 8000)}` }
    ];

    return this.chat(messages, { temperature: 0.5, maxTokens: 4096 });
  },

  // 英文润色（先检索英文润色库）—— 优化版：强制逐句扫描、禁止空结果、内部鲁棒解析
  async polish(chineseAbstract, englishText, mode = 'medium') {
    const modeMap = {
      light: '轻度润色：仅修正明显语法/拼写/冠词错误与极不地道的搭配，最大程度保留原文结构与风格。',
      medium: '中度润色：优化学术表达、词汇搭配、句间衔接与术语规范，修正冗余，保持原意。',
      deep: '深度润色：在保持学术严谨与核心结论的前提下，对句式、逻辑衔接、术语做较全面的学术化改写。'
    };

    // 先检索英文润色库
    const kbContext = KBEmbedder.search(englishText, 'polish');

    const systemPrompt = `你是一位资深学术英语润色编辑（${this._config.modelDisplayName}）。请对下方英文文本做学术润色，逐句找出所有可优化的表达并给出修改。

【润色强度】${modeMap[mode] || modeMap.medium}

【文本通常包含的组成部分与润色规范】
- Title（题目）：采用 Title Case（主要虚词小写，专有名词/缩写保持大写），不翻译；
- Authors（作者）：姓名拼写与首字母大写规范，不翻译姓名；
- Affiliation（单位）：缩写展开为完整形式（Univ.→University、Dept.→Department、Inst.→Institute 等），国别与城市准确；
- Keywords（关键词）：统一以英文分号 "; " 分隔，术语大小写与单复数规范；
- Abstract（摘要）：保持"背景—方法—结果—结论"学术结构，优化时态（方法用过去时、结论用现在时）与句间衔接。

${kbContext}

【硬性要求】
1. 必须逐句扫描，找出具体、可落地的优化点。即使原文整体质量尚可，也至少指出 3 处可改进表述（术语准确性、衔接流畅度、时态一致、冗余删减、冠词/单复数/标点空格等）；严禁返回空 diffs 或空对象。
2. 每条 diff 的 "from" 必须是原文中真实连续出现的片段（长度≥4字符，禁止跨句拼接、禁止改写、禁止概括）；"to" 为对应润色结果；"reason" 用「中文说明 / English explanation」双语格式说明修改依据。
3. "result" 为整段润色后的完整英文文本，必须与原文段落结构、顺序一致，仅做增量优化。
4. 只返回如下 JSON，不要输出任何额外文字、Markdown 代码块或解释：
{
  "result": "润色后的完整英文文本（保持段落结构）",
  "diffs": [
    {"from": "原文待优化的真实片段", "to": "润色后片段", "reason": "中文说明 / English explanation"}
  ]
}`;

    try {
      const r = await this.chat([
        { role: 'system', content: systemPrompt },
        { role: 'user', content: (chineseAbstract ? '【中文参考（用于确保术语/语义准确，不要求逐字翻译）】\n' + chineseAbstract + '\n\n' : '') + '【英文原文】\n' + englishText }
      ], { temperature: 0.4, maxTokens: 4096 });
      const parsed = _extractJSON(r.content);
      if (parsed && Array.isArray(parsed.diffs)) {
        return { result: parsed.result || englishText, diffs: parsed.diffs };
      }
      console.warn('[DeepSeek] polish 返回结构异常，降级处理');
      return null;
    } catch (e) {
      console.warn('[DeepSeek] polish 失败:', e.message);
      return null;
    }
  },

  // 中英一致性检查：判断英文原文是否与中文摘要一一对应 —— 优化版提示词
  async checkConsistency(chineseText, englishText) {
    const systemPrompt = `你是一位严谨的中英学术翻译对照审校专家（${this._config.modelDisplayName}）。给定「中文摘要」与「英文原文」，请完成两类检查并合并返回：
A. 中英对应性（alignment）：中英文是否一一对应、有无漏译增译、五部分结构是否齐全、关键词数量是否对应、时态语态是否一致；
B. 逐字翻译检查（literal）：英文是否存在"逐字硬译中文 / 中式直译"导致的不地道表达（如 "In order to" 直译"为了"、"Due to the fact that" 直译"由于…的事实"、"we construct" 直译"我们构建"、"the results show that:" 生硬结构、字对字词序等），并给出更地道的学术英语改写。

【核对清单】
1. 结构齐全性：题目(Title)、作者(Authors)、单位(Affiliation)、摘要(Abstract)、关键词(Keywords)五部分在中英文是否都齐全；
2. 内容对应：中文关键概念、数据、方法、结论在英文是否都有对等表述；英文有无中文没有的增译或漏译；
3. 关键词对应：中英文关键词数量与术语是否一一对应、无遗漏；
4. 时态语态：中文"构成了/提出了/表明/发现"等已完成语义，英文是否误用将来时或错误的一般现在时；中文"将/拟"等将来语义，英文是否误用过去时；
5. 逐字直译：识别英文中明显由中文逐字对译产生、不符合英文学术规范的表达，给出地道改写。

【硬性要求】
1. 逐条列出问题；整体良好时仍可指出少量可提升项，但不要返回纯空数组；
2. 每条必须带 "subtype" 字段："alignment"（对应性 / 漏译 / 结构 / 时态）或 "literal"（逐字直译腔）；
3. "from" 必须是英文原文中真实连续出现的片段（≥4字符，禁止跨句拼接）；"to" 为修正 / 改写后与中文对应或地道的英文；"reason" 用「中文说明 / English explanation」双语格式；
4. 若未提供中文摘要，则仅检查英文五部分结构完整性 + 逐字直译，subtype 相应标注；
5. 只返回如下 JSON，不要输出任何额外文字、Markdown 代码块或解释：
{
  "issues": [
    {"subtype": "alignment", "from": "英文原文中需修正/补充以与中文对应的真实片段", "to": "修正或补充后的英文片段", "reason": "中文说明 / English explanation"},
    {"subtype": "literal", "from": "英文原文中逐字直译的中文式表达", "to": "更地道的学术英语改写", "reason": "中文说明 / English explanation"}
  ]
}`;

    try {
      const r = await this.chat([
        { role: 'system', content: systemPrompt },
        { role: 'user', content: `【中文摘要】\n${chineseText || '（未提供）'}\n\n【英文原文】\n${englishText}` }
      ], { temperature: 0.3, maxTokens: 4096 });
      const parsed = _extractJSON(r.content);
      if (parsed && Array.isArray(parsed.issues)) return { issues: parsed.issues };
      return { issues: [] };
    } catch (e) {
      console.warn('[DeepSeek] checkConsistency 失败:', e.message);
      return { issues: [] };
    }
  },

  // 选题策划（先检索学科知识库+专家库）
  async generateTopicReport(topic) {
    // 先检索学科知识库+专家库
    const kbContext = KBEmbedder.search(topic, 'topic');

    const systemPrompt = `你是一个学术期刊的选题策划专家，使用 ${this._config.modelDisplayName} 模型。
${kbContext}

请根据以下选题方向，生成一份选题策划报告，返回JSON：

\`\`\`json
{
  "title": "选题标题",
  "chapters": [
    {"title": "候选标题", "type": "title", "content": [{"text": "标题", "rating": "★★★★★", "recommend": true}]},
    {"title": "一、研究背景", "type": "text", "content": "详细研究背景..."},
    {"title": "二、作者推荐", "type": "expert", "content": [{"name": "姓名", "unit": "单位", "title": "职称", "direction": "研究方向", "reason": "推荐理由", "papers": 30}]},
    {"title": "三、征稿范围", "type": "scope", "content": [{"topic": "子方向标题", "keywords": "关键词1, 关键词2"}]},
    {"title": "四、可行性分析", "type": "analysis", "content": "详细可行性分析..."}
  ]
}
\`\`\`

只返回JSON，不要其他内容。`;

    return this.chat([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `选题方向：${topic}` }
    ], { temperature: 0.7, maxTokens: 4096 });
  }
};

// 初始化
DeepSeekAPI.init();

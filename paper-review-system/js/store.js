/* ===========================
   全局状态管理 & localStorage 持久化
   =========================== */

const Store = {
  // 订阅回调
  _listeners: {},

  // 原始上传 .docx 字节（base64）缓存：独立于主数据，避免污染主 JSON 触发配额失败
  _docxCache: new Map(),

  // 数据
  data: {
    manuscripts: [],
    proofreadSessions: [],
    reviewSessions: [],
    polishSessions: [],
    topicSessions: [],
    topicChatMessages: [],
    knowledgeBases: [],
    accounts: [],
    logs: [],
    settings: {},
    apiConfig: {},
    currentUser: {
      name: '张编辑',
      role: '主编',
      avatar: '张',
      email: 'zhang@journal.cn'
    }
  },

  // 初始化默认数据
  _initDefaults() {
    const d = this.data;

    // 稿件：不自动填充默认数据（用户可自行上传）
    // 知识库：不自动填充默认数据（用户可自行创建）
    // 校对/审稿/润色/选题会话：不自动填充默认数据
    // 账号：不自动填充默认数据（用户可在后台管理中添加）
    // 日志：不自动填充默认数据（操作时自动记录）

    // 设置
    if (!d.settings || Object.keys(d.settings).length === 0) {
      d.settings = {
        proofreadStrictness: 'standard',
        singleDocCallLimit: 50,
        dailyCallLimit: 500,
        aiModel: 'DeepSeek-V4-Pro'
      };
    }
  },

  // 初始化
  init() {
    // 从 localStorage 加载
    const saved = localStorage.getItem('paper_review_system');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        Object.assign(this.data, parsed);
      } catch (e) {
        console.warn('Failed to load saved state, using defaults');
      }
    }

    // 版本迁移：v4 — 不再清空任何数据，仅标记版本号
    // v3 及以下曾清空演示数据，v4 起改为保留所有用户数据
    const STORE_VERSION = 4;
    const storedVersion = parseInt(localStorage.getItem('paper_review_store_version') || '1');
    if (storedVersion < STORE_VERSION) {
      // v4 迁移：不做任何破坏性操作，仅更新版本号
      // 确保已有的知识库、API 配置、稿件等数据完整保留
      localStorage.setItem('paper_review_store_version', String(STORE_VERSION));
      console.log('[Store] 版本迁移至 v' + STORE_VERSION + '：用户数据已保留');
    }

    this._initDefaults();

    // 确保 apiConfig 不被空对象覆盖
    if (!this.data.apiConfig || Object.keys(this.data.apiConfig).length === 0) {
      // 尝试从备份键恢复
      const backupApi = localStorage.getItem('paper_review_api_config');
      if (backupApi) {
        try {
          this.data.apiConfig = JSON.parse(backupApi);
          console.log('[Store] apiConfig 从备份恢复');
        } catch (e) { /* ignore */ }
      }
    }

    // 确保 knowledgeBases 不为 null
    if (!this.data.knowledgeBases) this.data.knowledgeBases = [];

    this._save();
  },

  // 保存
  // ---- 原始上传 .docx 字节（base64，独立键存储，用于导出时在原稿上注入批注） ----
  setOriginalDocx(manuscriptId, base64) {
    if (!manuscriptId || !base64) return;
    this._docxCache.set(manuscriptId, base64);
    try {
      localStorage.setItem('paper_review_docx_' + manuscriptId, base64);
    } catch (e) {
      // 体积过大超出配额：仅保留内存缓存（当前会话可用），不阻塞其它数据保存
      console.warn('原始 docx 体积过大，未能持久化（仅当前会话可用）：', e.message);
    }
  },

  getOriginalDocx(manuscriptId) {
    if (!manuscriptId) return null;
    if (this._docxCache.has(manuscriptId)) return this._docxCache.get(manuscriptId);
    try {
      const v = localStorage.getItem('paper_review_docx_' + manuscriptId);
      if (v) { this._docxCache.set(manuscriptId, v); return v; }
    } catch (e) { /* ignore */ }
    return null;
  },

  clearOriginalDocx(manuscriptId) {
    this._docxCache.delete(manuscriptId);
    try { localStorage.removeItem('paper_review_docx_' + manuscriptId); } catch (e) { /* ignore */ }
  },

  _save() {
    try {
      localStorage.setItem('paper_review_system', JSON.stringify(this.data));
      // 额外备份 apiConfig，防止主数据丢失时 API Key 仍可恢复
      if (this.data.apiConfig && Object.keys(this.data.apiConfig).length > 0) {
        localStorage.setItem('paper_review_api_config', JSON.stringify(this.data.apiConfig));
      }
    } catch (e) {
      console.warn('Failed to save state:', e);
    }
    this._notify('*');
  },

  _notify(key) {
    const cbs = this._listeners[key] || [];
    cbs.forEach(fn => fn(this.data));
    // 通知通配符监听器
    (this._listeners['*'] || []).forEach(fn => fn(this.data, key));
  },

  // 订阅数据变化
  on(key, callback) {
    if (!this._listeners[key]) this._listeners[key] = [];
    this._listeners[key].push(callback);
  },

  // ---- 稿件 ----
  getManuscripts() { return this.data.manuscripts; },

  addManuscript(ms) {
    ms.id = 'MS-' + String(this.data.manuscripts.length + 1).padStart(3, '0');
    ms.uploadTime = new Date().toLocaleString('zh-CN');
    ms.status = 'pending';
    ms.progress = 0;
    ms.paragraphs = ms.paragraphs || [];
    ms.manuscriptHtml = ms.manuscriptHtml || '';
    this.data.manuscripts.unshift(ms);
    this._addLog('上传稿件', '稿件库');
    this._save();
    return ms;
  },

  updateManuscript(id, updates) {
    const idx = this.data.manuscripts.findIndex(m => m.id === id);
    if (idx >= 0) {
      Object.assign(this.data.manuscripts[idx], updates);
      this._save();
    }
  },

  deleteManuscript(id) {
    this.data.manuscripts = this.data.manuscripts.filter(m => m.id !== id);
    this._save();
  },

  // 清空全部稿件及关联会话
  clearAllManuscripts() {
    // 同时清理独立存储的原始 docx 字节
    this._docxCache.forEach((_, id) => { try { localStorage.removeItem('paper_review_docx_' + id); } catch (e) {} });
    this._docxCache.clear();
    this.data.manuscripts = [];
    this.data.proofreadSessions = [];
    this.data.reviewSessions = [];
    this.data.polishSessions = [];
    this.data.topicSessions = [];
    this.data.topicChatMessages = [];
    this._addLog('清空全部稿件库', '稿件库');
    this._save();
  },

  // ---- 校对 ----
  getProofreadSessions() { return this.data.proofreadSessions; },

  createProofreadSession(manuscriptId) {
    const ms = this.data.manuscripts.find(m => m.id === manuscriptId) || {};
    const session = {
      id: 'PR-' + String(this.data.proofreadSessions.length + 1).padStart(3, '0'),
      manuscriptId,
      manuscriptTitle: ms.title || '',
      manuscriptAuthor: ms.author || '',
      manuscriptContent: (ms.paragraphs && ms.paragraphs.length > 0) ? ms.paragraphs : null,
      manuscriptHtml: ms.manuscriptHtml || '',
      status: 'running',
      strictness: this.data.settings.proofreadStrictness,
      issues: [],
      createdAt: new Date().toLocaleString('zh-CN'),
      completedAt: null
    };
    this.data.proofreadSessions.unshift(session);
    this.updateManuscript(manuscriptId, { status: 'processing', progress: 0 });
    this._addLog('启动校对任务', '校对工作台');
    this._save();
    return session;
  },

  updateProofreadSession(id, updates) {
    const sess = this.data.proofreadSessions.find(s => s.id === id);
    if (sess) {
      Object.assign(sess, updates);
      this._save();
    }
  },

  // ---- 审稿 ----
  getReviewSessions() { return this.data.reviewSessions; },

  createReviewSession(manuscriptId) {
    const session = {
      id: 'RV-' + String(this.data.reviewSessions.length + 1).padStart(3, '0'),
      manuscriptId,
      status: 'running',
      phase: 1,
      report: null,
      createdAt: new Date().toLocaleString('zh-CN'),
      completedAt: null
    };
    this.data.reviewSessions.unshift(session);
    this.updateManuscript(manuscriptId, { status: 'processing', progress: 0 });
    this._addLog('启动审稿任务', '审稿工作台');
    this._save();
    return session;
  },

  updateReviewSession(id, updates) {
    const sess = this.data.reviewSessions.find(s => s.id === id);
    if (sess) {
      Object.assign(sess, updates);
      this._save();
    }
  },

  // ---- 润色 ----
  getPolishSessions() { return this.data.polishSessions; },

  createPolishSession(data) {
    const session = {
      id: 'PL-' + String(this.data.polishSessions.length + 1).padStart(3, '0'),
      ...data,
      status: 'running',
      createdAt: new Date().toLocaleString('zh-CN'),
      completedAt: null
    };
    this.data.polishSessions.unshift(session);
    this._addLog('启动英文润色任务', '英文润色工作台');
    this._save();
    return session;
  },

  updatePolishSession(id, updates) {
    const sess = this.data.polishSessions.find(s => s.id === id);
    if (sess) {
      Object.assign(sess, updates);
      this._save();
    }
  },

  // ---- 选题策划 ----
  getTopicSessions() { return this.data.topicSessions; },

  createTopicSession(title) {
    const session = {
      id: 'TP-' + String(this.data.topicSessions.length + 1).padStart(3, '0'),
      title,
      status: 'draft',
      messages: [],
      report: null,
      createdAt: new Date().toLocaleString('zh-CN'),
      updatedAt: new Date().toLocaleString('zh-CN')
    };
    this.data.topicSessions.unshift(session);
    this._addLog('创建选题策划对话', '选题策划工作台');
    this._save();
    return session;
  },

  updateTopicSession(id, updates) {
    const sess = this.data.topicSessions.find(s => s.id === id);
    if (sess) {
      Object.assign(sess, updates);
      sess.updatedAt = new Date().toLocaleString('zh-CN');
      this._save();
    }
  },

  deleteTopicSession(id) {
    this.data.topicSessions = this.data.topicSessions.filter(s => s.id !== id);
    this._save();
  },

  // ---- 知识库 ----
  getKnowledgeBases() { return this.data.knowledgeBases; },

  createKnowledgeBase(kb) {
    kb.id = 'kb' + (this.data.knowledgeBases.length + 1);
    kb.files = 0;
    kb.vectors = 0;
    kb.filesList = kb.filesList || [];
    this.data.knowledgeBases.unshift(kb);
    this._addLog('创建知识库', '知识库');
    this._save();
    return kb;
  },

  updateKnowledgeBase(id, updates) {
    const kb = this.data.knowledgeBases.find(k => k.id === id);
    if (kb) {
      Object.assign(kb, updates);
      this._save();
    }
  },

  deleteKnowledgeBase(id) {
    this.data.knowledgeBases = this.data.knowledgeBases.filter(k => k.id !== id);
    this._save();
    if (typeof KBEmbedder !== 'undefined' && KBEmbedder.clearCache) {
      KBEmbedder.clearCache();
    }
  },

  // 清空全部知识库
  clearAllKnowledgeBases() {
    this.data.knowledgeBases = [];
    this._addLog('清空全部知识库', '知识库');
    this._save();
    // 同步清除 KBEmbedder 缓存
    if (typeof KBEmbedder !== 'undefined' && KBEmbedder.clearCache) {
      KBEmbedder.clearCache();
    }
  },

  // ---- 账号 ----
  getAccounts() { return this.data.accounts; },

  addAccount(acc) {
    acc.id = 'ACC-' + String(this.data.accounts.length + 1).padStart(3, '0');
    acc.lastLogin = '—';
    this.data.accounts.push(acc);
    this._addLog('添加编辑账号', '后台管理');
    this._save();
    return acc;
  },

  updateAccount(id, updates) {
    const acc = this.data.accounts.find(a => a.id === id);
    if (acc) {
      Object.assign(acc, updates);
      this._save();
    }
  },

  deleteAccount(id) {
    this.data.accounts = this.data.accounts.filter(a => a.id !== id);
    this._save();
  },

  // ---- 设置 ----
  getSettings() { return this.data.settings; },

  updateSettings(updates) {
    Object.assign(this.data.settings, updates);
    this._addLog('修改系统配置', '后台管理');
    this._save();
  },

  // ---- 日志 ----
  getLogs() { return this.data.logs; },

  _addLog(action, module) {
    this.data.logs.unshift({
      id: 'LOG-' + String(this.data.logs.length + 1).padStart(3, '0'),
      time: new Date().toLocaleString('zh-CN'),
      user: this.data.currentUser.name,
      action,
      module,
      ip: '10.20.30.' + Math.floor(Math.random() * 200 + 1)
    });
    // 保存时只保留最近200条
    if (this.data.logs.length > 200) this.data.logs = this.data.logs.slice(0, 200);
  },

  // ---- 统计 ----
  getStats() {
    const m = this.data.manuscripts;
    return {
      manuscripts: m.length,
      processing: m.filter(x => x.status === 'processing').length,
      completed: m.filter(x => x.status === 'completed').length,
      proofreading: m.filter(x => x.type === '校对').length,
      review: m.filter(x => x.type === '审稿').length,
      polish: m.filter(x => x.type === '润色').length,
      topicReports: this.data.topicSessions.length,
      kbFiles: this.data.knowledgeBases.reduce((sum, kb) => sum + (kb.filesList ? kb.filesList.length : 0), 0),
      kbVectors: this.data.knowledgeBases.reduce((sum, kb) => sum + (kb.vectors || 0), 0),
      accounts: this.data.accounts.length
    };
  },

  // ---- 导出数据 ----
  exportJSON() {
    return JSON.stringify(this.data, null, 2);
  },

  // 导出同步数据（API配置 + 知识库 + 设置）
  exportSyncData() {
    const syncData = {
      apiConfig: this.data.apiConfig || {},
      knowledgeBases: this.data.knowledgeBases || [],
      settings: this.data.settings || {},
      _exportTime: new Date().toISOString(),
      _version: '1.0'
    };
    return JSON.stringify(syncData);
  },

  // 导出同步数据为 Base64（用于URL hash）
  exportSyncHash() {
    const json = this.exportSyncData();
    // 使用 encodeURIComponent + btoa 处理 Unicode
    return btoa(encodeURIComponent(json).replace(/%([0-9A-F]{2})/g,
      (match, p1) => String.fromCharCode('0x' + p1)));
  },

  // 从 Base64 导入同步数据
  importSyncHash(hash) {
    try {
      const json = decodeURIComponent(
        atob(hash).split('').map(c =>
          '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)
        ).join('')
      );
      return this.importSyncData(json);
    } catch (e) {
      console.error('[Store] 导入同步哈希失败:', e);
      return { success: false, message: '数据解析失败: ' + e.message };
    }
  },

  // 从 JSON 字符串导入同步数据
  importSyncData(jsonStr) {
    try {
      const data = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
      let changed = false;

      // 导入 API 配置
      if (data.apiConfig && Object.keys(data.apiConfig).length > 0) {
        this.data.apiConfig = { ...this.data.apiConfig, ...data.apiConfig };
        // 同步到 DeepSeekAPI
        if (typeof DeepSeekAPI !== 'undefined') {
          Object.assign(DeepSeekAPI._config, data.apiConfig);
        }
        changed = true;
        console.log('[Store] 已导入 API 配置');
      }

      // 导入知识库
      if (data.knowledgeBases && Array.isArray(data.knowledgeBases)) {
        // 合并：不覆盖已有的同名知识库
        const existingNames = this.data.knowledgeBases.map(kb => kb.name);
        data.knowledgeBases.forEach(kb => {
          if (!existingNames.includes(kb.name)) {
            this.data.knowledgeBases.unshift(kb);
          }
        });
        changed = true;
        console.log('[Store] 已导入 ' + data.knowledgeBases.length + ' 个知识库');
      }

      // 导入设置
      if (data.settings && Object.keys(data.settings).length > 0) {
        Object.assign(this.data.settings, data.settings);
        changed = true;
      }

      if (changed) {
        this._save();
        // 清除 KBEmbedder 缓存
        if (typeof KBEmbedder !== 'undefined' && KBEmbedder.clearCache) {
          KBEmbedder.clearCache();
        }
      }

      return {
        success: true,
        message: `同步成功！API配置: ${data.apiConfig?.apiKey ? '已导入' : '无'}, 知识库: ${data.knowledgeBases?.length || 0} 个`,
        changed
      };
    } catch (e) {
      console.error('[Store] 导入同步数据失败:', e);
      return { success: false, message: '导入失败: ' + e.message };
    }
  },

  // ---- 重置 ----
  reset() {
    localStorage.removeItem('paper_review_system');
    this.data.manuscripts = [];
    this.data.proofreadSessions = [];
    this.data.reviewSessions = [];
    this.data.polishSessions = [];
    this.data.topicSessions = [];
    this.data.knowledgeBases = [];
    this.data.accounts = [];
    this.data.logs = [];
    this._initDefaults();
    this._save();
  },

  // 退出登录时清空：仅清本机稿件与各类会话结果（知识库在服务端，不动）
  resetWorkingData() {
    this.data.manuscripts = [];
    this.data.proofreadSessions = [];
    this.data.reviewSessions = [];
    this.data.polishSessions = [];
    this.data.topicSessions = [];
    this.data.topicChatMessages = [];
    this.data.logs = [];
    // 同时清理独立存储的原始 docx 字节
    this._docxCache.forEach((_, id) => { try { localStorage.removeItem('paper_review_docx_' + id); } catch (e) {} });
    this._docxCache.clear();
    this._save();
  }
};

// 应用启动时初始化
Store.init();

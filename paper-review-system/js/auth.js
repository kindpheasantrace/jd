/* ===========================
   认证层（前端）
   - 统一账号登录 → user token（可看知识库、调 AI）
   - 管理员口令登录 → admin token（可改知识库）
   - token 仅存内存，刷新即失效（符合"每次登录"诉求）
   - 浏览器永不直接持有 DeepSeek Key
   =========================== */
const Auth = {
  token: null,       // 统一账号登录 token（user）
  adminToken: null,  // 管理员口令 token（admin，改知识库用）

  // 普通成员请求头（读知识库 / 调 AI）
  headers() {
    const t = this.token || this.adminToken;
    return t ? { 'Authorization': 'Bearer ' + t } : {};
  },

  // 管理员请求头（写知识库）
  adminHeaders() {
    return this.adminToken ? { 'Authorization': 'Bearer ' + this.adminToken } : {};
  },

  isAuthed() { return !!this.token; },
  isAdmin() { return !!this.adminToken; },

  async login(username, password) {
    const r = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    if (!r.ok) {
      let m = '账号或密码错误';
      try { m = (await r.json()).detail || m; } catch (e) {}
      throw new Error(m);
    }
    const d = await r.json();
    this.token = d.token;
    this.adminToken = null; // 重新登录时清空管理员态
    return d;
  },

  async adminLogin(password) {
    const r = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password })
    });
    if (!r.ok) {
      let m = '管理员口令错误';
      try { m = (await r.json()).detail || m; } catch (e) {}
      throw new Error(m);
    }
    const d = await r.json();
    this.adminToken = d.token;
    return d;
  },

  logout() {
    this.token = null;
    this.adminToken = null;
  }
};

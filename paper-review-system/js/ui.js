/* ===========================
   可复用UI组件
   模态框、Toast、确认对话框、文件上传等
   =========================== */

const UI = {
  // ---- Toast ----
  toast(message, type = 'success', duration = 3000) {
    const el = document.createElement('div');
    const icons = { success: '✓', error: '✕', info: 'ℹ', warning: '⚠' };
    el.className = `toast ${type}`;
    el.innerHTML = `<span style="font-size:16px">${icons[type] || icons.info}</span><span>${message}</span>`;
    document.body.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity 0.3s'; }, duration - 300);
    setTimeout(() => el.remove(), duration);
    return el;
  },

  // ---- 确认对话框 ----
  confirm({ title, message, confirmText = '确认', cancelText = '取消', type = 'default', onConfirm }) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    const iconMap = { danger: '⚠️', default: '❓', success: '✓', info: 'ℹ' };
    overlay.innerHTML = `
      <div class="modal" style="width:420px">
        <div class="modal-header">
          <div class="modal-title" style="display:flex;align-items:center;gap:8px">
            <span style="font-size:22px">${iconMap[type]}</span>
            <span>${title}</span>
          </div>
          <button class="modal-close" id="confirm-close">✕</button>
        </div>
        <div class="modal-body">${message}</div>
        <div class="modal-footer">
          <button class="btn-secondary" id="confirm-cancel">${cancelText}</button>
          <button class="btn-primary" id="confirm-ok" style="width:auto;${type === 'danger' ? 'background:var(--color-error)' : ''}">${confirmText}</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const close = () => overlay.remove();
    overlay.querySelector('#confirm-close').onclick = close;
    overlay.querySelector('#confirm-cancel').onclick = close;
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    overlay.querySelector('#confirm-ok').onclick = () => {
      close();
      if (onConfirm) onConfirm();
    };
    return overlay;
  },

  // ---- 模态框 ----
  modal({ title, content, footer = '', width = '520px', onClose }) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal" style="width:${width}">
        <div class="modal-header">
          <div class="modal-title">${title}</div>
          <button class="modal-close" id="modal-close">✕</button>
        </div>
        <div class="modal-body" id="modal-body">${content}</div>
        ${footer ? `<div class="modal-footer" id="modal-footer">${footer}</div>` : ''}
      </div>
    `;
    document.body.appendChild(overlay);

    const close = () => {
      overlay.remove();
      if (onClose) onClose();
    };
    overlay.querySelector('#modal-close').onclick = close;
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    return {
      overlay,
      close,
      getBody() { return overlay.querySelector('#modal-body'); },
      getFooter() { return overlay.querySelector('#modal-footer'); }
    };
  },

  // ---- 文件上传区域 ----
  createUploadZone({ accept = '.doc,.docx,.txt', multiple = true, onFiles, placeholder = '点击上传或拖拽文件到此处' }) {
    const zone = document.createElement('div');
    zone.className = 'upload-zone';
    zone.innerHTML = `
      <div class="upload-icon">📁</div>
      <div class="upload-text">${placeholder}</div>
      <div class="upload-hint">支持格式：${accept.replace(/\./g, '').replace(/,/g, ' / ')}${multiple ? '，支持批量上传' : ''}</div>
      <div class="upload-formats text-xs text-light mt-8"></div>
    `;

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = 'none';
    zone.appendChild(input);

    zone.addEventListener('click', () => input.click());
    input.addEventListener('change', (e) => {
      if (e.target.files.length > 0 && onFiles) onFiles([...e.target.files]);
    });

    // 拖拽
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('dragover'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('dragover');
      if (e.dataTransfer.files.length > 0 && onFiles) onFiles([...e.dataTransfer.files]);
    });

    return zone;
  },

  // ---- 进度条动画 ----
  progressAnimate(container, from, to, duration, callback) {
    let current = from;
    const step = (to - from) / (duration / 50);
    const timer = setInterval(() => {
      current = Math.min(current + step, to);
      container.style.width = current + '%';
      if (container.parentElement) {
        const label = container.parentElement.querySelector('.progress-label');
        if (label) label.textContent = Math.round(current) + '%';
      }
      if (current >= to) {
        clearInterval(timer);
        if (callback) callback();
      }
    }, 50);
    return timer;
  },

  // ---- 键盘快捷键提示 ----
  showShortcutHelp() {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal" style="width:380px">
        <div class="modal-header">
          <div class="modal-title">⌨️ 键盘快捷键</div>
          <button class="modal-close" id="shortcut-close">✕</button>
        </div>
        <div class="modal-body">
          <table style="width:100%;font-size:13px">
            <tr><td style="padding:6px 0"><kbd style="background:var(--bg-card);padding:2px 8px;border-radius:4px">↑</kbd></td><td>上一个问题</td></tr>
            <tr><td style="padding:6px 0"><kbd style="background:var(--bg-card);padding:2px 8px;border-radius:4px">↓</kbd></td><td>下一个问题</td></tr>
            <tr><td style="padding:6px 0"><kbd style="background:var(--bg-card);padding:2px 8px;border-radius:4px">Enter</kbd></td><td>采纳当前建议</td></tr>
            <tr><td style="padding:6px 0"><kbd style="background:var(--bg-card);padding:2px 8px;border-radius:4px">Esc</kbd></td><td>忽略当前建议</td></tr>
            <tr><td style="padding:6px 0"><kbd style="background:var(--bg-card);padding:2px 8px;border-radius:4px">Ctrl+E</kbd></td><td>导出结果</td></tr>
            <tr><td style="padding:6px 0"><kbd style="background:var(--bg-card);padding:2px 8px;border-radius:4px">Ctrl+S</kbd></td><td>暂存进度</td></tr>
          </table>
        </div>
        <div class="modal-footer">
          <button class="btn-primary" style="width:auto" id="shortcut-ok">关闭</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const close = () => overlay.remove();
    overlay.querySelector('#shortcut-close').onclick = close;
    overlay.querySelector('#shortcut-ok').onclick = close;
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  },

  // ---- 获取状态徽章HTML ----
  statusBadge(status) {
    const map = {
      pending: { class: 'status-pending', text: '待处理' },
      processing: { class: 'status-processing', text: '处理中' },
      completed: { class: 'status-completed', text: '已完成' },
      exported: { class: 'status-exported', text: '已导出' },
      archived: { class: 'status-archived', text: '已归档' },
      draft: { class: 'status-pending', text: '草稿' },
      published: { class: 'status-completed', text: '已发布' },
      active: { class: 'status-completed', text: '启用' },
      inactive: { class: 'status-archived', text: '停用' },
    };
    const s = map[status] || map.pending;
    return `<span class="status-badge ${s.class}">${s.text}</span>`;
  },

  // ---- 获取类型标签HTML ----
  typeTag(type) {
    const map = { '校对': 'tag-primary', '审稿': 'tag-info', '润色': 'tag-warning' };
    return `<span class="tag ${map[type] || 'tag-default'}">${type}</span>`;
  },

  // ---- 生成ID ----
  generateId(prefix) {
    return prefix + '-' + Date.now().toString(36).toUpperCase();
  },

  // ---- 格式化时间 ----
  now() {
    return new Date().toLocaleString('zh-CN');
  },

  // ---- 延迟动画模拟 ----
  async simulateProcess(stages, onUpdate) {
    for (let i = 0; i < stages.length; i++) {
      if (onUpdate) onUpdate(i, stages[i]);
      await new Promise(resolve => setTimeout(resolve, stages[i].delay || 800));
    }
  },

  // ---- 文件大小格式化 ----
  formatSize(bytes) {
    if (bytes < 1024) return bytes + 'B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + 'KB';
    return (bytes / (1024 * 1024)).toFixed(1) + 'MB';
  }
};

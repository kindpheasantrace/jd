/* ===========================
   Word 文档生成模块
   使用 JSZip + 原生 Office Open XML 生成 .docx

   核心能力：
   1. 保留原稿格式（HTML → OOXML：标题/加粗/斜体/列表/表格）
   2. 批注模式标注（Word Comments — 原文不动 + 右侧批注窗格）
   3. 问题汇总表
   =========================== */

const DocGen = {

  _esc(str) {
    if (str == null) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  },

  _xml(str) {
    if (str == null) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  },

  // ===== 基础 OOXML 片段 =====

  _rPr(opts) {
    const parts = [];
    if (opts.font) parts.push(`<w:rFonts w:ascii="${opts.font}" w:hAnsi="${opts.font}" w:eastAsia="${opts.font}" w:cs="${opts.font}"/>`);
    if (opts.bold) parts.push('<w:b/><w:bCs/>');
    if (opts.italic) parts.push('<w:i/><w:iCs/>');
    if (opts.color) parts.push(`<w:color w:val="${opts.color}"/>`);
    if (opts.size != null) {
      const sz = String(opts.size);
      parts.push(`<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`);
    }
    if (opts.strike) parts.push('<w:strike w:val="true"/>');
    if (opts.highlight) parts.push(`<w:highlight w:val="${opts.highlight}"/>`);
    if (opts.underline) parts.push(`<w:u w:val="${opts.underline}"/>`);
    if (opts.vertAlign) parts.push(`<w:vertAlign w:val="${opts.vertAlign}"/>`);
    return parts.join('');
  },

  _r(text, opts = {}) {
    return `<w:r><w:rPr>${DocGen._rPr(opts)}</w:rPr><w:t xml:space="preserve">${DocGen._esc(text)}</w:t></w:r>`;
  },

  _p(runs, opts = {}) {
    let pPr = '';
    if (opts.align) pPr += `<w:jc w:val="${opts.align}"/>`;
    if (opts.indent != null || opts.firstLine) {
      pPr += `<w:ind w:left="${opts.indent || 0}" w:right="${opts.indentRight || 0}"${opts.firstLine ? ` w:firstLine="${opts.firstLine}"` : ''}/>`;
    }
    const before = opts.spacingBefore != null ? opts.spacingBefore : (opts.before || 0);
    const after = opts.spacingAfter != null ? opts.spacingAfter : (opts.after != null ? opts.after : 140);
    if (before || after) pPr += `<w:spacing w:before="${before}" w:after="${after}" w:line="360" w:lineRule="auto"/>`;
    if (opts.pStyle) pPr += `<w:pStyle w:val="${opts.pStyle}"/>`;
    const runsXML = Array.isArray(runs) ? runs.join('') : (runs || '');
    return `<w:p><w:pPr>${pPr}</w:pPr>${runsXML}</w:p>`;
  },

  _sectionTitle(text) {
    return DocGen._p(DocGen._r(text, { bold: true, size: 28, font: 'SimHei', color: '354C6F' }), { before: 300, after: 160 });
  },

  // ===== 批注相关 =====

  /**
   * 生成批注标记：将原文用黄色高亮包裹，并在后面附加批注引用角标
   * @returns {string} OOXML 片段（commentRangeStart + 原文 + commentRangeEnd + commentReference）
   */
  _commentMark(commentId, originalText, opts = {}) {
    return [
      `<w:commentRangeStart w:id="${commentId}"/>`,
      DocGen._r(originalText, { ...opts, highlight: 'yellow' }),
      `<w:commentRangeEnd w:id="${commentId}"/>`,
      `<w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="${commentId}"/></w:r>`
    ].join('');
  },

  /**
   * 生成 word/comments.xml
   */
  _commentsXML(comments) {
    if (!comments || comments.length === 0) return '';
    const cmts = comments.map(c => {
      const e = DocGen._xml;
      const sevLabel = c.severity === 'high' ? '【高严重度】' : c.severity === 'medium' ? '【中严重度】' : '【低严重度】';
      const typePart = c.typeLabel ? `[${e(c.typeLabel)}] ` : '';
      const paraRuns = [];

      if (c.accepted) {
        // 已采纳批注：展示变更详情
        paraRuns.push(`<w:r><w:rPr><w:rFonts w:ascii="SimSun" w:hAnsi="SimSun" w:eastAsia="SimSun" w:cs="SimSun"/><w:sz w:val="18"/><w:szCs w:val="18"/><w:color w:val="2E7D32"/><w:b/></w:rPr><w:t xml:space="preserve">${e(c.title)}</w:t></w:r>`);
        paraRuns.push(`<w:r><w:rPr><w:rFonts w:ascii="SimSun" w:hAnsi="SimSun" w:eastAsia="SimSun" w:cs="SimSun"/><w:sz w:val="18"/><w:szCs w:val="18"/><w:color w:val="888888"/></w:rPr><w:t xml:space="preserve">${e(sevLabel)} ${e(typePart)}</w:t></w:r>`);
        if (c.original) {
          paraRuns.push(`<w:r><w:rPr><w:rFonts w:ascii="SimSun" w:hAnsi="SimSun" w:eastAsia="SimSun" w:cs="SimSun"/><w:sz w:val="18"/><w:szCs w:val="18"/><w:color w:val="E33830"/><w:strike w:val="true"/></w:rPr><w:t xml:space="preserve">原文：${e(c.original)}</w:t></w:r>`);
        }
        if (c.suggestion) {
          paraRuns.push(`<w:r><w:rPr><w:rFonts w:ascii="SimSun" w:hAnsi="SimSun" w:eastAsia="SimSun" w:cs="SimSun"/><w:sz w:val="18"/><w:szCs w:val="18"/><w:color w:val="2E7D32"/></w:rPr><w:t xml:space="preserve">→ ${e(c.suggestion)}</w:t></w:r>`);
        }
        if (c.reason && c.reason !== '已采纳修改建议') {
          paraRuns.push(`<w:r><w:rPr><w:rFonts w:ascii="SimSun" w:hAnsi="SimSun" w:eastAsia="SimSun" w:cs="SimSun"/><w:sz w:val="18"/><w:szCs w:val="18"/><w:color w:val="666666"/></w:rPr><w:t xml:space="preserve">原因：${e(c.reason)}</w:t></w:r>`);
        }

        return `<w:comment w:id="${c.id}" w:author="AI校对" w:date="${c.date}" w:initials="AI">${paraRuns.map(r => `<w:p><w:pPr><w:spacing w:before="0" w:after="40" w:line="280" w:lineRule="auto"/></w:pPr>${r}</w:p>`).join('')}</w:comment>`;
      } else {
        // 未采纳批注：展示修改建议
        const lines = [];
        lines.push(`${typePart}${sevLabel}修改建议`);
        if (c.suggestion && c.suggestion !== c.original) {
          lines.push(`建议改为: ${e(c.suggestion)}`);
        }
        if (c.reason) {
          lines.push(`原因: ${e(c.reason)}`);
        }

        const lineRuns = lines.map((line, i) => {
          const bold = i === 0 ? '<w:b/>' : '';
          const colorVal = i === 0 ? 'E33830' : '333333';
          return `<w:r><w:rPr><w:rFonts w:ascii="SimSun" w:hAnsi="SimSun" w:eastAsia="SimSun" w:cs="SimSun"/><w:sz w:val="18"/><w:szCs w:val="18"/><w:color w:val="${colorVal}"/>${bold}</w:rPr><w:t xml:space="preserve">${line}</w:t></w:r>`;
        });

        return `<w:comment w:id="${c.id}" w:author="AI校对" w:date="${c.date}" w:initials="AI">${lineRuns.map(r => `<w:p><w:pPr><w:spacing w:before="0" w:after="40" w:line="280" w:lineRule="auto"/></w:pPr>${r}</w:p>`).join('')}</w:comment>`;
      }
    }).join('');

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  ${cmts}
</w:comments>`;
  },

  // ===== 表格构件 =====

  _tc(text, width, isHeader) {
    const e = DocGen._esc;
    const shd = isHeader ? '<w:shd w:val="clear" w:fill="354C6F"/>' : '';
    const color = isHeader ? 'FFFFFF' : '333333';
    const bold = isHeader ? '<w:b/>' : '';
    return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${shd}</w:tcPr>`
      + `<w:p><w:pPr><w:jc w:val="${isHeader ? 'center' : 'left'}"/></w:pPr>`
      + `<w:r><w:rPr><w:rFonts w:ascii="SimSun" w:hAnsi="SimSun" w:eastAsia="SimSun"/><w:sz w:val="18"/>${bold}<w:color w:val="${color}"/></w:rPr><w:t xml:space="preserve">${e(String(text).substring(0, 80))}</w:t></w:r></w:p></w:tc>`;
  },

  _tr(cells) { return `<w:tr>${cells.join('')}</w:tr>`; },

  _tbl(rows, colWidths) {
    const grid = colWidths ? `<w:tblGrid>${colWidths.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>` : '';
    const borders = `<w:tblBorders>`
      + `<w:top w:val="single" w:sz="4" w:space="0" w:color="999999"/>`
      + `<w:left w:val="single" w:sz="4" w:space="0" w:color="999999"/>`
      + `<w:bottom w:val="single" w:sz="4" w:space="0" w:color="999999"/>`
      + `<w:right w:val="single" w:sz="4" w:space="0" w:color="999999"/>`
      + `<w:insideH w:val="single" w:sz="4" w:space="0" w:color="999999"/>`
      + `<w:insideV w:val="single" w:sz="4" w:space="0" w:color="999999"/></w:tblBorders>`;
    return `<w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/>${borders}${grid}</w:tblPr>${rows.join('')}</w:tbl>`;
  },

  // ===== ZIP 打包 =====

  async _packDocx(childrenXML, comments) {
    if (typeof JSZip === 'undefined') throw new Error('JSZip 库未加载，请刷新页面后重试');
    const zip = new JSZip();
    const bodyXML = Array.isArray(childrenXML) ? childrenXML.join('') : childrenXML;
    const hasComments = comments && comments.length > 0;

    // [Content_Types].xml
    let contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>`;
    if (hasComments) {
      contentTypes += `\n  <Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>`;
    }
    contentTypes += `\n</Types>`;
    zip.file('[Content_Types].xml', contentTypes);

    // _rels/.rels
    zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`);

    zip.folder('word');

    // word/_rels/document.xml.rels
    let docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`;
    if (hasComments) {
      docRels += `\n  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>`;
    }
    docRels += `\n</Relationships>`;
    zip.file('word/_rels/document.xml.rels', docRels);

    // word/styles.xml（含 CommentReference 字符样式）
    zip.file('word/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault><w:rPr><w:rFonts w:ascii="SimSun" w:hAnsi="SimSun" w:eastAsia="SimSun" w:cs="SimSun"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault>
    <w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:spacing w:before="360" w:after="160"/><w:jc w:val="left"/></w:pPr><w:rPr><w:rFonts w:ascii="SimHei" w:hAnsi="SimHei" w:eastAsia="SimHei" w:cs="SimHei"/><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:spacing w:before="280" w:after="120"/></w:pPr><w:rPr><w:rFonts w:ascii="SimHei" w:hAnsi="SimHei" w:eastAsia="SimHei" w:cs="SimHei"/><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:pPr><w:spacing w:before="240" w:after="100"/></w:pPr><w:rPr><w:rFonts w:ascii="SimHei" w:hAnsi="SimHei" w:eastAsia="SimHei" w:cs="SimHei"/><w:b/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:style>
  <w:style w:type="character" w:styleId="CommentReference"><w:name w:val="annotation reference"/><w:rPr><w:sz w:val="16"/><w:szCs w:val="16"/><w:vertAlign w:val="superscript"/></w:rPr></w:style>
</w:styles>`);

    // word/document.xml
    zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>${bodyXML}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720"/></w:sectPr></w:body></w:document>`);

    // word/comments.xml（批注）
    if (hasComments) {
      zip.file('word/comments.xml', DocGen._commentsXML(comments));
    }

    return await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  },

  // ===== HTML → OOXML 核心转换（批注模式） =====

  /**
   * 将 mammoth HTML 转为 OOXML，并以 Word 批注标注校对问题
   * @returns {{ paragraphs: string[], comments: Object[] }}
   */
  _htmlToOOXML(html, issues, accepted) {
    if (!html || !html.trim()) return { paragraphs: [], comments: [] };
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const body = doc.body;
    if (!body || !body.childNodes.length) return { paragraphs: [], comments: [] };

    const ctx = { paraIdx: 0, commentId: 0, comments: [] };
    const issuesByPara = DocGen._buildIssuesIndex(issues);
    const result = [];
    const blockTags = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'DIV', 'PRE', 'TD', 'TH', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'ASIDE', 'MAIN', 'FIGCAPTION']);

    DocGen._walkNodes(body.childNodes, result, ctx, issuesByPara, accepted, blockTags, false);

    return { paragraphs: result, comments: ctx.comments };
  },

  _buildIssuesIndex(issues) {
    const map = {};
    if (issues && issues.length > 0) {
      issues.forEach(iss => {
        const key = iss.paraId || 0;
        if (!map[key]) map[key] = [];
        map[key].push(iss);
      });
    }
    return map;
  },

  _walkNodes(nodes, result, ctx, issuesByPara, accepted, blockTags, inBlock) {
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];

      if (node.nodeType === 3) {
        const text = node.textContent || '';
        if (!inBlock && text.trim()) {
          ctx.paraIdx++;
          DocGen._processParaText(text, ctx, issuesByPara, accepted, result);
        }
      } else if (node.nodeType === 1) {
        const tag = node.tagName;

        if (tag === 'P' || tag === 'DIV') {
          ctx.paraIdx++;
          const pIssues = issuesByPara[ctx.paraIdx] || [];
          const runs = DocGen._processInlineNodes(node.childNodes, {}, ctx, pIssues, accepted);
          const style = DocGen._getParaStyle(node);
          result.push(DocGen._p(runs, style));
        } else if (/^H[1-6]$/.test(tag)) {
          ctx.paraIdx++;
          const level = parseInt(tag.charAt(1));
          const pIssues = issuesByPara[ctx.paraIdx] || [];
          const runs = DocGen._processInlineNodes(node.childNodes, { bold: true, size: 36 - level * 2, font: 'SimHei' }, ctx, pIssues, accepted);
          result.push(DocGen._p(runs, { pStyle: `Heading${level}`, after: 120 }));
        } else if (tag === 'LI') {
          ctx.paraIdx++;
          const pIssues = issuesByPara[ctx.paraIdx] || [];
          const liText = node.textContent || '';
          const runs = DocGen._splitTextWithIssues(liText, {}, ctx, pIssues, accepted);
          result.push(DocGen._p(runs, { indent: 720, before: 40, after: 60 }));
        } else if (tag === 'BLOCKQUOTE') {
          ctx.paraIdx++;
          const pIssues = issuesByPara[ctx.paraIdx] || [];
          const runs = DocGen._processInlineNodes(node.childNodes, { italic: true, color: '666666' }, ctx, pIssues, accepted);
          result.push(DocGen._p(runs, { indent: 600, indentRight: 600, before: 120, after: 120 }));
        } else if (tag === 'UL' || tag === 'OL') {
          DocGen._walkNodes(node.childNodes, result, ctx, issuesByPara, accepted, blockTags, true);
        } else if (tag === 'TABLE') {
          DocGen._tableToOOXML(node, result, ctx, issuesByPara, accepted);
        } else if (tag === 'HR') {
          result.push(DocGen._p(DocGen._r('─'.repeat(40), { color: 'CCCCCC', size: 18 }), { align: 'center', before: 200, after: 200 }));
        } else if (tag === 'BR') {
          result.push(DocGen._p(''));
        } else if (blockTags.has(tag)) {
          DocGen._walkNodes(node.childNodes, result, ctx, issuesByPara, accepted, blockTags, true);
        } else {
          if (!inBlock) {
            ctx.paraIdx++;
            const pIssues = issuesByPara[ctx.paraIdx] || [];
            const text = node.textContent || '';
            const runs = DocGen._splitTextWithIssues(text, {}, ctx, pIssues, accepted);
            if (runs.length > 0) result.push(DocGen._p(runs));
          }
        }
      }
    }
  },

  _getParaStyle(el) {
    const style = {};
    const align = (el.style && el.style.textAlign) || '';
    if (align === 'center') style.align = 'center';
    else if (align === 'right') style.align = 'right';
    else if (align === 'justify') style.align = 'both';
    if (!el.className || !el.className.includes('no-indent')) {
      style.indent = 0;
      style.firstLine = 480;
    }
    return style;
  },

  /**
   * 处理块内内联节点（保留加粗/斜体），批注模式
   */
  _processInlineNodes(nodes, inheritOpts, ctx, pIssues, accepted) {
    const results = [];
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (node.nodeType === 3) {
        const text = node.textContent || '';
        const subRuns = DocGen._splitTextWithIssues(text, inheritOpts, ctx, pIssues, accepted);
        results.push(...subRuns);
      } else if (node.nodeType === 1) {
        const tag = node.tagName;
        let opts = { ...inheritOpts };
        if (tag === 'STRONG' || tag === 'B') opts.bold = true;
        if (tag === 'EM' || tag === 'I') opts.italic = true;
        if (tag === 'U' || tag === 'INS') opts.underline = 'single';
        if (tag === 'DEL' || tag === 'S') opts.strike = true;
        if (tag === 'SUP') opts.vertAlign = 'superscript';
        if (tag === 'SUB') opts.vertAlign = 'subscript';
        const childRuns = DocGen._processInlineNodes(node.childNodes, opts, ctx, pIssues, accepted);
        results.push(...childRuns);
      }
    }
    return results;
  },

  /**
   * 核心：将文本按 issues 分割，错误处用批注标记包裹
   * - 匹配的原文 → commentRangeStart + 黄色高亮原文 + commentRangeEnd + commentReference
   * - 未匹配的 → 普通 <w:r>
   */
  _splitTextWithIssues(text, opts, ctx, pIssues, accepted) {
    const runs = [];
    if (!text) return runs;
    if (!pIssues || pIssues.length === 0) {
      runs.push(DocGen._r(text, opts));
      return runs;
    }

    // 按原文长度降序排列，避免短文本误匹配
    const sortedIssues = [...pIssues].sort((a, b) => (b.original || '').length - (a.original || '').length);
    const matches = [];

    sortedIssues.forEach(iss => {
      if (!iss.original) return;
      let idx = text.indexOf(iss.original);
      while (idx >= 0) {
        const overlaps = matches.some(m =>
          (idx >= m.start && idx < m.end) || ((idx + iss.original.length) > m.start && (idx + iss.original.length) <= m.end) ||
          (idx <= m.start && (idx + iss.original.length) >= m.end)
        );
        if (!overlaps) {
          matches.push({
            id: iss.id, start: idx, end: idx + iss.original.length,
            original: iss.original, suggestion: iss.suggestion || '',
            reason: iss.reason || '', typeLabel: iss.typeLabel || '',
            severity: iss.severity || 'info'
          });
        }
        idx = text.indexOf(iss.original, idx + 1);
      }
    });

    if (matches.length === 0) {
      runs.push(DocGen._r(text, opts));
      return runs;
    }

    matches.sort((a, b) => a.start - b.start);

    let cursor = 0;
    for (const m of matches) {
      // 匹配前的普通文本
      if (m.start > cursor) {
        runs.push(DocGen._r(text.substring(cursor, m.start), opts));
      }

      const isAccepted = m.id && accepted && accepted[m.id];

      if (isAccepted) {
        // 已采纳：建议文本替换原文 + 青色高亮标注修改位置 + 批注记录变更
        // 仅取建议中真正的替换文本（剥离"建议改为"等说明，取引号内内容），避免说明文字写入正文
        const replacement = (m.suggestion && m.suggestion !== m.original)
          ? (typeof extractReplacementText === 'function' ? extractReplacementText(m.suggestion) : m.suggestion) || m.original
          : m.original;
        const commentId = ctx.commentId++;
        ctx.comments.push({
          id: commentId, accepted: true,
          author: 'AI校对',
          date: new Date().toISOString(),
          title: `✅ 已采纳 — ${m.typeLabel || '编辑问题'}`,
          typeLabel: m.typeLabel,
          original: m.original,
          suggestion: m.suggestion,
          reason: m.reason || '',
          severity: m.severity
        });
        // 青色高亮替换文本 + 批注角标
        runs.push(DocGen._commentMark(commentId, replacement, { ...opts, highlight: 'cyan' }));
      } else {
        // 未采纳：保留原文 + 黄色高亮 + 批注建议
        const commentId = ctx.commentId++;
        ctx.comments.push({
          id: commentId,
          author: 'AI校对',
          date: new Date().toISOString(),
          typeLabel: m.typeLabel,
          original: m.original,
          suggestion: m.suggestion,
          reason: m.reason,
          severity: m.severity
        });
        // 黄色高亮原文 + 批注角标
        runs.push(DocGen._commentMark(commentId, m.original, opts));
      }

      cursor = m.end;
    }

    // 匹配后的剩余文本
    if (cursor < text.length) {
      runs.push(DocGen._r(text.substring(cursor), opts));
    }

    return runs;
  },

  _processParaText(text, ctx, issuesByPara, accepted, result) {
    const pIssues = issuesByPara[ctx.paraIdx] || [];
    const runs = DocGen._splitTextWithIssues(text, {}, ctx, pIssues, accepted);
    if (runs.length > 0) {
      result.push(DocGen._p(runs, { indent: 0, firstLine: 480 }));
    }
  },

  // ===== 表格处理 =====

  _tableToOOXML(tableEl, result, ctx, issuesByPara, accepted) {
    const rows = [];
    const colCount = DocGen._getTableColCount(tableEl);
    const colW = Math.floor(9600 / Math.max(colCount, 1));
    const colWidths = Array(colCount).fill(colW);

    const trEls = tableEl.querySelectorAll('tr');
    trEls.forEach(trEl => {
      const cells = [];
      const cellEls = trEl.querySelectorAll('td, th');
      cellEls.forEach(cell => {
        ctx.paraIdx++;
        const isHeader = cell.tagName === 'TH';
        const text = (cell.textContent || '').trim();
        const pIssues = issuesByPara[ctx.paraIdx] || [];
        const runs = DocGen._splitTextWithIssues(text, { size: 18, font: 'SimSun' }, ctx, pIssues, accepted);
        const runsXML = runs.join('');
        const shd = isHeader ? '<w:shd w:val="clear" w:fill="354C6F"/>' : '';
        cells.push(
          `<w:tc><w:tcPr><w:tcW w:w="${colW}" w:type="dxa"/>${shd}</w:tcPr>`
          + `<w:p><w:pPr><w:jc w:val="left"/></w:pPr>${runsXML}</w:p></w:tc>`
        );
      });
      if (cells.length > 0) rows.push(`<w:tr>${cells.join('')}</w:tr>`);
    });

    if (rows.length === 0) return;

    result.push(`<w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/>`
      + `<w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="999999"/>`
      + `<w:left w:val="single" w:sz="4" w:space="0" w:color="999999"/>`
      + `<w:bottom w:val="single" w:sz="4" w:space="0" w:color="999999"/>`
      + `<w:right w:val="single" w:sz="4" w:space="0" w:color="999999"/>`
      + `<w:insideH w:val="single" w:sz="4" w:space="0" w:color="999999"/>`
      + `<w:insideV w:val="single" w:sz="4" w:space="0" w:color="999999"/></w:tblBorders>`
      + `<w:tblGrid>${colWidths.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
      + `${rows.join('')}</w:tbl>`);
  },

  _getTableColCount(tableEl) {
    let max = 1;
    tableEl.querySelectorAll('tr').forEach(tr => {
      const count = tr.querySelectorAll('td, th').length;
      if (count > max) max = count;
    });
    return max;
  },

  // ===== 兜底：纯文本段落（批注模式） =====

  _plainTextToOOXML(paragraphs, issues, accepted) {
    const issuesByPara = DocGen._buildIssuesIndex(issues);
    const ctx = { paraIdx: 0, commentId: 0, comments: [] };
    const result = [];

    for (let i = 0; i < paragraphs.length; i++) {
      ctx.paraIdx++;
      const para = paragraphs[i];
      const text = typeof para === 'string' ? para : (para.text || para.content || '');
      const paraId = para.id || (i + 1);
      const pIssues = issuesByPara[paraId] || [];

      if (!text.trim()) {
        result.push(DocGen._p(''));
        continue;
      }

      const runs = DocGen._splitTextWithIssues(text, { size: 22, font: 'SimSun' }, ctx, pIssues, accepted);
      result.push(DocGen._p(runs, { indent: 0, firstLine: 480 }));
    }

    return { paragraphs: result, comments: ctx.comments };
  },

  // ===== 三个主方法 =====

  /**
   * 生成校对批注版 Word 文档
   */
  async generateProofreadDoc(session, acceptedIssues = {}) {
    const title = session.manuscriptTitle || '校对修订稿';
    const issues = session.issues || [];
    const accepted = acceptedIssues || {};
    const acceptedCount = Object.values(accepted).filter(v => v).length;
    const html = session.manuscriptHtml || '';

    const cn = [];
    let allComments = [];

    // 封面
    cn.push(DocGen._p(DocGen._r(title, { bold: true, size: 36, font: 'SimHei' }), { align: 'center', before: 600, after: 300 }));
    cn.push(DocGen._p(DocGen._r('（AI 校对批注稿）', { size: 24, color: '888888', font: 'SimSun' }), { align: 'center', after: 200 }));
    cn.push(DocGen._p(DocGen._r(`生成时间: ${new Date().toLocaleString('zh-CN')}`, { size: 20, color: '999999', font: 'SimSun' }), { align: 'center', after: 100 }));
    cn.push(DocGen._p(DocGen._r('校对模型: DeepSeek-V4-Pro', { size: 20, color: '999999', font: 'SimSun' }), { align: 'center', after: 100 }));
    cn.push(DocGen._p(DocGen._r(`发现问题: ${issues.length} 处  |  已采纳: ${acceptedCount} 处`, { size: 20, color: 'E33830', font: 'SimSun' }), { align: 'center', after: 100 }));
    cn.push(DocGen._p(DocGen._r('━'.repeat(40), { size: 18, color: 'CCCCCC' }), { align: 'center', after: 400 }));
    cn.push(DocGen._p(DocGen._r('💡 阅读提示', { size: 20, bold: true, font: 'SimHei', color: '354C6F' }), { align: 'left', after: 120 }));
    cn.push(DocGen._p(DocGen._r('🔵 青色高亮文字 = 已采纳的修改（原文已被替换为建议内容，请在批注中查看变更详情）', { size: 18, color: '00838F', font: 'SimSun' }), { align: 'left', indent: 200, after: 80 }));
    cn.push(DocGen._p(DocGen._r('🟡 黄色高亮文字 = 未采纳的建议（原文保留，修改建议在批注中）', { size: 18, color: 'F57F17', font: 'SimSun' }), { align: 'left', indent: 200, after: 80 }));
    cn.push(DocGen._p(DocGen._r('请在 Word 审阅窗格中逐条查看批注', { size: 18, color: '888888', italic: true, font: 'SimSun' }), { align: 'left', indent: 200, after: 400 }));

    // 批注正文
    if (html && html.trim()) {
      const result = DocGen._htmlToOOXML(html, issues, accepted);
      cn.push(...result.paragraphs);
      allComments = result.comments;
    } else {
      const raw = session.paragraphs || session.manuscriptContent || null;
      const paragraphs = (raw && raw.length > 0)
        ? raw.map((p, i) => ({ id: p.id || (i + 1), text: typeof p === 'string' ? p : (p.text || p.content || '') }))
        : DocGen._getDefaultParagraphs();
      const result = DocGen._plainTextToOOXML(paragraphs, issues, accepted);
      cn.push(...result.paragraphs);
      allComments = result.comments;
    }

    // 问题汇总表
    cn.push(DocGen._p('', { before: 600 }));
    cn.push(DocGen._p(DocGen._r('校对问题汇总', { bold: true, size: 28, font: 'SimHei' }), { align: 'center', before: 400, after: 300 }));
    const colW = [800, 1200, 1000, 2500, 2500, 1000];
    const rows = [DocGen._tr([
      DocGen._tc('编号', colW[0], true), DocGen._tc('类型', colW[1], true),
      DocGen._tc('严重度', colW[2], true), DocGen._tc('原文', colW[3], true),
      DocGen._tc('建议修改', colW[4], true), DocGen._tc('状态', colW[5], true)
    ])];
    issues.forEach((iss, idx) => {
      rows.push(DocGen._tr([
        DocGen._tc(String(idx + 1), colW[0]), DocGen._tc(iss.typeLabel || '', colW[1]),
        DocGen._tc(iss.severity === 'high' ? '高' : iss.severity === 'medium' ? '中' : '低', colW[2]),
        DocGen._tc(iss.original || '', colW[3]), DocGen._tc(iss.suggestion || '', colW[4]),
        DocGen._tc(accepted[iss.id] ? '已采纳' : '待处理', colW[5])
      ]));
    });
    cn.push(DocGen._tbl(rows, colW));

    return await DocGen._packDocx(cn, allComments);
  },

  async generateProofreadDocFaithful(session, acceptedIssues) {
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const XMLNS = 'http://www.w3.org/XML/1998/namespace';
    const msId = session && session.manuscriptId;

    // 取原始 docx 字节流：内存缓存优先，回退 IndexedDB
    let buffer = (msId && App.sourceDocxBuffers && App.sourceDocxBuffers[msId]) || null;
    if (!buffer && msId && typeof DocxStore !== 'undefined') {
      try { buffer = await DocxStore.get(msId); } catch (e) { buffer = null; }
    }
    if (!buffer) return null;
    if (typeof JSZip === 'undefined') return null;

    const zip = await JSZip.loadAsync(buffer);
    const docXmlPath = 'word/document.xml';
    if (!zip.file(docXmlPath)) return null;
    const docXml = await zip.file(docXmlPath).async('string');

    const parser = new DOMParser();
    const doc = parser.parseFromString(docXml, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) return null;
    let body = null;
    for (let i = 0; i < doc.documentElement.childNodes.length; i++) {
      const n = doc.documentElement.childNodes[i];
      if (n.nodeType === 1 && n.tagName === 'w:body') { body = n; break; }
    }
    if (!body) return null;

    const issues = (session && session.issues) || [];
    const accepted = acceptedIssues || {};

    // ===== 局部辅助函数（闭包内，可访问 doc/zip/W/R/XMLNS） =====

    // 末尾附录：说明 + 问题汇总表（复用 _p/_tbl/_tr/_tc）
    function buildAppendix(sess, issList, acc, unlocated) {
      const parts = [];
      parts.push(DocGen._p(DocGen._r('AI 校对修订说明（附录）', { bold: true, size: 32, font: 'SimHei' }), { align: 'center', before: 400, after: 200 }));
      parts.push(DocGen._p(DocGen._r('说明：已采纳的修改以 Word 修订呈现（删除线=原文，下划线=建议），可在「审阅→接受/拒绝修订」中处理；未采纳的建议以右侧批注窗格呈现。', { size: 18, color: '888888', font: 'SimSun' }), { after: 120 }));
      if (unlocated > 0) parts.push(DocGen._p(DocGen._r('注：' + unlocated + ' 处问题因原文在 docx 中定位失败未标注，请见下方汇总表手动核对。', { size: 18, color: 'E33830', font: 'SimSun' }), { after: 120 }));
      if (issList.length > 0) {
        const colW = [800, 1200, 1000, 2500, 2500, 1100];
        const rows = [DocGen._tr([
          DocGen._tc('编号', colW[0], true), DocGen._tc('类型', colW[1], true), DocGen._tc('严重度', colW[2], true),
          DocGen._tc('原文', colW[3], true), DocGen._tc('建议修改', colW[4], true), DocGen._tc('状态', colW[5], true)
        ])];
        issList.forEach((iss, idx) => {
          const st = acc[iss.id] ? '已采纳(修订)' : '批注(未采纳)';
          rows.push(DocGen._tr([
            DocGen._tc(String(idx + 1), colW[0]), DocGen._tc(iss.typeLabel || '', colW[1]),
            DocGen._tc(iss.severity === 'high' ? '高' : iss.severity === 'medium' ? '中' : '低', colW[2]),
            DocGen._tc(iss.original || '', colW[3]), DocGen._tc(iss.suggestion || '', colW[4]), DocGen._tc(st, colW[5])
          ]));
        });
        parts.push(DocGen._tbl(rows, colW));
      }
      return parts.join('');
    }

    // 生成 word/comments.xml（保留已有批注 + 追加新批注）
    function buildCommentsXml(existingXml, newCmts) {
      const parts = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', '<w:comments xmlns:w="' + W + '">'];
      if (existingXml) {
        const m = existingXml.match(/<w:comments[^>]*>([\s\S]*?)<\/w:comments>/);
        if (m) parts.push(m[1].trim());
      }
      newCmts.forEach(cm => {
        const iss = cm.iss;
        const decision = accepted[iss.id] ? '改' : '不改';
        const extra = cm.runUnsafe ? '（该处格式较复杂，已定位但未能自动替换，请手动修改）' : '';
        parts.push('<w:comment w:id="' + cm.id + '" w:author="《水利水电快报》" w:date="' + new Date().toISOString() + '" w:initials="水电">');
        parts.push('<w:p><w:r><w:t xml:space="preserve">修改：【' + DocGen._xml(iss.original || '') + '】→【' + DocGen._xml(iss.suggestion || '') + '】' + DocGen._xml(extra) + '</w:t></w:r></w:p>');
        parts.push('<w:p><w:r><w:t xml:space="preserve">理由：' + DocGen._xml(iss.reason || '') + '</w:t></w:r></w:p>');
        parts.push('<w:p><w:r><w:t xml:space="preserve">决定：' + decision + '</w:t></w:r></w:p>');
        parts.push('</w:comment>');
      });
      parts.push('</w:comments>');
      return parts.join('');
    }

    // 在 document.xml.rels 中新增 comments 关系（若尚未存在），避免 rId 冲突
    async function ensureCommentsRel(z) {
      const relPath = 'word/_rels/document.xml.rels';
      if (!z.file(relPath)) return;
      let rels = await z.file(relPath).async('string');
      if (/officeDocument\/2006\/relationships\/comments/.test(rels)) return;
      let maxId = 0; const re = /Id="rId(\d+)"/g; let m;
      while ((m = re.exec(rels))) { const n = parseInt(m[1], 10); if (n > maxId) maxId = n; }
      const newId = 'rId' + (maxId + 1);
      const rel = '<Relationship Id="' + newId + '" Type="' + R + '/comments" Target="comments.xml"/>';
      rels = rels.replace(/<\/Relationships>/, rel + '\n</Relationships>');
      z.file(relPath, rels);
    }

    // 在 [Content_Types].xml 中声明 comments part（若尚未声明）
    async function ensureContentType(z) {
      const ctPath = '[Content_Types].xml';
      if (!z.file(ctPath)) return;
      let ct = await z.file(ctPath).async('string');
      if (/comments\+xml/.test(ct)) return;
      ct = ct.replace(/<\/Types>/, '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>\n</Types>');
      z.file(ctPath, ct);
    }

    // 在 styles.xml 中加入 CommentReference 字符样式（若尚未存在）
    async function ensureCommentStyle(z) {
      const stPath = 'word/styles.xml';
      if (!z.file(stPath)) return;
      let st = await z.file(stPath).async('string');
      if (/w:styleId="CommentReference"/.test(st)) return;
      const style = '<w:style w:type="character" w:styleId="CommentReference"><w:name w:val="annotation reference"/><w:rPr><w:sz w:val="16"/><w:szCs w:val="16"/><w:vertAlign w:val="superscript"/></w:rPr></w:style>';
      st = st.replace(/<\/w:styles>/, style + '\n</w:styles>');
      z.file(stPath, st);
    }


    // ---- 构建段落全文偏移索引（目标从 HTML 文本节点换成 OOXML <w:t> 节点） ----
    const pList = [];
    (function walk(node) {
      for (let i = 0; i < node.childNodes.length; i++) {
        const c = node.childNodes[i];
        if (c.nodeType === 1) { if (c.tagName === 'w:p') pList.push(c); walk(c); }
      }
    })(body);
    const paras = pList.map(p => ({ el: p }));
    // 动态扫描某段落当前 w:t（排除我们插入的 w:ins/w:del 中的文本），返回 segText+segments。
    // 每次处理 issue 时重新扫描，避免上一处修订改动 DOM 后旧 w:t 引用失效（同段多问题时必现）。
    function scanPara(pEl) {
      const wtList = [];
      (function w2(node) {
        for (let i = 0; i < node.childNodes.length; i++) {
          const c = node.childNodes[i];
          if (c.nodeType === 1) {
            const tag = c.tagName;
            if (tag === 'w:ins' || tag === 'w:del') continue;
            if (tag === 'w:t') wtList.push(c);
            w2(c);
          }
        }
      })(pEl);
      let segText = ''; const segs = [];
      wtList.forEach(wt => { const t = wt.textContent || ''; const s = segText.length; segs.push({ wt, start: s, end: s + t.length }); segText += t; });
      return { segText, segments: segs };
    }

    // ---- 六级匹配定位 ----
    function locate(segText, original) {
      if (!original) return null;
      let i = segText.indexOf(original);
      if (i >= 0) return { start: i, end: i + original.length };
      const norm = s => s.replace(/ /g, ' ').replace(/　/g, ' ');
      let a = norm(segText), b = norm(original); i = a.indexOf(b);
      if (i >= 0) return { start: i, end: i + b.length };
      const nows = s => s.replace(/\s+/g, '');
      a = nows(segText); b = nows(original); i = a.indexOf(b);
      if (i >= 0) {
        const map = (txt, pos) => { let c = 0, k = 0; for (; k < txt.length && c < pos; k++) { if (!/\s/.test(txt[k])) c++; } return k; };
        return { start: map(segText, i), end: map(segText, i + b.length) };
      }
      const depunct = s => s.replace(/[，。、；：？！“”‘’（）—…·,\.;:?!()\[\]"'`]/g, '');
      a = depunct(segText); b = depunct(original); i = a.indexOf(b);
      if (i >= 0) {
        const map = (txt, pos) => { let c = 0, k = 0; for (; k < txt.length && c < pos; k++) { if (!/[，。、；：？！“”‘’（）—…·,\.;:?!()\[\]"'`\s]/.test(txt[k])) c++; } return k; };
        return { start: map(segText, i), end: map(segText, i + b.length) };
      }
      return null;
    }

    function piecesFor(para, mStart, mEnd) {
      const pieces = [];
      for (const seg of para.segments) {
        const a = Math.max(mStart, seg.start), b = Math.min(mEnd, seg.end);
        if (a < b) {
          const run = seg.wt.parentNode;
          const rPr = run ? Array.from(run.childNodes).find(n => n.nodeType === 1 && n.tagName === 'w:rPr') : null;
          pieces.push({ wt: seg.wt, a: a - seg.start, b: b - seg.start, parentRun: run, rPrClone: rPr ? rPr.cloneNode(true) : null });
        }
      }
      return pieces;
    }
    function runSafe(pieces) {
      return pieces.every(pc => {
        const run = pc.parentRun; if (!run) return false;
        const wts = Array.from(run.childNodes).filter(n => n.nodeType === 1 && n.tagName === 'w:t');
        return wts.length === 1;
      });
    }

    function setAttr(e, k, v) {
      const ci = k.indexOf(':');
      if (ci > 0) {
        const prefix = k.substring(0, ci);
        const ns = prefix === 'w' ? W : (prefix === 'r' ? R : (prefix === 'xml' ? XMLNS : null));
        if (ns) { e.setAttributeNS(ns, k, v); return; }
      }
      e.setAttribute(k, v);
    }
    function el(tag, attrs, text) {
      // 关键：用带前缀的限定名创建，使 tagName 为 'w:t' 等（与解析得到的原始元素一致）。
      // 否则 createElementNS(W,'t') 的 tagName 为 't'（无前缀），会导致 scanPara 等按 'w:t' 匹配时失效。
      const e = doc.createElementNS(W, 'w:' + tag);
      if (attrs) for (const k in attrs) setAttr(e, k, attrs[k]);
      if (text != null) e.textContent = text;
      return e;
    }
    function plainRun(rPrClone, text) {
      const r = el('r'); if (rPrClone) r.appendChild(rPrClone.cloneNode(true));
      const t = el('t'); t.setAttributeNS(XMLNS, 'space', 'preserve'); t.textContent = text; r.appendChild(t); return r;
    }
    function delRun(rPrClone, text) {
      const d = el('del'); const r = el('r'); if (rPrClone) r.appendChild(rPrClone.cloneNode(true));
      const t = el('delText'); t.setAttributeNS(XMLNS, 'space', 'preserve'); t.textContent = text; r.appendChild(t); d.appendChild(r); return d;
    }
    function insRun(rPrClone, text) {
      const ins = el('ins'); const r = el('r'); if (rPrClone) r.appendChild(rPrClone.cloneNode(true));
      const t = el('t'); t.setAttributeNS(XMLNS, 'space', 'preserve'); t.textContent = text; r.appendChild(t); ins.appendChild(r); return ins;
    }
    function commentStartRun(id) { const r = el('r'); r.appendChild(el('commentRangeStart', { 'w:id': String(id) })); return r; }
    function commentEndRefRun(id) {
      const e = el('r'); e.appendChild(el('commentRangeEnd', { 'w:id': String(id) }));
      const ref = el('r'); const rp = el('rPr'); rp.appendChild(el('rStyle', { 'w:val': 'CommentReference' })); ref.appendChild(rp);
      ref.appendChild(el('commentReference', { 'w:id': String(id) }));
      return [e, ref];
    }

    // 读取已有 comments.xml，确定起始 comment id
    let existingCommentXml = null, baseId = 0;
    if (zip.file('word/comments.xml')) {
      try {
        const cx = await zip.file('word/comments.xml').async('string');
        const cdoc = parser.parseFromString(cx, 'application/xml');
        const cmts = cdoc.getElementsByTagName('w:comment');
        for (let i = 0; i < cmts.length; i++) { const id = parseInt(cmts[i].getAttribute('w:id') || '0', 10); if (id >= baseId) baseId = id + 1; }
        existingCommentXml = cx;
      } catch (e) { existingCommentXml = null; }
    }
    let commentId = baseId;
    const newComments = [];
    let unlocatedCount = 0;

    function applyComment(pieces, iss, id) {
      const firstRun = pieces[0].parentRun, lastRun = pieces[pieces.length - 1].parentRun;
      firstRun.parentNode.insertBefore(commentStartRun(id), firstRun);
      const er = commentEndRefRun(id);
      lastRun.parentNode.insertBefore(er[0], lastRun.nextSibling);
      lastRun.parentNode.insertBefore(er[1], er[0].nextSibling);
    }

    issues.forEach(iss => {
      if (!iss.original) return;
      let found = null;
      const paraId = iss.paraId || 0;
      if (paraId > 0 && paras[paraId - 1]) {
        const sc = scanPara(paras[paraId - 1].el);
        const loc = locate(sc.segText, iss.original);
        if (loc) found = { sc, loc };
      }
      if (!found) {
        for (const p of paras) {
          const sc = scanPara(p.el);
          const loc = locate(sc.segText, iss.original);
          if (loc) { found = { sc, loc }; break; }
        }
      }
      if (!found) { unlocatedCount++; return; }
      const pieces = piecesFor(found.sc, found.loc.start, found.loc.end);
      if (pieces.length === 0) { unlocatedCount++; return; }
      const isAccepted = !!accepted[iss.id];
      // 所有问题（无论采纳与否）都生成右侧批注，并显示修改/理由/决定
      const id = commentId++;
      applyComment(pieces, iss, id);
      if (isAccepted) {
        if (!runSafe(pieces)) { // 多 w:t run 无法安全拆分：保留批注提示手动修改，不强行生成修订标记
          newComments.push({ id, iss, runUnsafe: true });
          return;
        }
        newComments.push({ id, iss });
        let lastNode = null;
        pieces.forEach(pc => {
          const text = pc.wt.textContent;
          const before = text.substring(0, pc.a), mid = text.substring(pc.a, pc.b), after = text.substring(pc.b);
          const repl = [];
          if (before) repl.push(plainRun(pc.rPrClone, before));
          repl.push(delRun(pc.rPrClone, mid));
          if (after) repl.push(plainRun(pc.rPrClone, after));
          const run = pc.parentRun;
          repl.forEach(n => run.parentNode.insertBefore(n, run));
          run.parentNode.removeChild(run);
          lastNode = repl[repl.length - 1];
        });
        const ins = insRun(pieces[pieces.length - 1].rPrClone, iss.suggestion || iss.original);
        lastNode.parentNode.insertBefore(ins, lastNode.nextSibling);
      } else {
        newComments.push({ id, iss });
      }
    });

    // ---- 末尾追加"问题汇总附录"（在原稿之后，不影响正文阅读） ----
    const appendix = buildAppendix(session, issues, accepted, unlocatedCount);
    if (appendix) {
      const apDoc = parser.parseFromString('<w:root xmlns:w="' + W + '">' + appendix + '</w:root>', 'application/xml');
      const apRoot = apDoc.documentElement;
      let sectPr = null;
      for (let i = body.childNodes.length - 1; i >= 0; i--) { const n = body.childNodes[i]; if (n.nodeType === 1 && n.tagName === 'w:sectPr') { sectPr = n; break; } }
      while (apRoot.firstChild) { const n = doc.importNode(apRoot.firstChild, true); body.insertBefore(n, sectPr); apRoot.removeChild(apRoot.firstChild); }
    }

    // ---- 序列化 document.xml 并写回 ----
    const serialized = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + new XMLSerializer().serializeToString(doc.documentElement);
    zip.file(docXmlPath, serialized);

    // ---- 注入 comments.xml + 更新 rels / content types / styles ----
    if (newComments.length > 0 || existingCommentXml) {
      zip.file('word/comments.xml', buildCommentsXml(existingCommentXml, newComments));
      await ensureCommentsRel(zip);
      await ensureContentType(zip);
    }
    await ensureCommentStyle(zip);

    const blob = await zip.generateAsync({ type: 'blob' });
    return blob;
  },

  /** 触发浏览器下载 */
  async generateReviewReportDoc(session) {
    const report = session.report || {};
    const title = session.manuscriptTitle || '审稿报告';
    const cn = [];

    cn.push(DocGen._p(DocGen._r('学术论文审稿报告', { bold: true, size: 36, font: 'SimHei' }), { align: 'center', before: 600, after: 300 }));
    cn.push(DocGen._p(DocGen._r(title, { size: 28, font: 'SimSun' }), { align: 'center', after: 200 }));
    cn.push(DocGen._p(DocGen._r(`审稿时间: ${new Date().toLocaleString('zh-CN')}`, { size: 20, color: '888888', font: 'SimSun' }), { align: 'center', after: 100 }));
    cn.push(DocGen._p(DocGen._r('审稿模型: DeepSeek-V4-Pro | 知识库: 录用案例库 + 拒稿缺陷库 + 期刊规则库', { size: 20, color: '888888', font: 'SimSun' }), { align: 'center', after: 100 }));
    cn.push(DocGen._p(DocGen._r(`综合评分: ${report.score || '—'}/100  |  审稿结论: ${report.conclusion || '未定'}`, { size: 22, color: '354C6F', bold: true, font: 'SimHei' }), { align: 'center', after: 400 }));
    cn.push(DocGen._p(DocGen._r('━'.repeat(40), { size: 18, color: 'CCCCCC' }), { align: 'center', after: 400 }));

    cn.push(DocGen._sectionTitle('一、文章概述'));
    cn.push(DocGen._p(DocGen._r(report.overview || '暂无概述', { size: 22, font: 'SimSun' }), { after: 200 }));
    if (report.fund) {
      cn.push(DocGen._p([
        DocGen._r('基金资助: ', { bold: true, size: 20, font: 'SimSun' }),
        DocGen._r(report.fund, { size: 20, font: 'SimSun', color: '666666' })
      ], { after: 200 }));
    }

    cn.push(DocGen._sectionTitle('二、文章优点'));
    (report.strengths || []).forEach((s, idx) => {
      cn.push(DocGen._p([
        DocGen._r(`${idx + 1}. `, { bold: true, size: 20, font: 'SimSun' }),
        DocGen._r(s.title, { bold: true, size: 20, font: 'SimSun', color: '2E7D32' }),
        DocGen._r(`（${s.location}）`, { size: 18, color: '888888', font: 'SimSun' })
      ], { after: 80 }));
      cn.push(DocGen._p(DocGen._r(s.desc, { size: 20, font: 'SimSun' }), { indent: 400, after: 160 }));
    });

    cn.push(DocGen._sectionTitle('三、存在问题'));
    (report.weaknesses || []).forEach((w, idx) => {
      cn.push(DocGen._p([
        DocGen._r(`${idx + 1}. `, { bold: true, size: 20, font: 'SimSun' }),
        DocGen._r(w.title, { bold: true, size: 20, font: 'SimSun', color: 'E33830' }),
        DocGen._r(`（${w.location}）`, { size: 18, color: '888888', font: 'SimSun' })
      ], { after: 80 }));
      cn.push(DocGen._p(DocGen._r(w.desc, { size: 20, font: 'SimSun' }), { indent: 400, after: 60 }));
      if (w.source) cn.push(DocGen._p(DocGen._r(`📚 知识库溯源: ${w.source}`, { size: 18, color: '354C6F', font: 'SimSun', italic: true }), { indent: 400, after: 160 }));
    });

    cn.push(DocGen._sectionTitle('四、改进建议'));
    (report.suggestions || []).forEach((sug, idx) => {
      cn.push(DocGen._p(DocGen._r(`${idx + 1}. ${sug}`, { size: 20, font: 'SimSun' }), { indent: 400, after: 120 }));
    });

    if (report.kbMatchesPositive || report.kbMatchesNegative) {
      cn.push(DocGen._sectionTitle('五、知识库检索溯源'));
      cn.push(DocGen._p(DocGen._r('✓ 录用库匹配（正面参考）:', { bold: true, size: 20, color: '2E7D32', font: 'SimSun' }), { after: 100 }));
      (report.kbMatchesPositive || []).forEach(m => {
        cn.push(DocGen._p(DocGen._r(`${m.title}（相似度: ${(m.similarity * 100).toFixed(0)}%）`, { size: 18, font: 'SimSun', color: '666666' }), { indent: 400, after: 60 }));
      });
      cn.push(DocGen._p(DocGen._r('✗ 拒稿库匹配（负面警示）:', { bold: true, size: 20, color: 'E33830', font: 'SimSun' }), { after: 100 }));
      (report.kbMatchesNegative || []).forEach(m => {
        cn.push(DocGen._p(DocGen._r(`${m.title}（相似度: ${(m.similarity * 100).toFixed(0)}%）`, { size: 18, font: 'SimSun', color: '666666' }), { indent: 400, after: 60 }));
      });
    }

    cn.push(DocGen._sectionTitle('六、综合结论'));
    const cc = report.conclusion === '建议录用' ? '2E7D32' : report.conclusion === '建议退稿' ? 'E33830' : 'E65100';
    cn.push(DocGen._p(DocGen._r(report.conclusion || '未定', { size: 28, bold: true, color: cc, font: 'SimHei' }), { align: 'center', after: 100 }));
    cn.push(DocGen._p(DocGen._r(`综合评分: ${report.score}/100`, { size: 22, color: '444444', font: 'SimSun' }), { align: 'center', after: 200 }));

    return await DocGen._packDocx(cn);
  },

  /**
   * 生成英文润色对照版 Word（无批注）
   */
  async generatePolishDoc(session) {
    const cn = [];
    const modeLabel = session.mode === 'light' ? '轻度' : session.mode === 'medium' ? '中度' : '深度';
    const issues = session.issues && session.issues.length ? session.issues : [];

    cn.push(DocGen._p(DocGen._r('英文润色对照报告', { bold: true, size: 32, font: 'SimHei' }), { align: 'center', before: 400, after: 300 }));
    cn.push(DocGen._p(DocGen._r(`润色模式: ${modeLabel}  |  模型: DeepSeek-V4-Pro  |  知识库: 英文润色库`, { size: 20, color: '888888', font: 'SimSun' }), { align: 'center', after: 200 }));
    cn.push(DocGen._p(DocGen._r('━'.repeat(40), { size: 18, color: 'CCCCCC' }), { align: 'center', after: 400 }));

    if (session.chineseText) {
      cn.push(DocGen._sectionTitle('中文摘要（参考对照）'));
      cn.push(DocGen._p(DocGen._r(session.chineseText, { size: 20, font: 'SimSun' }), { after: 200 }));
    }

    if (issues.length) {
      const consistency = issues.filter(i => i.category === 'consistency');
      const literal = issues.filter(i => i.category === 'literal');
      const polish = issues.filter(i => i.category === 'polish');
      cn.push(DocGen._sectionTitle('一、原文（英文）'));
      cn.push(DocGen._p(DocGen._r(session.englishText || '', { size: 20, font: 'Times New Roman' }), { after: 200 }));

      const renderTable = (title, list) => {
        if (!list.length) return;
        cn.push(DocGen._sectionTitle(title));
        const colW = [500, 3200, 3200, 2400, 1200];
        const rows = [DocGen._tr([
          DocGen._tc('序号', colW[0], true),
          DocGen._tc('原文片段', colW[1], true),
          DocGen._tc('润色后', colW[2], true),
          DocGen._tc('修改原因', colW[3], true),
          DocGen._tc('状态', colW[4], true)
        ])];
        list.forEach((d, i) => {
          const status = d.accepted ? '已采纳' : d.ignored ? '已忽略' : d.modified ? '已修改' : '待处理';
          const to = d.modified || d.suggestion || '';
          rows.push(DocGen._tr([
            DocGen._tc(String(i + 1), colW[0]),
            DocGen._tc(d.original || '', colW[1]),
            DocGen._tc(to, colW[2]),
            DocGen._tc(d.reason || '', colW[3]),
            DocGen._tc(status, colW[4])
          ]));
        });
        cn.push(DocGen._tbl(rows, colW));
      };
      renderTable('二、中英一致性检查（中英文是否对应）', consistency);
      renderTable('三、逐字翻译检查（逐字直译与逐句对应）', literal);
      renderTable('四、英文润色修改清单（含采纳状态）', polish);
    } else {
      cn.push(DocGen._sectionTitle('一、原文（英文）'));
      cn.push(DocGen._p(DocGen._r(session.englishText || '', { size: 20, font: 'Times New Roman' }), { after: 200 }));
      cn.push(DocGen._p(DocGen._r('未发现需修改项。', { size: 20, color: '888888', font: 'SimSun' }), { after: 200 }));
    }

    return await DocGen._packDocx(cn);
  },

  // ===== 默认数据 =====
  _getDefaultParagraphs() {
    return [
      { id: 1, text: '变化环境下城市洪涝灾害适应性治理研究' },
      { id: 2, text: '李明华1，王建国2' },
      { id: 3, text: '（1. 清华大学 水利水电工程系，北京 100084；2. 同济大学 环境科学与工程学院，上海 200092）' },
      { id: 4, text: '【摘要】' },
      { id: 5, text: '在全球气候变化和快速城市化双重背景下，城市洪涝灾害频发，给城市安全运行和居民生命财产造成了严重威胁。本文基于韧性理论，构建了城市洪涝灾害适应性治理框架。' },
      { id: 6, text: '【1 引言】' },
      { id: 7, text: '近年来，全球气候变化加剧，极端降雨事件频发，城市内涝问题日益突出。' },
      { id: 8, text: '韧性理论起源于生态系统研究，Holling（1973）首次提出韧性概念。' },
      { id: 9, text: '【2 研究方法】' },
      { id: 10, text: '本文构建了包含工程韧性、生态韧性和社会韧性三个维度的城市洪涝灾害适应性治理框架。' },
      { id: 11, text: '选取长三角地区27个地级市为研究对象，采用层次分析法（AHP）确定各指标权重。' },
      { id: 12, text: '【3 结论】' },
      { id: 13, text: '本文构建了城市洪涝灾害适应性治理框架，并通过实证分析验证了其有效性。' },
    ];
  },

  /** 触发浏览器下载 */
  downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
};

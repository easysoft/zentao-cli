// @ts-check
/**
 * Turns an action contract and the reader's form values into a CLI command, an
 * MCP call and a request for an Agent.
 *
 * The generator inlines this file into docs/command-reference.html, so it stays
 * free of imports, Node APIs and nested exports.
 */

/** @typedef {{ value: string, label: string }} Choice */
/**
 * @typedef {object} Parameter
 * @property {string} name
 * @property {string} flag
 * @property {string} role
 * @property {string | string[]} type
 * @property {boolean} [required]
 * @property {unknown} [defaultValue]
 * @property {string} [description]
 * @property {{ value: unknown, label?: string }[]} [options]
 * @property {unknown[]} [enum]
 * @property {boolean} [writeOnly]
 * @property {Record<string, { writeOnly?: boolean }>} [properties]
 * @property {{ type?: string }} [items]
 * @property {string} [textType]
 * @property {number} [minimum]
 * @property {number} [maximum]
 * @property {number} [maxLength]
 * @property {number} [maxItems]
 */
/**
 * @typedef {object} Contract
 * @property {string} tool
 * @property {string} action
 * @property {string} display
 * @property {string} type
 * @property {string} [target]
 * @property {boolean} [batch]
 * @property {{ page: string, pageSize: string } | null} [pagination]
 * @property {boolean} [readOnly]
 * @property {boolean} [localFiles]
 * @property {boolean} [fileUrl]
 * @property {boolean} [fileRead]
 * @property {boolean} [markdown]
 * @property {string[]} minVersion
 * @property {Parameter[]} parameters
 */
/**
 * @typedef {object} Field
 * @property {string} key Unique within the action. Processing options start with "$".
 * @property {string} label
 * @property {'text' | 'long' | 'number' | 'date' | 'json' | 'list' | 'lines' | 'choice' | 'toggle' | 'scope'} kind
 * @property {'required' | 'optional' | 'output'} group
 * @property {string} [flag]
 * @property {string} [name] JSON field name in an MCP call.
 * @property {string} [hint]
 * @property {string} [placeholder]
 * @property {Choice[]} [choices]
 * @property {boolean} [fixedChoices]
 * @property {boolean} [writeOnly]
 * @property {string[]} [secretKeys]
 * @property {boolean} [multiple]
 * @property {boolean} [target]
 * @property {boolean} [batch]
 * @property {boolean} [cliOnly]
 * @property {string} [itemType]
 * @property {boolean} [digits]
 */
/** @typedef {{ text: string, kind: 'program' | 'flag' | 'value' | 'missing' | 'plain', field?: string }} Part */
/** @typedef {Record<string, string>} Values */

const enumPart = /^([\w.-]+)(?:\s+(.+))?$/;
// Older ZenTao fields put the wording before the value, e.g. "运营管理界面 lite".
const reversedEnumPart = /^(.+?)\s+([\w-]+)$/;

/**
 * Many ZenTao parameters list their values only in prose, as "类型(a 甲 | b 乙)".
 * @param {string} description
 * @returns {{ label: string, hint: string, choices: Choice[] } | undefined}
 */
function proseChoices(description) {
  const groups = [...description.matchAll(/[(（]([^()（）]*\|[^()（）]*)[)）]/g)];
  if (groups.length > 1 || !description.includes('|')) return;
  let label = '';
  let hint = '';
  let body = description;
  if (groups.length) {
    const [group] = groups;
    label = description.slice(0, group.index).trim();
    hint = description.slice(group.index + group[0].length);
    body = group[1];
  } else {
    const prefix = body.match(/^([^|：]*)：/);
    if (prefix) {
      label = prefix[1];
      body = body.slice(prefix[0].length);
    }
    const note = body.match(/[，。；](?:默认|不传)[^|]*$/);
    if (note) {
      hint = note[0];
      body = body.slice(0, note.index);
    }
  }
  const choices = body.split(/\||；IPD[:：]/).flatMap((part) => {
    const text = part.trim();
    const match = text.match(enumPart);
    if (match) return [{ value: match[1], label: match[2] ?? '' }];
    const reversed = text.match(reversedEnumPart);
    return reversed ? [{ value: reversed[2], label: reversed[1] }] : [];
  });
  return choices.length > 1 ? { label, hint, choices } : undefined;
}

const nameLabels = /** @type {Record<string, string>} */ ({
  acl: '访问控制', resolution: '解决方案', decision: '评审决定', triggerEvent: '触发事件', auth: '权限模式', linkObjectType: '关联对象类型',
});
const localSecret = '<在本地填写>';
const lineFields = /^(steps|expects|stepType|desc|name|keywords)$/;
const dateFields = /date$|^(begin|end|deadline|join|realEnd)$/i;
const trimHint = (/** @type {string} */ text) => text.replace(/^[\s，,；;。：:]+/, '').replace(/[\s。]+$/, '');

/**
 * Split a description into a short label, its choices and the remaining note.
 * @param {Parameter} param
 * @returns {Omit<Field, 'key' | 'group'>}
 */
export function describeParameter(param) {
  const description = (param.description ?? '').trim();
  const isArray = param.type === 'array';
  // Values in "…列表" fields line up with another array, so order and repeats matter.
  const aligned = isArray && /列表/.test(description);
  const prose = aligned ? undefined : proseChoices(description);
  let label = prose ? prose.label : description.split(/[(（，,；;。：:]/)[0].trim();
  let hint = prose ? prose.hint : description.slice(label.length);
  if (!label || label.length > 18 || /^(如果|当|若)/.test(label)) {
    if (!prose) hint = description;
    label = nameLabels[param.name] ?? param.name;
  }
  if (hint.trim() === param.name) hint = '';
  if (param.writeOnly) return {
    label, writeOnly: true, kind: 'toggle', choices: [{ value: 'true', label: '添加占位符' }],
    hint: '请在本地用 --data @- 传入密钥，勿在页面或对话中填写。',
  };
  const secretKeys = Object.entries(param.properties ?? {}).filter(([, child]) => child.writeOnly).map(([key]) => key);
  if (param.enum?.length) {
    label = nameLabels[param.name] ?? param.name;
    hint = description;
  }
  hint = trimHint(hint);
  const choices = param.type === 'boolean'
    ? [{ value: 'true', label: '是' }, { value: 'false', label: '否' }]
    : param.options?.length && !aligned
      ? param.options.map(({ value, label }) => ({ value: String(value), label: label ?? '' }))
      : param.enum?.map(value => ({ value: String(value), label: '' })) ?? prose?.choices;
  const numeric = ['integer', 'number'].includes(String(isArray ? param.items?.type : param.type));
  /** @type {Field['kind']} */
  let kind = 'text';
  if (choices) kind = 'choice';
  else if (param.type === 'object' || (isArray && (!param.items || param.items.type === 'array'))) kind = 'json';
  else if (isArray) kind = lineFields.test(param.name) ? 'lines' : 'list';
  else if (numeric) kind = 'number';
  else if (param.textType === 'html' || /^(desc|sql|spec|verify|comment)$/.test(param.name)) kind = 'long';
  else if (dateFields.test(param.name) && /日期$/.test(label)) kind = 'date';

  const notes = [];
  if (hint) notes.push(hint);
  if (param.defaultValue !== undefined && param.defaultValue !== '' && !/默认/.test(hint))
    notes.push(`默认 ${typeof param.defaultValue === 'object' ? JSON.stringify(param.defaultValue) : param.defaultValue}`);
  if (kind === 'number' && param.maximum !== undefined) notes.push(`${param.minimum ?? 0}–${param.maximum}`);
  if (param.maxLength !== undefined && !/字符/.test(hint)) notes.push(`最多 ${param.maxLength} 个字符`);
  if (param.maxItems !== undefined && !/项/.test(hint)) notes.push(`最多 ${param.maxItems} 项`);
  if (kind === 'list') notes.push('多个值用逗号分隔');
  if (kind === 'lines') notes.push('每行一项');
  if (kind === 'choice' && isArray) notes.push('可多选');
  if (param.items?.type === 'array') notes.push('填写二维 JSON 数组，按账号顺序保留空行 []');
  if (param.type === 'object') notes.push('填写 JSON 对象');
  if (secretKeys.length) notes.push(`${secretKeys.join('、')} 仅在本地用 --data @- 传入，勿在页面或对话中填写`);
  if (param.textType === 'html' && !/HTML/i.test(hint)) notes.push('支持 HTML');
  return {
    label, kind, hint: notes.join('。'),
    ...(choices && { choices }),
    ...(param.enum?.length && { fixedChoices: true }),
    ...(secretKeys.length && { secretKeys }),
    ...(isArray && { multiple: true, itemType: numeric ? 'number' : 'string' }),
    ...(param.items?.type === 'array' && { itemType: 'array', placeholder: '[[2],[]]' }),
    ...(!isArray && numeric && { itemType: 'number' }),
    ...(param.type === 'boolean' && { itemType: 'boolean' }),
    ...(numeric && /IDs?$/.test(param.name) && { digits: true }),
  };
}

/**
 * All inputs of an action: its parameters, then the CLI's own processing options.
 * @param {Contract} contract
 * @returns {Field[]}
 */
export function commandFields(contract) {
  /** @type {Field[]} */
  const fields = [];
  const { parameters, pagination } = contract;
  const scope = parameters.find((param) => param.role === 'path' && param.name === 'scope' && param.options?.length);
  for (const param of parameters) {
    if (fields.some((field) => field.key === param.name) || (scope && param.name === 'scopeID')) continue;
    const described = describeParameter(param);
    if (param === scope) {
      // "--product 1" is shorthand for scope=products and scopeID=1.
      fields.push({ ...described, key: 'scope', kind: 'scope', label: '所属范围', hint: '', group: 'required' });
      continue;
    }
    /** @type {Field} */
    const field = {
      ...described, key: param.name, flag: param.flag, name: param.name,
      group: param.required && param.defaultValue === undefined ? 'required' : 'optional',
    };
    if (param.name === contract.target) {
      Object.assign(field, { target: true, group: 'required' });
      if (contract.batch) {
        field.batch = true;
        field.hint = [field.hint, '批量处理时用逗号分隔多个 ID'].filter(Boolean).join('。');
      }
      if (contract.fileUrl) {
        field.kind = 'text';
        field.hint = '附件 ID，或当前站点的附件链接';
      }
    }
    if (param.name === pagination?.page) Object.assign(field, { label: '页码', flag: '--page', group: 'output', hint: '从 1 开始' });
    if (param.name === pagination?.pageSize) Object.assign(field, { label: '每页条数', flag: '--page-size', group: 'output' });
    fields.push(field);
  }
  // Raw queries and upload batches are for the few who came looking for them.
  const rare = (/** @type {Field} */ { key, kind }) => Number(kind === 'json' || key === 'param' || key === 'uid');
  fields.sort((a, b) => rare(a) - rare(b));
  /** @param {Omit<Field, 'group'>} field */
  const output = (field) => fields.push({ ...field, group: 'output' });
  const isList = contract.type === 'list';
  if (pagination) output({ key: '$all', kind: 'toggle', label: '取回全部分页', flag: '--all', name: 'all', hint: '默认只取一页' });
  if (isList || (contract.type === 'get' && !contract.fileRead)) {
    output({
      key: '$view', kind: 'choice', label: '字段视图', flag: '--view', cliOnly: true, hint: '仅用于 CLI，省略时使用账号默认值',
      choices: [{ value: 'basic', label: '基础字段' }, { value: 'standard', label: '基础和常用字段' }, { value: 'full', label: '全部字段' }],
    });
    output({ key: '$fields', kind: 'text', label: '返回字段', flag: '--fields', name: 'pick', placeholder: 'id,title,status', hint: '逗号分隔。指定后只返回这些字段，优先于字段视图' });
  }
  if (isList) {
    output({ key: '$filter', kind: 'text', label: '本地过滤', flag: '--filter', name: 'filter', placeholder: 'status=active', hint: '过滤已取回的结果。逗号表示同时满足' });
    output({ key: '$search', kind: 'text', label: '本地搜索', flag: '--search', name: 'search', hint: '在已取回的结果中查找关键词' });
    output({ key: '$sort', kind: 'text', label: '本地排序', flag: '--sort', name: 'sort', placeholder: 'id:desc', hint: '字段名后加 :asc 或 :desc' });
    output({ key: '$maxItems', kind: 'number', label: '最多条数', flag: '--max-items', cliOnly: true, digits: true });
  }
  if (contract.fileRead) output({ key: '$output', kind: 'text', label: '保存到文件', flag: '--output', cliOnly: true, placeholder: './附件.png' });
  if (contract.markdown) output({ key: '$markdown', kind: 'toggle', label: '用 Markdown 填写富文本', flag: '--markdown', cliOnly: true, hint: '提交前转换为 HTML' });
  if (contract.type === 'delete') output({ key: '$yes', kind: 'toggle', label: '跳过确认', flag: '--yes', cliOnly: true, hint: '在脚本中运行时需要' });
  output({
    key: '$format', kind: 'choice', label: '输出格式', flag: '--format', cliOnly: true, hint: '默认是便于阅读的表格',
    choices: [{ value: 'json', label: '供程序处理' }, { value: 'markdown', label: '便于粘贴' }],
  });
  return fields;
}

/** @param {Field} field @param {Values} values */
export function selectedScope(field, values) {
  const names = field.choices?.map(({ value }) => value) ?? [];
  return values.scope || (names.includes('products') ? 'products' : names[0]);
}

/** @param {Field} field @param {string} text */
function parseItem(field, text) {
  if (field.itemType === 'boolean') return { value: text === 'true' };
  if (field.itemType !== 'number' && field.kind !== 'number') return { value: text };
  if (field.digits ? !/^\d+$/.test(text) : !/^[+-]?(\d+\.?\d*|\.\d+)$/.test(text)) return { value: text, error: '需要填数字' };
  return { value: Number(text) };
}

/**
 * @param {Field} field
 * @param {string} text
 * @returns {{ value: unknown, error?: string }}
 */
function parseField(field, text) {
  if (field.kind === 'toggle') return { value: text === 'true' };
  if (field.kind === 'json' || (field.multiple && text.startsWith('['))) {
    try {
      const value = JSON.parse(text, field.secretKeys ? (key, item) => field.secretKeys?.includes(key) ? localSecret : item : undefined);
      if (field.itemType === 'array' && (!Array.isArray(value) || !value.every(Array.isArray))) {
        return { value: text, error: '需要填二维 JSON 数组' };
      }
      if (Array.isArray(value) === Boolean(field.multiple) && typeof value === 'object' && value) return { value };
    } catch { /* Reported below. */ }
    // Incomplete pasted JSON can already contain credentials.
    return { value: field.secretKeys ? '<JSON 对象>' : text, error: field.multiple ? '需要填 JSON 数组' : '需要填 JSON 对象' };
  }
  if (!field.multiple) return parseItem(field, text);
  const items = text.split(field.kind === 'lines' ? '\n' : /[,，\s]+/).map((item) => item.trim()).filter(Boolean)
    .map((item) => parseItem(field, item));
  return { value: items.map(({ value }) => value), error: items.find(({ error }) => error)?.error };
}

/** @param {string} text */
export function quoteArgument(text) {
  return /^[\p{L}\p{N}_@%+:,./-][\p{L}\p{N}_@%+=:,./-]*$/u.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;
}

/** @param {string} title @param {string} type */
function requestTitle(title, type) {
  const text = title.split(/[，,（(]/)[0];
  return ['list', 'get'].includes(type) && !/^(获取|查询|查看|搜索|检索|列出|读取)/.test(text) ? `查询${text}` : text;
}

/**
 * @param {string} command Full command name, e.g. "zentao bug create".
 * @param {Contract} contract
 * @param {Field[]} fields
 * @param {Values} values
 */
export function composeCommand(command, contract, fields, values) {
  /** @type {Part[]} */
  const cli = [{ text: command, kind: 'program' }];
  /** @type {Record<string, unknown>} */
  const params = {};
  /** @type {Record<string, unknown>} */
  const shortcuts = {};
  /** @type {Part[][]} */
  const details = [];
  /** @type {Part[][]} */
  const processing = [];
  /** @type {Field[]} */
  const missing = [];
  /** @type {{ field: Field, error: string }[]} */
  const invalid = [];

  /** @param {Field} field @param {string | undefined} flag @param {string} text @param {boolean} [absent] */
  const argument = (field, flag, text, absent) => {
    /** @type {Part} */
    const value = { text: quoteArgument(text), kind: absent ? 'missing' : 'value', field: field.key };
    cli.push({ text: ' ', kind: 'plain' });
    if (!flag) cli.push(value);
    else if (text.startsWith('-') || field.itemType === 'boolean') cli.push({ text: `${flag}=`, kind: 'flag', field: field.key }, value);
    else cli.push({ text: flag, kind: 'flag', field: field.key }, { text: ' ', kind: 'plain' }, value);
  };
  /** @param {Field} field @param {string} text */
  const wording = (field, text) => {
    const choice = field.choices?.find(({ value }) => value === text);
    if (choice) return choice.label || choice.value;
    return field.kind === 'text' || field.kind === 'long' || field.kind === 'lines' ? `「${text}」` : text;
  };
  /** @param {Field} field @param {string} label @param {string} text @returns {Part[]} */
  const detail = (field, label, text) => [{ text: label + (text.startsWith('「') ? '' : ' '), kind: 'plain' }, { text, kind: 'value', field: field.key }];
  /** @param {Field} field @param {unknown} value */
  const assign = (field, value) => {
    const name = field.name ?? field.key;
    if (field.key.startsWith('$')) shortcuts[name] = ['filter', 'search'].includes(name) ? [value] : value;
    else if (name === 'pageID') shortcuts.page = value;
    else if (name === 'recPerPage') shortcuts.recPerPage = value;
    else params[name] = value;
  };

  // The CLI reads its positional target first.
  const ordered = [...fields.filter(({ target }) => target), ...fields.filter(({ target }) => !target)];
  for (const field of ordered) {
    if (field.kind === 'scope') {
      const scope = selectedScope(field, values);
      const name = scope.slice(0, -1);
      const label = field.choices?.find(({ value }) => value === scope)?.label || name;
      const id = (values.scopeID ?? '').trim();
      if (!id) {
        const placeholder = { ...field, label: `${label} ID` };
        missing.push(placeholder);
        argument(field, `--${name}`, `<${placeholder.label}>`, true);
        shortcuts[name] = `<${placeholder.label}>`;
        continue;
      }
      if (!/^\d+$/.test(id)) invalid.push({ field, error: '需要填数字' });
      argument(field, `--${name}`, id);
      shortcuts[name] = /^\d+$/.test(id) ? Number(id) : id;
      details.push(detail(field, label, id));
      continue;
    }
    const raw = values[field.key] ?? '';
    const text = ['long', 'lines'].includes(field.kind) ? raw : raw.trim();
    if (!text.trim()) {
      if (field.group !== 'required') continue;
      missing.push(field);
      argument(field, field.target ? undefined : field.flag, `<${field.label}>`, true);
      assign(field, `<${field.label}>`);
      continue;
    }
    if (field.writeOnly) {
      argument(field, field.flag, localSecret, true);
      assign(field, localSecret);
      details.push(detail(field, field.label, localSecret));
      continue;
    }
    if (field.kind === 'toggle') {
      if (text !== 'true') continue;
      cli.push({ text: ' ', kind: 'plain' }, { text: field.flag ?? '', kind: 'flag', field: field.key });
      if (!field.cliOnly) {
        assign(field, true);
        processing.push([{ text: field.label, kind: 'value', field: field.key }]);
      }
      continue;
    }
    // Reading every page excludes a page number.
    if (values.$all === 'true' && field.flag === '--page') continue;
    if (field.target) {
      const ids = field.batch ? text.split(/[,，\s]+/).filter(Boolean) : [text];
      const digits = ids.every((id) => /^\d+$/.test(id));
      if (field.itemType === 'number' && !digits && !contract.fileUrl) invalid.push({ field, error: '需要填数字' });
      if (ids.length > 1) {
        argument(field, '--ids', ids.join(','));
        shortcuts.ids = digits ? ids.map(Number) : ids;
      } else {
        argument(field, undefined, ids[0]);
        if (contract.fileUrl && /[/?]/.test(ids[0])) shortcuts.url = ids[0];
        else params[field.name ?? field.key] = digits && field.itemType === 'number' ? Number(ids[0]) : ids[0];
      }
      details.push(detail(field, field.label, ids.join('、')));
      continue;
    }
    const { value, error } = parseField(field, text);
    if (error) invalid.push({ field, error });
    const preview = field.kind === 'json' ? (error ? String(value) : JSON.stringify(value)) : text;
    if (field.kind === 'json' || !Array.isArray(value)) argument(field, field.flag, preview);
    else if (value.some((item) => typeof item === 'object' || String(item).startsWith('['))) argument(field, field.flag, JSON.stringify(value));
    else for (const item of value) argument(field, field.flag, String(item));
    if (field.cliOnly) continue;
    assign(field, value);
    const words = Array.isArray(value) && field.kind !== 'json' ? value.map((item) => wording(field, String(item))).join('、') : wording(field, preview);
    if (field.group === 'output') {
      const phrases = /** @type {Record<string, [string, string]>} */ ({
        $fields: ['只返回 ', ''], $filter: ['只保留 ', ' 的结果'], $search: ['搜索', ''], $sort: ['按 ', ' 排序'],
      });
      const [before, after] = phrases[field.key] ?? [`${field.label} `, ''];
      processing.push([{ text: before, kind: 'plain' }, { text: field.key === '$search' ? words : text, kind: 'value', field: field.key }, { text: after, kind: 'plain' }]);
    } else details.push(detail(field, field.label, words));
  }

  /** @type {Part[]} */
  const request = [{ text: `请用禅道${requestTitle(contract.display, contract.type)}`, kind: 'program' }];
  /** @param {string} opening @param {Part[][]} items */
  const sentence = (opening, items) => items.forEach((parts, index) => request.push({ text: index ? '，' : opening, kind: 'plain' }, ...parts));
  sentence('：', details);
  sentence(details.length ? '。' : '，', processing);
  request.push({ text: '。', kind: 'plain' });
  if (missing.length) {
    missing.forEach((field, index) => request.push({ text: index ? '、' : '', kind: 'plain' }, { text: field.label, kind: 'missing', field: field.key }));
    request.push({ text: '还没有确定，请先问我。', kind: 'plain' });
  }
  if (!contract.readOnly) {
    request.push({
      kind: 'plain',
      text: contract.action === 'manageMembers' && contract.target === 'spaceID' ? '先核对现有名单，列出将移除的普通成员和权限变更，我确认后再执行。'
        : contract.type === 'delete' ? '删除前先告诉我对象的名称和状态，我确认后再执行。'
        : contract.type === 'create' ? '提交前先列出要写入的内容，我确认后再执行。'
          : '执行前先说明会改动什么，我确认后再执行。',
    });
  }
  return {
    cli,
    mcp: { name: contract.tool, arguments: { action: contract.action, ...shortcuts, ...(Object.keys(params).length && { params }) } },
    request,
    missing,
    invalid,
  };
}

/** @param {readonly Part[]} parts */
export function composedText(parts) {
  return parts.map(({ text }) => text).join('');
}

/**
 * Colour an MCP call, and lead each key back to the field that fills it.
 * @param {{ name: string, arguments: Record<string, unknown> }} call
 * @param {Field[]} fields
 * @returns {Part[]}
 */
export function callParts(call, fields) {
  const byName = new Map(fields.map((field) => [field.name ?? field.key, field.key]));
  for (const name of ['product', 'project', 'execution']) if (!byName.has(name)) byName.set(name, 'scope');
  for (const [name, source] of [['page', 'pageID'], ['ids', ''], ['url', '']]) {
    byName.set(name, fields.find((field) => (source ? field.key === source : field.target))?.key ?? name);
  }
  /** @type {string | undefined} */
  let current;
  return JSON.stringify(call, null, 2).split(/("(?:[^"\\]|\\.)*"(?:\s*:)?)/).filter(Boolean).map((text) => {
    if (/^".*:$/s.test(text)) {
      current = byName.get(JSON.parse(text.slice(0, text.lastIndexOf('"') + 1)));
      return { text, kind: 'flag', field: current };
    }
    if (/^"<.*>"$/.test(text)) return { text, kind: 'missing', field: current };
    return { text, kind: text.startsWith('"') || /\d|true|false/.test(text) ? 'value' : 'plain', field: current };
  });
}

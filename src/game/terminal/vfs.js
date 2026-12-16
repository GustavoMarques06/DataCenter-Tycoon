/**
 * Sistema de arquivos virtual dos servidores (Linux e Windows).
 *
 * A árvore é montada sob demanda a partir do estado do jogo: um diretório pode
 * ter os filhos numa função, e um arquivo pode gerar o conteúdo numa função.
 * Assim /var/log/syslog, /proc/meminfo ou C:\Windows\Logs\CBS\CBS.log sempre
 * mostram o que está acontecendo no jogo.
 *
 * Por cima da árvore fica uma camada gravável por servidor (arquivos criados,
 * alterados e apagados pelo jogador). Ela vale até o jogo ser recarregado.
 *
 * Nó: { t: 'd'|'f'|'l', kids, body, target, mode, owner, group, size, mtime,
 *       bin, ro, protect, onRemove, onWrite }
 */
(function () {
  const T = DCT.term;
  const overlays = new WeakMap();
  function overlayOf(state, devId) {
    let m = overlays.get(state);
    if (!m) { m = {}; overlays.set(state, m); }
    return m[devId] || (m[devId] = { nodes: {}, gone: {} });
  }

  const D = (kids, o) => Object.assign({ t: 'd', kids: kids || {} }, o);
  const F = (body, o) => Object.assign({ t: 'f', body: body == null ? [] : body }, o);
  const L = (target, o) => Object.assign({ t: 'l', target }, o);

  /**
   * opts: { state, devId, root: () => nó, win, home, user, group, now: () => hora }
   */
  function make(opts) {
    const win = !!opts.win;
    const SEP = win ? '\\' : '/';
    const ROOT = win ? 'C:\\' : '/';
    const ov = overlayOf(opts.state, opts.devId);
    const key = (p) => (win ? p.toLowerCase() : p);
    let rootNode = null;
    const root = () => {
      if (!rootNode) { rootNode = opts.root(); rootNode.name = ''; rootNode.path = ROOT; }
      return rootNode;
    };

    function segs(p) {
      const s = win ? String(p).replace(/^[a-z]:/i, '') : String(p);
      return s.split(win ? /[\\/]+/ : /\/+/).filter(Boolean);
    }
    function join(base, name) { return base.endsWith(SEP) ? base + name : base + SEP + name; }
    const fromSegs = (list) => ROOT + list.join(SEP);
    function walk(base, parts) {
      const out = base.slice();
      for (const s of parts) {
        if (!s || s === '.') continue;
        if (s === '..') out.pop(); else out.push(s);
      }
      return out;
    }
    /** Caminho absoluto normalizado (., .., ~ e relativos). */
    function abs(cwd, p) {
      p = String(p == null ? '' : p);
      if (!win) {
        if (p === '~' || p.startsWith('~/')) p = opts.home + p.slice(1);
        const base = p.startsWith('/') ? [] : segs(cwd || ROOT);
        return fromSegs(walk(base, p.split('/')));
      }
      p = p.replace(/\//g, '\\');
      if (p === '~' || p.startsWith('~\\')) p = opts.home + p.slice(1);
      let base;
      if (/^[a-z]:/i.test(p)) { p = p.slice(2); base = p.startsWith('\\') ? [] : segs(cwd || ROOT); }
      else if (p.startsWith('\\')) base = [];
      else base = segs(cwd || ROOT);
      return fromSegs(walk(base, p.split('\\')));
    }
    const isAbs = (p) => (win ? /^([a-z]:)?[\\/]/i.test(p) || /^[a-z]:$/i.test(p) : String(p).startsWith('/'));
    function dirname(p) { const s = segs(p); s.pop(); return fromSegs(s); }
    function basename(p) { const s = segs(p); return s.length ? s[s.length - 1] : ROOT; }

    function kidsOf(node) {
      if (!node._k) {
        const raw = typeof node.kids === 'function' ? node.kids() : node.kids;
        node._k = {};
        for (const n in raw || {}) if (raw[n]) node._k[n] = raw[n];
      }
      return node._k;
    }
    function child(node, name) {
      const kids = kidsOf(node);
      if (kids[name]) return [name, kids[name]];
      if (win) { const l = name.toLowerCase(); for (const n in kids) if (n.toLowerCase() === l) return [n, kids[n]]; }
      return null;
    }
    /** Nó do caminho absoluto (segue links; com nofollow, o último não). */
    function stat(p, nofollow, depth) {
      depth = depth || 0;
      if (depth > 10) return null;
      const list = segs(p);
      let node = root(), path = ROOT;
      for (let i = 0; i < list.length; i++) {
        const want = list[i];
        const cand = join(path, want);
        if (ov.gone[key(cand)]) return null;
        const on = ov.nodes[key(cand)];
        let name = want, nx;
        if (on) { nx = on.node; name = on.name; }
        else {
          if (node.t !== 'd') return null;
          const c = child(node, want);
          if (!c) return null;
          [name, nx] = c;
        }
        const here = join(path, name);
        nx.name = name; nx.path = here;
        if (nx.t === 'l' && (i < list.length - 1 || !nofollow)) {
          const tgtPath = isAbs(nx.target) ? abs(ROOT, nx.target) : abs(path, nx.target);
          const tgt = stat(tgtPath, false, depth + 1);
          if (!tgt) return null;
          node = tgt; path = tgt.path;
          continue;
        }
        node = nx; path = here;
      }
      return node;
    }
    /** Filhos de um diretório (base + camada gravável), em ordem alfabética. */
    function list(p) {
      const node = typeof p === 'string' ? stat(p) : p;
      if (!node || node.t !== 'd') return null;
      const base = node.path;
      const out = {};
      for (const [n, c] of Object.entries(kidsOf(node))) {
        const cp = join(base, n);
        if (ov.gone[key(cp)]) continue;
        c.name = n; c.path = cp; out[key(n)] = c;
      }
      const pk = key(base);
      for (const k in ov.nodes) {
        const e = ov.nodes[k];
        if (e.parent !== pk) continue;
        e.node.name = e.name; e.node.path = join(base, e.name); out[key(e.name)] = e.node;
      }
      return Object.values(out).sort((a, b) => sortKey(a.name).localeCompare(sortKey(b.name)) || a.name.localeCompare(b.name));
    }
    const sortKey = (n) => n.replace(/^[._]+/, '').toLowerCase();

    function read(node) {
      if (!node) return [];
      if (typeof node.body === 'function') return node.body() || [];
      if (typeof node.body === 'string') return node.body.split('\n');
      return node.body || [];
    }
    function size(node) {
      if (node.size != null) return typeof node.size === 'function' ? node.size() : node.size;
      if (node.t === 'd') return win ? 0 : 4096;
      if (node.t === 'l') return node.target.length;
      return read(node).reduce((a, l) => a + String(typeof l === 'string' ? l : l.t).length + 1, 0);
    }

    function put(parent, name, node) {
      const p = join(parent.path, name);
      for (const k in ov.gone) if (k === key(p)) delete ov.gone[k];
      ov.nodes[key(p)] = { node, name, parent: key(parent.path) };
      node.name = name; node.path = p;
      return node;
    }
    /** Grava (ou acrescenta) linhas num arquivo. Retorna { node } ou { err }. */
    function write(p, lines, append) {
      const parent = stat(dirname(p));
      if (!parent) return { err: 'noent' };
      if (parent.t !== 'd') return { err: 'notdir' };
      const cur = stat(p);
      if (cur && cur.t === 'd') return { err: 'isdir' };
      if (cur && cur.sink) return { node: cur };
      if ((cur && cur.ro) || (!cur && parent.ro)) return { err: 'ro' };
      if (cur && cur.protect) return { err: 'protect', msg: cur.protect };
      const old = cur ? read(cur).map((l) => (typeof l === 'string' ? l : l.t)) : [];
      const body = append ? old.concat(lines) : lines.slice();
      const node = F(body, { mode: cur ? cur.mode : opts.fmode || 'rw-r--r--', owner: (cur && cur.owner) || opts.user, group: (cur && cur.group) || opts.group, mtime: opts.now(), ov: true, onWrite: cur && cur.onWrite, onRemove: cur && cur.onRemove });
      put(cur ? stat(dirname(cur.path)) : parent, cur ? cur.name : basename(p), node);
      if (node.onWrite) node.onWrite(body);
      return { node };
    }
    function mkdir(p, parents) {
      const exists = stat(p);
      if (exists) return exists.t === 'd' && parents ? { node: exists } : { err: 'exist' };
      const par = stat(dirname(p));
      if (!par) {
        if (!parents) return { err: 'noent' };
        const r = mkdir(dirname(p), true);
        if (r.err) return r;
        return mkdir(p, true);
      }
      if (par.t !== 'd') return { err: 'notdir' };
      if (par.ro) return { err: 'ro' };
      return { node: put(par, basename(p), D({}, { mode: 'rwxr-xr-x', owner: opts.user, group: opts.group, mtime: opts.now(), ov: true })) };
    }
    /** Percorre a subárvore (limitada) chamando fn(nó). */
    function each(node, fn, budget) {
      budget = budget || { n: 4000 };
      if (budget.n-- <= 0) return;
      fn(node);
      if (node.t === 'd' && !node.noRecurse) for (const c of list(node) || []) each(c, fn, budget);
    }
    /** Remove arquivo ou diretório (a checagem de -r fica com o comando). */
    function remove(p) {
      const node = stat(p, true);
      if (!node) return { err: 'noent' };
      if (node.path === ROOT) return { err: 'root' };
      const par = stat(dirname(node.path));
      if (node.ro || (par && par.ro)) return { err: 'ro' };
      let blocked = null;
      const hooks = [];
      if (node.t === 'd') each(node, (n) => { if (n.protect && !blocked) blocked = n; if (n.onRemove) hooks.push(n); });
      else { if (node.protect) blocked = node; if (node.onRemove) hooks.push(node); }
      if (blocked) return { err: 'protect', msg: blocked.protect, node: blocked };
      const k0 = key(node.path);
      for (const k in ov.nodes) if (k === k0 || k.startsWith(k0 + SEP)) delete ov.nodes[k];
      ov.gone[k0] = true;
      for (const h of hooks) h.onRemove();
      return { node };
    }
    /** Copia arquivo/diretório para dest (caminho final). */
    function copy(src, dest) {
      const node = stat(src);
      if (!node) return { err: 'noent' };
      if (node.t !== 'd') return write(dest, read(node).map((l) => (typeof l === 'string' ? l : l.t)));
      const r = mkdir(dest, true);
      if (r.err) return r;
      for (const c of list(node) || []) { const rr = copy(c.path, join(dest, c.name)); if (rr.err) return rr; }
      return r;
    }
    function link(target, p) {
      const par = stat(dirname(p));
      if (!par || par.t !== 'd') return { err: 'noent' };
      if (stat(p, true)) return { err: 'exist' };
      return { node: put(par, basename(p), L(target, { mode: 'rwxrwxrwx', owner: opts.user, group: opts.group, mtime: opts.now(), ov: true })) };
    }
    /** Ajusta atributos (chmod/chown/touch) guardando uma cópia na camada gravável. */
    function setAttr(p, attrs) {
      const node = stat(p);
      if (!node) return { err: 'noent' };
      if (node.ro) return { err: 'ro' };
      const par = stat(dirname(node.path));
      const copyNode = Object.assign({}, node, attrs, { ov: true });
      delete copyNode._k;
      if (node.t === 'd') copyNode.kids = () => {
        const o = {};
        for (const c of list(node) || []) o[c.name] = c;
        return o;
      };
      if (par) put(par, node.name, copyNode);
      return { node: copyNode };
    }

    /** Expande curingas (* ? [..]) segmento a segmento. Devolve null se não há curinga. */
    function glob(cwd, pat) {
      if (!/[*?[]/.test(pat)) return null;
      const absP = isAbs(pat);
      let parts = pat.split(win ? /[\\/]/ : /\//);
      if (win && /^[a-z]:$/i.test(parts[0])) parts = parts.slice(1);
      if (absP && parts[0] === '') parts = parts.slice(1);
      let cur = [{ path: absP ? ROOT : abs(cwd, '.'), disp: absP ? (win ? 'C:\\' : '/') : '' }];
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (part === '' && i === parts.length - 1) { cur = cur.filter((c) => { const n = stat(c.path); return n && n.t === 'd'; }); break; }
        const next = [];
        if (/[*?[]/.test(part)) {
          const re = globRe(part);
          for (const c of cur) {
            const kids = list(c.path);
            if (!kids) continue;
            for (const k of kids) {
              if (k.name.startsWith('.') && !part.startsWith('.')) continue;
              if (re.test(k.name)) next.push({ path: join(c.path, k.name), disp: c.disp + k.name + (i < parts.length - 1 ? SEP : '') });
            }
          }
        } else {
          for (const c of cur) {
            if (part === '.' || part === '..') { next.push({ path: abs(c.path, part), disp: c.disp + part + (i < parts.length - 1 ? SEP : '') }); continue; }
            const p = join(c.path, part);
            if (stat(p, true)) next.push({ path: p, disp: c.disp + part + (i < parts.length - 1 ? SEP : '') });
          }
        }
        cur = next;
      }
      return cur.map((c) => c.disp.replace(new RegExp((win ? '\\\\' : '/') + '$'), '') || c.disp).sort();
    }
    function globRe(part) {
      let re = '';
      for (let i = 0; i < part.length; i++) {
        const ch = part[i];
        if (ch === '*') re += '.*';
        else if (ch === '?') re += '.';
        else if (ch === '[') { const j = part.indexOf(']', i + 1); if (j > i) { re += '[' + part.slice(i + 1, j).replace(/^!/, '^').replace(/\\/g, '\\\\') + ']'; i = j; } else re += '\\['; }
        else re += ch.replace(/[.+^${}()|\\]/g, '\\$&');
      }
      return new RegExp('^' + re + '$', win ? 'i' : '');
    }

    return { win, SEP, ROOT, abs, isAbs, dirname, basename, stat, list, read, size, write, mkdir, remove, copy, link, setAttr, glob, globRe, each, join };
  }

  T.vfs = { make, D, F, L };
})();

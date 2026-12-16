/**
 * Motor do PowerShell 5.1 (subconjunto fiel) usado pelos servidores Windows.
 *
 * Linguagem: tokens e parser de verdade — pipelines de objetos, variáveis ($x,
 * $env:X, $_), strings expansíveis, $(...), @(...), @{...}, scriptblocks,
 * operadores (-eq -like -match -gt -and -f -replace -split -join ..), membros
 * ($a.Name, $s.ToUpper()), tipos ([math]::Round, [int]), if/foreach,
 * redirecionamentos (> >> 2>$null 2>&1) e erros no formato do console
 * ("At line:1 char:1", CategoryInfo, FullyQualifiedErrorId).
 *
 * Cmdlets genéricos: Where-Object, ForEach-Object, Select-Object, Sort-Object,
 * Group-Object, Measure-Object, Format-Table/List/Wide, Out-*, Get-Member,
 * Write-*, Get-Command, Get-Help, Get-Alias, Get-History, Get-Date, variáveis...
 * Os cmdlets do Windows (arquivos, processos, rede, Hyper-V) vêm de windows.js.
 */
(function () {
  const T = DCT.term;
  const { pad, lpad, hash, z2 } = T;
  const W = 120;
  const lower = (a) => String(a == null ? '' : a).toLowerCase();

  // =====================================================================
  // Objetos
  // =====================================================================
  function obj(type, props, hidden) {
    const o = Object.assign({}, props);
    Object.defineProperty(o, '__t', { value: type, writable: true });
    if (hidden) for (const k of Object.keys(hidden)) Object.defineProperty(o, k, { value: hidden[k], writable: true });
    return o;
  }
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  function typeName(v) {
    if (v == null) return 'null';
    if (typeof v === 'string') return 'System.String';
    if (typeof v === 'boolean') return 'System.Boolean';
    if (typeof v === 'number') return Number.isInteger(v) ? (Math.abs(v) < 2147483648 ? 'System.Int32' : 'System.Int64') : 'System.Double';
    if (Array.isArray(v)) return 'System.Object[]';
    return v.__t || 'System.Management.Automation.PSCustomObject';
  }
  const props = (o) => (isObj(o) ? Object.keys(o) : []);

  // Datas (relógio do jogo)
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const DOW3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const h12 = (hh) => ((hh + 11) % 12) + 1;
  const ampm = (hh) => (hh < 12 ? 'AM' : 'PM');
  const dShort = (k) => k.M + '/' + k.D + '/' + k.Y;
  const tShort = (k) => h12(k.hh) + ':' + z2(k.mm) + ' ' + ampm(k.hh);
  const tLong = (k) => h12(k.hh) + ':' + z2(k.mm) + ':' + z2(k.ss) + ' ' + ampm(k.hh);
  const dowOf = (k) => (k.dow && DOW3.includes(k.dow) ? DOW3.indexOf(k.dow) : new Date(Date.UTC(k.Y, k.M - 1, k.D)).getUTCDay());
  const dLong = (k) => DAYS[dowOf(k)] + ', ' + MONTHS[k.M - 1] + ' ' + k.D + ', ' + k.Y;
  const kOf = (h, s) => T.clock(Math.max(0, Math.floor(h)), s || 0);
  function kFromMtime(m) {
    if (Array.isArray(m)) return { Y: m[0], M: m[1], D: m[2], hh: m[3], mm: m[4], ss: 0 };
    return kOf(m == null ? 0 : m, hash('m' + m) % 3600);
  }
  const kNum = (k) => ((((k.Y * 12 + k.M) * 31 + k.D) * 24 + k.hh) * 60 + k.mm) * 60 + k.ss;
  function mkDateK(k) {
    const doy = Math.floor((Date.UTC(k.Y, k.M - 1, k.D) - Date.UTC(k.Y, 0, 1)) / 86400000) + 1;
    const o = obj('System.DateTime', { DisplayHint: 'DateTime', Date: dShort(k) + ' 12:00:00 AM', Day: k.D, DayOfWeek: DAYS[dowOf(k)], DayOfYear: doy, Hour: k.hh, Kind: 'Local', Millisecond: 0, Minute: k.mm, Month: k.M, Second: k.ss, Ticks: kNum(k) * 10000000, TimeOfDay: z2(k.hh) + ':' + z2(k.mm) + ':' + z2(k.ss), Year: k.Y, DateTime: dLong(k) + ' ' + tLong(k) }, { __k: k });
    Object.defineProperty(o, 'valueOf', { value: () => kNum(k) });
    return o;
  }
  const mkDate = (hour, sec) => mkDateK(kOf(hour, sec));
  function shiftDate(k, secs) {
    const base = Date.UTC(k.Y, k.M - 1, k.D, k.hh, k.mm, k.ss) + secs * 1000;
    const d = new Date(base);
    return mkDateK({ Y: d.getUTCFullYear(), M: d.getUTCMonth() + 1, D: d.getUTCDate(), hh: d.getUTCHours(), mm: d.getUTCMinutes(), ss: d.getUTCSeconds() });
  }
  function fmtDate(k, f) {
    const s = k.Y + '-' + z2(k.M) + '-' + z2(k.D) + 'T' + z2(k.hh) + ':' + z2(k.mm) + ':' + z2(k.ss);
    const std = { d: dShort(k), D: dLong(k), t: tShort(k), T: tLong(k), g: dShort(k) + ' ' + tShort(k), G: dShort(k) + ' ' + tLong(k), s, u: s.replace('T', ' ') + 'Z', o: s + '.0000000-03:00', O: s + '.0000000-03:00', f: dLong(k) + ' ' + tShort(k), F: dLong(k) + ' ' + tLong(k), M: MONTHS[k.M - 1] + ' ' + k.D, m: MONTHS[k.M - 1] + ' ' + k.D, y: MONTHS[k.M - 1] + ' ' + k.Y, Y: MONTHS[k.M - 1] + ' ' + k.Y, r: DOW3[dowOf(k)] + ', ' + z2(k.D) + ' ' + MONTHS[k.M - 1].slice(0, 3) + ' ' + k.Y + ' ' + z2(k.hh) + ':' + z2(k.mm) + ':' + z2(k.ss) + ' GMT' };
    if (f.length === 1 && std[f] != null) return std[f];
    return f.replace(/yyyy|yy|MMMM|MMM|MM|M|dddd|ddd|dd|d|HH|H|hh|h|mm|m|ss|s|tt|fff|ff|f|zzz|zz|K|"[^"]*"|'[^']*'|\\./g, (t) => {
      switch (t) {
        case 'yyyy': return String(k.Y); case 'yy': return String(k.Y).slice(2);
        case 'MMMM': return MONTHS[k.M - 1]; case 'MMM': return MONTHS[k.M - 1].slice(0, 3); case 'MM': return z2(k.M); case 'M': return String(k.M);
        case 'dddd': return DAYS[dowOf(k)]; case 'ddd': return DOW3[dowOf(k)]; case 'dd': return z2(k.D); case 'd': return String(k.D);
        case 'HH': return z2(k.hh); case 'H': return String(k.hh); case 'hh': return z2(h12(k.hh)); case 'h': return String(h12(k.hh));
        case 'mm': return z2(k.mm); case 'm': return String(k.mm); case 'ss': return z2(k.ss); case 's': return String(k.ss);
        case 'tt': return ampm(k.hh); case 'fff': return '000'; case 'ff': return '00'; case 'f': return '0';
        case 'zzz': return '-03:00'; case 'zz': return '-03'; case 'K': return '-03:00';
        default: return t.startsWith('\\') ? t[1] : t.slice(1, -1);
      }
    });
  }
  function uFormat(k, f) {
    return f.replace(/%([a-zA-Z%])/g, (m, x) => ({ Y: k.Y, y: String(k.Y).slice(2), m: z2(k.M), d: z2(k.D), e: String(k.D).padStart(2, ' '), H: z2(k.hh), I: z2(h12(k.hh)), M: z2(k.mm), S: z2(k.ss), p: ampm(k.hh), A: DAYS[dowOf(k)], a: DOW3[dowOf(k)], B: MONTHS[k.M - 1], b: MONTHS[k.M - 1].slice(0, 3), h: MONTHS[k.M - 1].slice(0, 3), Z: '-03', z: '-0300', j: String(mkDateK(k).DayOfYear).padStart(3, '0'), u: dowOf(k) || 7, w: dowOf(k), s: Math.floor(Date.UTC(k.Y, k.M - 1, k.D, k.hh + 3, k.mm, k.ss) / 1000), D: z2(k.M) + '/' + z2(k.D) + '/' + String(k.Y).slice(2), F: k.Y + '-' + z2(k.M) + '-' + z2(k.D), T: z2(k.hh) + ':' + z2(k.mm) + ':' + z2(k.ss), R: z2(k.hh) + ':' + z2(k.mm), c: DOW3[dowOf(k)] + ' ' + MONTHS[k.M - 1].slice(0, 3) + ' ' + String(k.D).padStart(2, ' ') + ' ' + z2(k.hh) + ':' + z2(k.mm) + ':' + z2(k.ss) + ' ' + k.Y, n: '\n', t: '\t', '%': '%' }[x] ?? m));
  }
  /** TimeSpan no formato do .NET: [d.]hh:mm:ss[.fffffff] */
  function timeSpan(secs, frac) {
    secs = Math.max(0, secs);
    const d = Math.floor(secs / 86400), h = Math.floor(secs / 3600) % 24, m = Math.floor(secs / 60) % 60, s = Math.floor(secs) % 60;
    return (d ? d + '.' : '') + z2(h) + ':' + z2(m) + ':' + z2(s) + (frac ? '.' + String(frac).padStart(7, '0').slice(0, 7) : '');
  }
  function timeSpanObj(secs) {
    const ms = Math.round(secs * 1000);
    return obj('System.TimeSpan', { Days: Math.floor(secs / 86400), Hours: Math.floor(secs / 3600) % 24, Minutes: Math.floor(secs / 60) % 60, Seconds: Math.floor(secs) % 60, Milliseconds: ms % 1000, Ticks: ms * 10000, TotalDays: secs / 86400, TotalHours: secs / 3600, TotalMinutes: secs / 60, TotalSeconds: secs, TotalMilliseconds: ms }, { __str: timeSpan(secs, (ms % 1000) * 10000) });
  }

  // =====================================================================
  // Valores
  // =====================================================================
  function fmtNumber(v) {
    if (!isFinite(v)) return isNaN(v) ? 'NaN' : v > 0 ? '∞' : '-∞';
    if (Number.isInteger(v)) return String(v);
    let s = String(parseFloat(v.toPrecision(15)));
    if (/e/.test(s)) s = v.toExponential(14).replace(/\.?0+e/, 'E').replace(/E\+?(-?)(\d)$/, 'E$10$2');
    return s;
  }
  function fmtValue(v) {
    if (v == null) return '';
    if (typeof v === 'boolean') return v ? 'True' : 'False';
    if (typeof v === 'number') return fmtNumber(v);
    if (typeof v === 'string') return v;
    if (Array.isArray(v)) return v.map(fmtValue).join(' ');
    if (v.__t === 'System.DateTime') return dShort(v.__k) + ' ' + tLong(v.__k);
    if (v.__str != null) return v.__str;
    if (v.__ht) return 'System.Collections.Hashtable';
    if (v.__t === 'System.Management.Automation.ScriptBlock') return v.src;
    if (v.__t === 'System.Management.Automation.PSCustomObject' || /^Selected\./.test(v.__t)) return '@{' + Object.keys(v).map((k) => k + '=' + fmtValue(v[k])).join('; ') + '}';
    return v.__t;
  }
  /** Valor dentro de uma célula de tabela/lista (arrays viram {a, b}). */
  function fmtCell(v) {
    if (Array.isArray(v)) { const s = '{' + v.slice(0, 4).map(fmtCell).join(', ') + (v.length > 4 ? '...' : '') + '}'; return s; }
    return fmtValue(v);
  }
  function getProp(o, name) {
    if (o == null) return null;
    const ln = lower(name);
    if (Array.isArray(o)) {
      if (ln === 'count' || ln === 'length' || ln === 'longlength') return o.length;
      const r = [];
      for (const x of o) { const v = getProp(x, name); if (v == null) continue; if (Array.isArray(v)) r.push(...v); else r.push(v); }
      return r.length ? (r.length === 1 && o.length === 1 ? r[0] : r) : null;
    }
    if (typeof o === 'string') return ln === 'length' ? o.length : ln === 'count' ? 1 : null;
    if (typeof o !== 'object') return ln === 'count' ? 1 : null;
    if (o.__ht) { if (ln === 'count') return Object.keys(o).length; if (ln === 'keys') return Object.keys(o); if (ln === 'values') return Object.values(o); }
    const k = Object.getOwnPropertyNames(o).find((x) => !x.startsWith('__') && x.toLowerCase() === ln);
    if (k) return o[k];
    if (o.__alias && o.__alias[ln]) return getProp(o, o.__alias[ln]);
    if (ln === 'count' || ln === 'length') return 1;
    if (ln === 'psobject') return obj('System.Management.Automation.PSObject', { Properties: Object.keys(o), TypeNames: [o.__t] });
    return null;
  }
  const toList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
  const unwrap = (a) => (a.length === 0 ? null : a.length === 1 ? a[0] : a);
  function truthy(v) {
    if (v == null) return false;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0;
    if (typeof v === 'string') return v.length > 0;
    if (Array.isArray(v)) return v.length > 1 || (v.length === 1 && truthy(v[0]));
    return true;
  }
  const isNumStr = (s) => typeof s === 'string' && s.trim() !== '' && !isNaN(Number(s.trim()));
  function toNum(v, R) {
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (v == null) return 0;
    if (isObj(v) && v.__t === 'System.DateTime') return v.valueOf();
    const s = fmtValue(v).trim();
    if (/^-?(0x[0-9a-f]+|\d*\.?\d+(e[+-]?\d+)?)(kb|mb|gb|tb)?$/i.test(s)) {
      const m = /^(-?)(0x[0-9a-f]+|\d*\.?\d+(?:e[+-]?\d+)?)(kb|mb|gb|tb)?$/i.exec(s);
      let n = /^0x/i.test(m[2]) ? parseInt(m[2], 16) : parseFloat(m[2]);
      if (m[3]) n *= Math.pow(1024, ['kb', 'mb', 'gb', 'tb'].indexOf(m[3].toLowerCase()) + 1);
      return m[1] ? -n : n;
    }
    void R;
    throw rtErr('Cannot convert value "' + s + '" to type "System.Int32". Error: "Input string was not in a correct format."', 'InvalidArgument: (:) [], RuntimeException', 'InvalidCastFromStringToInteger');
  }
  function eqLoose(a, b, cs) {
    if (a == null || b == null) return a == null && b == null;
    if (typeof a === 'number') { if (typeof b === 'number') return a === b; return isNumStr(fmtValue(b)) && a === Number(fmtValue(b)); }
    if (typeof a === 'boolean') return a === truthy(b);
    if (isObj(a) && a.__t === 'System.DateTime') return a.valueOf() === toNum(b);
    const x = fmtValue(a), y = fmtValue(b);
    return cs ? x === y : x.toLowerCase() === y.toLowerCase();
  }
  function cmpVals(a, b, cs) {
    if (a == null && b == null) return 0;
    if (a == null) return -1;
    if (b == null) return 1;
    if (typeof a === 'number' || (isObj(a) && a.__t === 'System.DateTime')) {
      const x = toNumSafe(a), y = toNumSafe(b);
      if (!isNaN(x) && !isNaN(y)) return x - y;
    }
    if (typeof a === 'boolean') return (a ? 1 : 0) - (truthy(b) ? 1 : 0);
    const x = fmtValue(a), y = fmtValue(b);
    if (cs) return x < y ? -1 : x > y ? 1 : 0;
    return x.localeCompare(y, 'en', { sensitivity: 'base', numeric: false }) || (x < y ? -1 : x > y ? 1 : 0);
  }
  function toNumSafe(v) { try { return toNum(v); } catch (e) { return NaN; } }
  function wildRe(p, cs) {
    let re = '';
    for (let i = 0; i < p.length; i++) {
      const ch = p[i];
      if (ch === '*') re += '.*';
      else if (ch === '?') re += '.';
      else if (ch === '[') { const j = p.indexOf(']', i + 1); if (j > i) { re += '[' + p.slice(i + 1, j).replace(/\\/g, '\\\\') + ']'; i = j; } else re += '\\['; }
      else if (ch === '`' && i + 1 < p.length) { re += p[i + 1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); i++; }
      else re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    return new RegExp('^' + re + '$', cs ? '' : 'i');
  }
  const hasWild = (s) => /[*?[]/.test(String(s));
  function bankers(n) { const f = Math.floor(n); const d = n - f; if (d > 0.5) return f + 1; if (d < 0.5) return f; return f % 2 === 0 ? f : f + 1; }
  function roundTo(n, d) { const m = Math.pow(10, d || 0); return bankers(n * m) / m; }

  // Formatação composta (-f e .ToString)
  function formatNum(v, spec) {
    const m = /^([NnFfDdPpXxCcEeGg])(\d*)$/.exec(spec);
    if (m) {
      const d = m[2] === '' ? null : +m[2];
      const loc = (x, n) => x.toLocaleString('en-US', { minimumFractionDigits: n, maximumFractionDigits: n });
      switch (m[1].toUpperCase()) {
        case 'N': return loc(v, d == null ? 2 : d);
        case 'F': return v.toFixed(d == null ? 2 : d);
        case 'D': return (v < 0 ? '-' : '') + String(Math.abs(Math.trunc(v))).padStart(d || 0, '0');
        case 'P': return loc(v * 100, d == null ? 2 : d) + ' %';
        case 'X': { const s = Math.trunc(v).toString(16); return (m[1] === 'X' ? s.toUpperCase() : s).padStart(d || 0, '0'); }
        case 'C': return '$' + loc(v, d == null ? 2 : d);
        case 'E': return v.toExponential(d == null ? 6 : d).toUpperCase().replace(/E([+-])(\d)$/, 'E$1' + '00$2').replace(/E([+-])(\d\d)$/, 'E$10$2');
        case 'G': return fmtNumber(v);
      }
    }
    const [ip, fp = ''] = spec.split('.');
    const minD = fp.replace(/[^0]/g, '').length, maxD = fp.replace(/[^0#]/g, '').length;
    let s = ip.includes(',') ? v.toLocaleString('en-US', { minimumFractionDigits: minD, maximumFractionDigits: maxD }) : Number(v.toFixed(maxD)).toFixed(Math.max(minD, Math.min(maxD, (String(Number(v.toFixed(maxD))).split('.')[1] || '').length)));
    const minI = ip.replace(/[^0]/g, '').length;
    if (minI > 1) s = s.replace(/^(-?)(\d+)/, (x, sg, n) => sg + n.padStart(minI, '0'));
    if (spec.endsWith('%')) s = s + '%';
    return s;
  }
  function formatStr(fmt, args) {
    return String(fmt).replace(/\{\{|\}\}|\{(\d+)(?:,(-?\d+))?(?::([^}]*))?\}/g, (m, i, al, spec) => {
      if (m === '{{') return '{';
      if (m === '}}') return '}';
      const v = args[+i];
      let s = spec ? (typeof v === 'number' ? formatNum(v, spec) : isObj(v) && v.__t === 'System.DateTime' ? fmtDate(v.__k, spec) : fmtValue(v)) : fmtValue(v);
      if (al) { const n = +al; s = n < 0 ? pad(s, -n) : lpad(s, n); }
      return s;
    });
  }

  // =====================================================================
  // Erros
  // =====================================================================
  function rtErr(msg, cat, id) { return { rt: true, msg, cat, id }; }
  function perr(msg, tok, id) { return { parse: true, msg, pos: tok ? tok.pos : 0, end: tok ? Math.max(tok.end || 0, (tok.pos || 0) + 1) : 1, id }; }
  const catInfo = (kind, target, cmd, exc) => kind + ': (' + (target == null ? ':' : target + ':String') + ') [' + (cmd || '') + '], ' + exc;
  function fqName(cmd) {
    const sp = CMD[lower(cmd)];
    if (sp && sp.fq != null) return sp.fq;
    const mod = (sp && sp.mod) || 'Microsoft.PowerShell.Commands';
    return mod + '.' + String(sp ? sp.name : cmd).replace('-', '') + (/HyperV/.test(mod) ? '' : 'Command');
  }
  function errLines(R, rec, node) {
    const src = String(R.src).split('\n')[0];
    const pos = rec.pos != null ? rec.pos : node ? node.pos : 0;
    let end = rec.end != null ? rec.end : node ? node.end : pos + 1;
    end = Math.max(pos + 1, Math.min(end, src.length));
    const out = [];
    const msg = String(rec.msg).split('\n');
    if (!rec.parse) out.push((rec.cmd ? rec.cmd + ' : ' : '') + msg[0], ...msg.slice(1));
    out.push('At line:1 char:' + (pos + 1), '+ ' + src, '+ ' + ' '.repeat(pos) + '~'.repeat(end - pos));
    if (rec.parse) out.push(...msg);
    const fq = rec.id + (rec.cmd && rec.fq !== false && !/,/.test(rec.id) ? ',' + fqName(rec.cmd) : '');
    out.push('    + CategoryInfo          : ' + rec.cat, '    + FullyQualifiedErrorId : ' + fq, ' ');
    return out.map((t) => ({ t, c: 'err' }));
  }
  function emitErr(R, rec, node) {
    R.ps.errors.unshift(obj('System.Management.Automation.ErrorRecord', { Exception: rec.msg, CategoryInfo: rec.cat, FullyQualifiedErrorId: rec.id }, { __str: rec.msg }));
    if (R.ps.errors.length > 256) R.ps.errors.length = 256;
    const lines = errLines(R, rec, node);
    if (R.errSink) { if (R.errSink.merge) R.errSink.recs.push(obj('System.Management.Automation.ErrorRecord', { Exception: rec.msg }, { __str: rec.msg, __lines: lines })); else R.errSink.lines.push(rec.msg); return; }
    R.display.push(...lines);
  }

  // =====================================================================
  // Léxico
  // =====================================================================
  const VALT = new Set(['var', 'str', 'num', ')', ']', 'member', '}']);
  function lex(src) {
    const toks = [];
    const n = src.length;
    let i = 0;
    const braces = [];
    const prevVal = () => { const p = toks[toks.length - 1]; return !!p && VALT.has(p.t); };
    while (i < n) {
      let sp = false;
      while (i < n && (src[i] === ' ' || src[i] === '\t' || src[i] === '\r')) { i++; sp = true; }
      if (i >= n) break;
      const st = i, ch = src[i], rest = src.slice(i);
      const push = (t, v, len, ex) => { toks.push(Object.assign({ t, v, pos: st, end: st + len, sp }, ex)); i = st + len; };
      let m;
      if (ch === '#') { if (rest.startsWith('<#')) { const j = src.indexOf('#>', i + 2); i = j < 0 ? n : j + 2; continue; } break; }
      if (ch === '`' && (src[i + 1] === '\n' || i + 1 >= n)) { i += 2; continue; }
      if (ch === '\n' || ch === ';') { push(';', ch, 1); continue; }
      if (rest.startsWith('&&') || rest.startsWith('||')) { push('badsep', rest.slice(0, 2), 2); continue; }
      if ((m = /^(2>&1|\*>&1|[2*]?>>|[2*]>|>)/.exec(rest))) { push('redir', m[1], m[1].length); continue; }
      if (ch === '<' && !rest.startsWith('<#')) { push('badredir', '<', 1); continue; }
      if (ch === '|') { push('|', ch, 1); continue; }
      if (ch === '(' || ch === ')' || ch === ',') { push(ch, ch, 1); continue; }
      if (ch === '{') { braces.push('b'); push('{', ch, 1); continue; }
      if (ch === '}') { braces.pop(); push('}', ch, 1); continue; }
      if (ch === '@' && src[i + 1] === '(') { push('@(', '@(', 2); continue; }
      if (ch === '@' && src[i + 1] === '{') { braces.push('h'); push('@{', '@{', 2); continue; }
      if (ch === '$' && src[i + 1] === '(') { push('$(', '$(', 2); continue; }
      if (ch === '$' && (m = /^\$(\{[^}]*\}|(?:env|global|script|local|using|private|variable):[A-Za-z_][\w]*|[A-Za-z_][\w]*|[_?$^])/i.exec(rest))) { push('var', m[1].replace(/^\{|\}$/g, ''), m[0].length); continue; }
      if (ch === "'" || ch === '\u2018' || ch === '\u2019') {
        let j = i + 1, s = '';
        for (;;) {
          if (j >= n) throw perr("The string is missing the terminator: '.", { pos: st, end: n }, 'TerminatorExpectedAtEndOfString');
          if (src[j] === "'" || src[j] === '\u2019') { if (src[j + 1] === "'") { s += "'"; j += 2; continue; } break; }
          s += src[j++];
        }
        push('str', s, j + 1 - st, { x: false });
        continue;
      }
      if (ch === '"' || ch === '\u201c') {
        let j = i + 1, s = '', depth = 0;
        for (;;) {
          if (j >= n) throw perr('The string is missing the terminator: ".', { pos: st, end: n }, 'TerminatorExpectedAtEndOfString');
          const c = src[j];
          if (c === '`' && j + 1 < n) { s += c + src[j + 1]; j += 2; continue; }
          if (c === '$' && src[j + 1] === '(') { depth++; s += '$('; j += 2; continue; }
          if (depth && c === '(') { depth++; s += c; j++; continue; }
          if (depth && c === ')') { depth--; s += c; j++; continue; }
          if ((c === '"' || c === '\u201d') && !depth) { if (src[j + 1] === '"') { s += '`"'; j += 2; continue; } break; }
          s += c; j++;
        }
        push('str', s, j + 1 - st, { x: true });
        continue;
      }
      if (rest.startsWith('..') && prevVal()) { push('..', '..', 2); continue; }
      if (ch === '.' && prevVal() && !sp && (m = /^\.([A-Za-z_][\w]*)/.exec(rest))) { push('member', m[1], m[0].length); continue; }
      if (rest.startsWith('::') && (m = /^::([A-Za-z_]\w*)/.exec(rest))) { push('static', m[1], m[0].length); continue; }
      if (ch === '[' && prevVal() && !sp) { push('[', ch, 1); continue; }
      if (ch === '[' && (m = /^\[([A-Za-z_][\w.`]*(?:\[\])?)\]/.exec(rest))) { push('type', m[1], m[0].length); continue; }
      if (ch === ']') { push(']', ch, 1); continue; }
      const inHash = braces[braces.length - 1] === 'h';
      if ((m = /^([+\-*/%]?=)(?!=)/.exec(rest)) && (prevVal() || (inHash && m[1] === '='))) { push('assign', m[1], m[1].length); continue; }
      if (ch === '!' && src[i + 1] !== '=') { push('!', '!', 1); continue; }
      if ((m = /^(-?)(0x[0-9a-f]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?)(kb|mb|gb|tb|pb)?(?=$|[\s;|)}\],=*/%]|[+-](?!\d)|\.\.|\.[A-Za-z_])/i.exec(rest)) && (!m[1] || !prevVal())) {
        let v = /^0x/i.test(m[2]) ? parseInt(m[2], 16) : parseFloat(m[2]);
        if (m[3]) v *= Math.pow(1024, ['kb', 'mb', 'gb', 'tb', 'pb'].indexOf(m[3].toLowerCase()) + 1);
        if (m[1]) v = -v;
        push('num', v, m[0].length);
        continue;
      }
      if (ch === '-' && (m = /^-([A-Za-z_?][\w]*)(:?)/.exec(rest))) { push('param', m[1], m[0].length, { colon: !!m[2] }); continue; }
      if ('+-*/%'.includes(ch) && (prevVal() || /\s/.test(src[i + 1] || ' '))) { push('op', ch, 1); continue; }
      // palavra (bareword): termina em espaço ou separador; chaves só no meio de nomes
      let j = i, depth = 0;
      while (j < n) {
        const c = src[j];
        if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '|' || c === ';' || c === '(' || c === ')' || c === ',' || c === '>') break;
        if (inHash && c === '=') break;
        if (c === '{') { if (j > i && /[A-Za-z0-9]/.test(src.slice(i, j))) { depth++; j++; continue; } break; }
        if (c === '}') { if (depth) { depth--; j++; continue; } break; }
        j++;
      }
      if (j === i) j = i + 1;
      push('word', src.slice(i, j), j - i);
    }
    return toks;
  }
  const tokText = (t) => (t.t === 'eof' ? '' : t.t === 'str' ? (t.x ? '"' + t.v + '"' : "'" + t.v + "'") : t.t === 'var' ? '$' + t.v : t.t === 'param' ? '-' + t.v : t.t === 'member' ? '.' + t.v : String(t.v));

  // =====================================================================
  // Parser
  // =====================================================================
  const CMP_OPS = ['eq', 'ne', 'gt', 'ge', 'lt', 'le', 'like', 'notlike', 'match', 'notmatch', 'contains', 'notcontains', 'in', 'notin', 'replace', 'split', 'join', 'is', 'isnot', 'as', 'f'];
  const isCmp = (v) => { const l = lower(v); return CMP_OPS.includes(l) || (/^[ci]/.test(l) && CMP_OPS.includes(l.slice(1)) && !['f', 'is', 'isnot', 'as', 'join'].includes(l.slice(1))); };
  function parse(src) {
    const toks = lex(src);
    let p = 0;
    let nc = false;
    const EOF = { t: 'eof', pos: src.length, end: src.length + 1 };
    const peek = (k) => toks[p + (k || 0)] || EOF;
    const next = () => toks[p++] || EOF;
    const last = () => toks[p - 1] || EOF;
    const MISS = { ')': ["Missing closing ')' in expression.", 'MissingEndParenthesisInExpression'], '}': ["Missing closing '}' in statement block or type definition.", 'MissingEndCurlyBrace'], ']': ["Missing ']' after array index expression.", 'MissingEndSquareBracket'], '(': ["Missing '(' after 'if' in if statement.", 'MissingOpenParenthesisInIfStatement'], '{': ["Missing statement block after if ( condition ).", 'MissingEndCurlyBrace'] };
    function expect(tt) {
      const t = peek();
      if (t.t !== tt) { const [m, id] = MISS[tt] || ["Unexpected token '" + tokText(t) + "' in expression or statement.", 'UnexpectedToken']; throw perr(m, t.t === 'eof' ? { pos: Math.max(0, src.length), end: src.length + 1 } : t, id); }
      return next();
    }
    function statements(stops) {
      const list = [];
      for (;;) {
        while (peek().t === ';') p++;
        const t = peek();
        if (t.t === 'eof' || stops.includes(t.t)) break;
        list.push(statement());
        const n = peek();
        if (n.t === 'badsep') throw perr("The token '" + n.v + "' is not a valid statement separator in this version.", n, 'InvalidEndOfLine');
        if (n.t === 'badredir') throw perr("The '<' operator is reserved for future use.", n, 'RedirectionNotSupported');
        if (n.t !== ';' && n.t !== 'eof' && !stops.includes(n.t)) throw perr("Unexpected token '" + tokText(n) + "' in expression or statement.", n, 'UnexpectedToken');
      }
      return list;
    }
    function block() {
      const o = expect('{');
      const ss = statements(['}']);
      const c = expect('}');
      return { ss, src: src.slice(o.pos + 1, c.pos).trim() };
    }
    function skipNl() { while (peek().t === ';' && peek().v === '\n') p++; }
    function statement() {
      const t = peek();
      if (t.t === 'word') {
        const w = lower(t.v);
        if (w === 'if') {
          p++;
          const clauses = [];
          expect('(');
          const c0 = pipeline(); expect(')');
          clauses.push({ cond: c0, body: block() });
          let els = null;
          for (;;) {
            const save = p; skipNl();
            const w2 = peek();
            if (w2.t === 'word' && lower(w2.v) === 'elseif') { p++; expect('('); const cc = pipeline(); expect(')'); clauses.push({ cond: cc, body: block() }); continue; }
            if (w2.t === 'word' && lower(w2.v) === 'else') { p++; els = block(); break; }
            p = save; break;
          }
          return { k: 'if', clauses, els, pos: t.pos, end: last().end };
        }
        if ((w === 'foreach' || w === 'for') && peek(1).t === '(') {
          p++; expect('(');
          if (w === 'for') throw perr('(o laço for (;;) não é simulado: use foreach ($x in 1..10) { } ou ForEach-Object)', t, 'NotSupported');
          const v = next();
          if (v.t !== 'var') throw perr("Missing variable name after foreach.", v, 'MissingVariableNameAfterForeach');
          const inT = next();
          if (!(inT.t === 'word' && lower(inT.v) === 'in')) throw perr("Missing 'in' after variable in foreach loop.", inT, 'MissingInInForeach');
          const coll = pipeline(); expect(')');
          return { k: 'foreach', v: v.v, coll, body: block(), pos: t.pos, end: last().end };
        }
        if (w === 'exit' || w === 'return' || w === 'break' || w === 'continue') {
          p++;
          let val = null;
          if (!['eof', ';', '}', ')'].includes(peek().t)) val = pipeline();
          return { k: w, val, pos: t.pos, end: last().end };
        }
        if (w === 'throw') { p++; const val = ['eof', ';', '}', ')'].includes(peek().t) ? null : pipeline(); return { k: 'throw', val, pos: t.pos, end: last().end }; }
        if (['function', 'filter', 'while', 'do', 'switch', 'try', 'trap', 'class', 'enum', 'workflow', 'param', 'begin', 'process', 'end'].includes(w) && (peek(1).t === '(' || peek(1).t === '{' || peek(1).t === 'word')) {
          throw perr('(' + t.v + ': esta construção do PowerShell não é simulada no terminal do jogo — use pipelines, if e foreach)', t, 'NotSupported');
        }
      }
      if (t.t === 'var' && peek(1).t === 'assign') {
        p++;
        const op = next().v;
        if (['eof', ';', '}', ')'].includes(peek().t)) throw perr("You must provide a value expression following the '" + op + "' operator.", peek(), 'ExpectedValueExpression');
        const value = statement();
        return { k: 'assign', name: t.v, op, value, pos: t.pos, end: last().end };
      }
      return pipeline();
    }
    function pipeline() {
      const start = peek().pos;
      const elems = [], redirs = [];
      for (;;) {
        elems.push(element(elems.length === 0));
        while (peek().t === 'redir') {
          const r = next();
          let target = null;
          if (r.v !== '2>&1' && r.v !== '*>&1') {
            const tt = next();
            if (!['word', 'str', 'var', 'num'].includes(tt.t)) throw perr('Missing file specification after redirection operator.', r, 'MissingFileSpecification');
            target = tt;
          }
          redirs.push({ op: r.v, target });
        }
        if (peek().t === '|') {
          const bar = next();
          const n = peek();
          if (['eof', ';', '|', ')', '}'].includes(n.t)) throw perr('An empty pipe element is not allowed.', bar, 'EmptyPipeElement');
          continue;
        }
        break;
      }
      return { k: 'pipe', elems, redirs, pos: start, end: last().end };
    }
    function element(first) {
      const t = peek();
      if (t.t === 'word' && (t.v === '&' || t.v === '.') && peek(1).t !== 'eof') {
        p++;
        const n = next();
        const nameNode = n.t === 'word' || n.t === 'str' ? n : null;
        if (!nameNode && n.t !== 'var') throw perr("The ampersand (&) character is not allowed.", t, 'AmpersandNotAllowed');
        return command(n.t === 'var' ? { v: '$' + n.v, dyn: n.v } : { v: n.v }, t.pos);
      }
      if (t.t === 'word' || (t.t === 'op' && t.v === '%')) { p++; return command(t, t.pos); }
      if (!first) throw perr('Expressions are only allowed as the first element of a pipeline.', t, 'ExpressionsMustBeFirstInPipeline');
      const e = expr();
      return { k: 'expr', e, pos: t.pos, end: last().end };
    }
    function command(nameTok, pos) {
      const args = [];
      for (;;) {
        const t = peek();
        if (['eof', ';', '|', ')', '}', 'redir', 'badsep', 'badredir'].includes(t.t)) break;
        if (t.t === 'param') {
          p++;
          const a = { param: t.v, pos: t.pos, end: t.end };
          if (t.colon) { a.value = argValue(); a.colon = true; a.end = last().end; }
          args.push(a);
          continue;
        }
        const st = t.pos;
        const v = argValue();
        args.push({ value: v, pos: st, end: last().end });
      }
      return { k: 'cmd', name: nameTok.v, dyn: nameTok.dyn, args, pos, end: last().end };
    }
    function argValue() {
      const first = argPrimary();
      if (peek().t === ',') { const items = [first]; while (peek().t === ',') { p++; items.push(argPrimary()); } return { k: 'array', items }; }
      return first;
    }
    function argPrimary() {
      const t = peek();
      if (t.t === 'word') { p++; return { k: 'lit', v: t.v, word: true }; }
      if (t.t === 'op' || t.t === '!' || t.t === 'assign' || t.t === '..') { p++; return { k: 'lit', v: String(t.v), word: true }; }
      if (t.t === 'num') { p++; const e = { k: 'lit', v: t.v }; return postfix(e); }
      return postfix(primary());
    }
    function expr() { return logical(); }
    function logical() {
      let l = notExpr();
      while (peek().t === 'param' && ['and', 'or', 'xor'].includes(lower(peek().v))) { const op = lower(next().v); const r = notExpr(); l = { k: 'bin', op, l, r }; }
      return l;
    }
    function notExpr() {
      const t = peek();
      if ((t.t === 'param' && lower(t.v) === 'not') || t.t === '!') { p++; return { k: 'not', e: notExpr() }; }
      if (t.t === 'param' && (lower(t.v) === 'join' || lower(t.v) === 'split')) { p++; return { k: 'ujoin', op: lower(t.v), e: notExpr() }; }
      return compare();
    }
    function compare() {
      let l = comma();
      while (peek().t === 'param' && isCmp(peek().v)) {
        const opT = next();
        const r = comma();
        l = { k: 'cmp', op: lower(opT.v), l, r, pos: opT.pos };
      }
      return l;
    }
    function comma() {
      const first = additive();
      if (nc || peek().t !== ',') return first;
      const items = [first];
      while (peek().t === ',') { p++; items.push(additive()); }
      return { k: 'array', items };
    }
    function additive() {
      let l = mult();
      for (;;) {
        const t = peek();
        if (t.t === 'op' && (t.v === '+' || t.v === '-')) { p++; l = { k: 'arith', op: t.v, l, r: mult() }; } else return l;
      }
    }
    function mult() {
      let l = range();
      for (;;) {
        const t = peek();
        if (t.t === 'op' && '*/%'.includes(t.v)) { p++; l = { k: 'arith', op: t.v, l, r: range() }; } else return l;
      }
    }
    function range() { const l = unary(); if (peek().t === '..') { p++; return { k: 'range', l, r: unary() }; } return l; }
    function unary() {
      const t = peek();
      if (t.t === 'op' && t.v === '-') { p++; return { k: 'neg', e: unary() }; }
      if (t.t === 'op' && t.v === '+') { p++; return unary(); }
      if (t.t === ',' ) { p++; return { k: 'array', items: [unary()] }; }
      if (t.t === 'type' && peek(1).t !== 'static' && !['eof', ';', ')', '}', '|', ',', ']'].includes(peek(1).t) && !(peek(1).t === 'param')) { p++; return { k: 'cast', type: t.v, e: unary() }; }
      return postfix(primary());
    }
    function inner(fn) { const s = nc; nc = false; try { return fn(); } finally { nc = s; } }
    function primary() {
      const t = next();
      switch (t.t) {
        case 'num': return { k: 'lit', v: t.v };
        case 'str': return t.x ? { k: 'xstr', v: t.v } : { k: 'lit', v: t.v };
        case 'var': return { k: 'var', v: t.v };
        case '(': return inner(() => { if (peek().t === ')') { p++; return { k: 'lit', v: null }; } const s = statement(); expect(')'); return { k: 'paren', s }; });
        case '$(': return inner(() => { const ss = statements([')']); expect(')'); return { k: 'sub', ss }; });
        case '@(': return inner(() => { const ss = statements([')']); expect(')'); return { k: 'arr', ss }; });
        case '@{': return inner(() => {
          const entries = [];
          for (;;) {
            while (peek().t === ';') p++;
            if (peek().t === '}') { p++; break; }
            const k = next();
            if (!['word', 'str', 'num'].includes(k.t)) throw perr(k.t === 'eof' ? "Missing closing '}' in statement block or type definition." : "Missing '=' operator after key in hash literal.", k, k.t === 'eof' ? 'MissingEndCurlyBrace' : 'MissingEqualsInHashLiteral');
            const eq = next();
            if (eq.t !== 'assign' || eq.v !== '=') throw perr("Missing '=' operator after key in hash literal.", eq, 'MissingEqualsInHashLiteral');
            entries.push([String(k.v), statement()]);
          }
          return { k: 'hash', entries };
        });
        case '{': return inner(() => { const ss = statements(['}']); const c = expect('}'); return { k: 'sb', ss, src: src.slice(t.pos + 1, c.pos).trim() }; });
        case 'type': return { k: 'type', v: t.v };
        case 'word': throw perr("Unexpected token '" + t.v + "' in expression or statement.", t, 'UnexpectedToken');
        case 'eof': throw perr('You must provide a value expression following this operator.', { pos: src.length, end: src.length + 1 }, 'ExpectedValueExpression');
        default: throw perr("Unexpected token '" + tokText(t) + "' in expression or statement.", t, 'UnexpectedToken');
      }
    }
    function postfix(e) {
      for (;;) {
        const t = peek();
        if (t.t === 'member') {
          p++;
          if (peek().t === '(' && !peek().sp) { p++; e = { k: 'call', o: e, m: t.v, args: callArgs() }; } else e = { k: 'prop', o: e, m: t.v };
          continue;
        }
        if (t.t === 'static') {
          p++;
          if (peek().t === '(' && !peek().sp) { p++; e = { k: 'scall', type: e, m: t.v, args: callArgs() }; } else e = { k: 'sprop', type: e, m: t.v };
          continue;
        }
        if (t.t === '[') { p++; const i = inner(() => expr()); expect(']'); e = { k: 'index', o: e, i }; continue; }
        return e;
      }
    }
    function callArgs() {
      const args = [];
      if (peek().t === ')') { p++; return args; }
      const s = nc; nc = true;
      try {
        for (;;) {
          args.push(logical());
          if (peek().t === ',') { p++; continue; }
          expect(')');
          return args;
        }
      } finally { nc = s; }
    }
    const ss = statements([]);
    return ss;
  }

  // =====================================================================
  // Avaliação
  // =====================================================================
  function getVar(R, name) {
    const ln = lower(name);
    if (ln.startsWith('env:')) { const e = R.envVars(); const k = Object.keys(e).find((x) => x.toLowerCase() === ln.slice(4)); return k ? e[k] : null; }
    const plain = ln.replace(/^(global|script|local|private|using|variable):/, '');
    switch (plain) {
      case 'true': return true;
      case 'false': return false;
      case 'null': return null;
      case '_': case 'psitem': return R.under.length ? R.under[R.under.length - 1] : null;
      case '?': return R.ps.lastOk;
      case 'lastexitcode': return R.ps.lastExit;
      case 'error': return R.ps.errors.slice();
      case 'matches': return R.ps.matches || null;
      case 'args': case 'input': return [];
      case 'pwd': return obj('System.Management.Automation.PathInfo', { Drive: 'C', Provider: 'Microsoft.PowerShell.Core\\FileSystem', ProviderPath: R.env.ctx.cwd, Path: R.env.ctx.cwd }, { __str: R.env.ctx.cwd });
      default: break;
    }
    if (R.auto && R.auto[plain] !== undefined) return typeof R.auto[plain] === 'function' ? R.auto[plain]() : R.auto[plain];
    return Object.prototype.hasOwnProperty.call(R.ps.vars, plain) ? R.ps.vars[plain] : null;
  }
  const READONLY = ['true', 'false', 'null', '?', 'pid', 'host', 'pshome', 'psversiontable', 'home', 'shellid', 'executioncontext'];
  function setVar(R, name, v) {
    const ln = lower(name);
    if (ln.startsWith('env:')) { R.ps.envSet[name.slice(4)] = v == null ? null : fmtValue(v); return; }
    const plain = ln.replace(/^(global|script|local|private|variable):/, '');
    if (READONLY.includes(plain)) throw rtErr('Cannot overwrite variable ' + plain + ' because it is read-only or constant.', 'WriteError: (' + plain + ':String) [], SessionStateUnauthorizedAccessException', 'VariableNotWritable');
    if (plain === '_' || plain === 'psitem') { if (R.under.length) R.under[R.under.length - 1] = v; return; }
    R.ps.vars[plain] = v;
  }
  function expandString(R, s) {
    let out = '', i = 0;
    while (i < s.length) {
      const c = s[i];
      if (c === '`' && i + 1 < s.length) { const e = s[i + 1]; const map = { n: '\n', t: '\t', r: '', 0: '', a: '', b: '', f: '', v: '', e: '' }; out += map[e] != null ? map[e] : e; i += 2; continue; }
      if (c === '$' && s[i + 1] === '(') {
        let d = 0, j = i + 1;
        for (; j < s.length; j++) { if (s[j] === '(') d++; else if (s[j] === ')') { d--; if (!d) break; } }
        const v = runInner(R, s.slice(i + 2, j));
        out += v.map(fmtValue).join(' ');
        i = j + 1;
        continue;
      }
      const m = /^\$(\{[^}]*\}|(?:env|global|script|local):[A-Za-z_]\w*|[A-Za-z_]\w*|[_?$^])/i.exec(s.slice(i));
      if (m) { const v = getVar(R, m[1].replace(/^\{|\}$/g, '')); out += Array.isArray(v) ? v.map(fmtValue).join(' ') : fmtValue(v); i += m[0].length; continue; }
      out += c; i++;
    }
    return out;
  }
  function runInner(R, src) { const ss = parse(src); return runBlock(R, ss); }
  function sbObj(e) { return obj('System.Management.Automation.ScriptBlock', { Ast: e.src }, { __sb: e, __str: e.src }); }
  function runSB(R, sb, under) {
    if (!sb || !sb.__sb) return toList(sb);
    if (under !== undefined) R.under.push(under);
    try { return runBlock(R, sb.__sb.ss); } finally { if (under !== undefined) R.under.pop(); }
  }
  function evalArg(R, v) {
    if (v.k === 'lit' && v.word) return /\$/.test(v.v) ? expandString(R, v.v) : v.v;
    if (v.k === 'array') return v.items.map((x) => evalArg(R, x));
    return evalExpr(R, v);
  }
  function evalExpr(R, e) {
    switch (e.k) {
      case 'lit': return e.v;
      case 'xstr': return expandString(R, e.v);
      case 'var': return getVar(R, e.v);
      case 'paren': return unwrap(runStatement(R, e.s, true));
      case 'sub': return unwrap(runBlock(R, e.ss));
      case 'arr': return runBlock(R, e.ss);
      case 'array': return e.items.map((x) => evalExpr(R, x));
      case 'hash': { const o = obj('System.Collections.Hashtable', {}, { __ht: true }); for (const [k, s] of e.entries) o[k] = unwrap(runStatement(R, s, true)); return o; }
      case 'sb': return sbObj(e);
      case 'type': return typeLit(e.v);
      case 'prop': {
        const o = evalExpr(R, e.o);
        if (isObj(o) && o.__type) return staticGet(R, o.__type, e.m);
        return getProp(o, e.m);
      }
      case 'call': return callMethod(R, evalExpr(R, e.o), e.m, e.args.map((a) => evalExpr(R, a)));
      case 'sprop': return staticGet(R, e.type.v || (evalExpr(R, e.type) || {}).__type, e.m);
      case 'scall': return staticCall(R, e.type.v || (evalExpr(R, e.type) || {}).__type, e.m, e.args.map((a) => evalExpr(R, a)));
      case 'index': {
        const o = evalExpr(R, e.o);
        const i = evalExpr(R, e.i);
        const one = (k) => {
          if (o == null) return null;
          if (isObj(o) && o.__ht) return getProp(o, fmtValue(k));
          const list = typeof o === 'string' ? o.split('') : toList(o);
          let n = toNum(k);
          if (n < 0) n += list.length;
          return list[n] == null ? null : list[n];
        };
        if (o == null) throw rtErr('Cannot index into a null array.', 'InvalidOperation: (:) [], RuntimeException', 'NullArray');
        return Array.isArray(i) ? i.map(one) : one(i);
      }
      case 'not': return !truthy(evalExpr(R, e.e));
      case 'neg': return -toNum(evalExpr(R, e.e));
      case 'ujoin': { const v = evalExpr(R, e.e); return e.op === 'join' ? toList(v).map(fmtValue).join('') : fmtValue(v).trim().split(/\s+/); }
      case 'bin': {
        const l = truthy(evalExpr(R, e.l));
        if (e.op === 'and') return l && truthy(evalExpr(R, e.r));
        if (e.op === 'or') return l || truthy(evalExpr(R, e.r));
        return l !== truthy(evalExpr(R, e.r));
      }
      case 'cmp': return compareOp(R, e.op, evalExpr(R, e.l), evalExpr(R, e.r));
      case 'arith': return arith(e.op, evalExpr(R, e.l), evalExpr(R, e.r));
      case 'range': { const a = Math.trunc(toNum(evalExpr(R, e.l))), b = Math.trunc(toNum(evalExpr(R, e.r))); const out = []; const st = a <= b ? 1 : -1; for (let x = a; st > 0 ? x <= b : x >= b; x += st) { out.push(x); if (out.length > 100000) break; } return out; }
      case 'cast': return cast(R, e.type, evalExpr(R, e.e));
      default: throw rtErr('expressão não suportada', 'NotImplemented: (:) [], RuntimeException', 'NotSupported');
    }
  }
  function compareOp(R, op0, l, r) {
    let op = op0, cs = false;
    if (/^c/.test(op) && CMP_OPS.includes(op.slice(1))) { cs = true; op = op.slice(1); } else if (/^i/.test(op) && CMP_OPS.includes(op.slice(1)) && op !== 'in' && op !== 'is' && op !== 'isnot') op = op.slice(1);
    const one = (a) => {
      switch (op) {
        case 'eq': return eqLoose(a, r, cs);
        case 'ne': return !eqLoose(a, r, cs);
        case 'gt': return cmpVals(a, r, cs) > 0;
        case 'ge': return cmpVals(a, r, cs) >= 0;
        case 'lt': return cmpVals(a, r, cs) < 0;
        case 'le': return cmpVals(a, r, cs) <= 0;
        case 'like': return wildRe(fmtValue(r), cs).test(fmtValue(a));
        case 'notlike': return !wildRe(fmtValue(r), cs).test(fmtValue(a));
        case 'match': case 'notmatch': {
          let re;
          try { re = new RegExp(fmtValue(r), cs ? '' : 'i'); } catch (x) { throw rtErr('Invalid regular expression pattern: ' + fmtValue(r) + '.', 'InvalidOperation: (' + fmtValue(r) + ':String) [], RuntimeException', 'InvalidRegularExpression'); }
          const m = re.exec(fmtValue(a));
          if (m && !Array.isArray(l)) { const ht = obj('System.Collections.Hashtable', {}, { __ht: true }); m.forEach((x, i) => { if (x != null) ht[String(i)] = x; }); if (m.groups) for (const k in m.groups) ht[k] = m.groups[k]; R.ps.matches = ht; }
          return op === 'match' ? !!m : !m;
        }
        default: return null;
      }
    };
    if (['eq', 'ne', 'gt', 'ge', 'lt', 'le', 'like', 'notlike', 'match', 'notmatch'].includes(op)) {
      if (Array.isArray(l)) return l.filter((a) => one(a));
      return one(l);
    }
    switch (op) {
      case 'contains': return toList(l).some((a) => eqLoose(a, r, cs));
      case 'notcontains': return !toList(l).some((a) => eqLoose(a, r, cs));
      case 'in': return toList(r).some((a) => eqLoose(a, l, cs));
      case 'notin': return !toList(r).some((a) => eqLoose(a, l, cs));
      case 'replace': {
        const rr = toList(r);
        let re;
        try { re = new RegExp(fmtValue(rr[0]), cs ? 'g' : 'gi'); } catch (x) { throw rtErr('Invalid regular expression pattern: ' + fmtValue(rr[0]) + '.', 'InvalidOperation: (:) [], RuntimeException', 'InvalidRegularExpression'); }
        const rep = rr.length > 1 ? fmtValue(rr[1]) : '';
        const f = (a) => fmtValue(a).replace(re, rep);
        return Array.isArray(l) ? l.map(f) : f(l);
      }
      case 'split': { const rr = toList(r); const re = new RegExp(fmtValue(rr[0]), cs ? '' : 'i'); const f = (a) => fmtValue(a).split(re); return Array.isArray(l) ? [].concat(...l.map(f)) : f(l); }
      case 'join': return toList(l).map(fmtValue).join(fmtValue(r));
      case 'f': return formatStr(fmtValue(l), toList(r));
      case 'is': case 'isnot': { const t = isObj(r) && r.__type ? r.__type : lower(fmtValue(r)).replace(/^\[|\]$/g, ''); const tn = lower(typeName(l)); const hit = tn === t || tn.endsWith('.' + t) || (t === 'int' && /int32|int64/.test(tn)) || (t === 'array' && Array.isArray(l)) || (t === 'hashtable' && isObj(l) && l.__ht) || (t === 'object' && l != null) || (t === 'datetime' && tn === 'system.datetime'); return op === 'is' ? hit : !hit; }
      case 'as': try { return cast(R, isObj(r) && r.__type ? r.__type : fmtValue(r), l); } catch (x) { return null; }
      default: return null;
    }
  }
  function arith(op, l, r) {
    if (op === '+') {
      if (Array.isArray(l)) return l.concat(toList(r));
      if (isObj(l) && l.__ht) { const o = obj('System.Collections.Hashtable', Object.assign({}, l), { __ht: true }); Object.assign(o, r || {}); return o; }
      if (typeof l === 'string') return l + fmtValue(r);
      if (l == null) return r;
      if (isObj(l) && l.__t === 'System.DateTime') return isObj(r) && r.__t === 'System.TimeSpan' ? shiftDate(l.__k, r.TotalSeconds) : shiftDate(l.__k, toNum(r) / 1e7);
      return toNum(l) + toNum(r);
    }
    if (op === '*') {
      if (typeof l === 'string') return l.repeat(Math.max(0, Math.trunc(toNum(r))));
      if (Array.isArray(l)) { let o = []; for (let i = 0; i < toNum(r); i++) o = o.concat(l); return o; }
      return toNum(l) * toNum(r);
    }
    if (op === '-' && isObj(l) && l.__t === 'System.DateTime') { if (isObj(r) && r.__t === 'System.DateTime') return timeSpanObj(l.valueOf() - r.valueOf()); if (isObj(r) && r.__t === 'System.TimeSpan') return shiftDate(l.__k, -r.TotalSeconds); }
    const a = toNum(l), b = toNum(r);
    if (op === '-') return a - b;
    if (op === '/') { if (b === 0) throw rtErr('Attempted to divide by zero.', 'NotSpecified: (:) [], RuntimeException', 'RuntimeException'); return a / b; }
    if (op === '%') return a % b;
    return null;
  }
  function typeLit(name) {
    const n = lower(name).replace(/^system\./, '');
    const FULL = { int: 'System.Int32', int32: 'System.Int32', long: 'System.Int64', int64: 'System.Int64', string: 'System.String', double: 'System.Double', bool: 'System.Boolean', boolean: 'System.Boolean', datetime: 'System.DateTime', math: 'System.Math', environment: 'System.Environment', array: 'System.Array', hashtable: 'System.Collections.Hashtable', char: 'System.Char', 'io.path': 'System.IO.Path', 'io.file': 'System.IO.File', 'net.dns': 'System.Net.Dns', convert: 'System.Convert', guid: 'System.Guid', timespan: 'System.TimeSpan', regex: 'System.Text.RegularExpressions.Regex', pscustomobject: 'System.Management.Automation.PSObject', ipaddress: 'System.Net.IPAddress', object: 'System.Object', void: 'System.Void', decimal: 'System.Decimal', byte: 'System.Byte', 'object[]': 'System.Object[]', 'string[]': 'System.String[]', 'int[]': 'System.Int32[]', ordered: 'System.Collections.Specialized.OrderedDictionary', float: 'System.Single', single: 'System.Single', diagnostics: null, 'diagnostics.process': 'System.Diagnostics.Process', 'net.webclient': 'System.Net.WebClient', 'text.encoding': 'System.Text.Encoding' };
    if (FULL[n] === undefined && !/^(microsoft\.|management\.)/.test(n)) throw rtErr('Unable to find type [' + name + '].', 'InvalidOperation: (' + name + ':TypeName) [], RuntimeException', 'TypeNotFound');
    const full = FULL[n] || name;
    return obj('System.RuntimeType', { IsPublic: true, IsSerial: !/Math|Environment|Path|File|Dns|Convert/.test(full), Name: full.split('.').pop(), BaseType: /Int|Double|Boolean|DateTime|Char|Guid|TimeSpan|Decimal|Byte|Single/.test(full) ? 'System.ValueType' : /\[\]$/.test(full) ? 'System.Array' : 'System.Object' }, { __type: n, __str: full });
  }
  function typeInfo(v) {
    const full = typeName(v);
    return obj('System.RuntimeType', { IsPublic: true, IsSerial: true, Name: full.split('.').pop().replace(/^.*#/, ''), BaseType: typeof v === 'number' || typeof v === 'boolean' || (isObj(v) && v.__t === 'System.DateTime') ? 'System.ValueType' : Array.isArray(v) ? 'System.Array' : 'System.Object' }, { __type: lower(full), __str: full });
  }
  function cast(R, type, v) {
    const t = lower(type).replace(/^system\./, '');
    const numFail = (to) => rtErr('Cannot convert value "' + fmtValue(v) + '" to type "' + to + '". Error: "Input string was not in a correct format."', 'InvalidArgument: (:) [], RuntimeException', 'InvalidCastFromStringToInteger');
    switch (t) {
      case 'int': case 'int32': case 'int64': case 'long': case 'byte': { if (v == null) return 0; let n; try { n = toNum(v); } catch (e) { throw numFail('System.Int32'); } return bankers(n); }
      case 'double': case 'float': case 'single': case 'decimal': { if (v == null) return 0; try { return toNum(v); } catch (e) { throw numFail('System.Double'); } }
      case 'string': return v == null ? '' : Array.isArray(v) ? v.map(fmtValue).join(' ') : fmtValue(v);
      case 'bool': case 'boolean': return truthy(v);
      case 'array': case 'object[]': return toList(v);
      case 'string[]': return toList(v).map(fmtValue);
      case 'int[]': return toList(v).map((x) => bankers(toNum(x)));
      case 'char': return typeof v === 'number' ? String.fromCharCode(v) : fmtValue(v)[0] || '';
      case 'void': return null;
      case 'datetime': {
        if (isObj(v) && v.__t === 'System.DateTime') return v;
        const s = fmtValue(v).trim();
        let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s) || null;
        if (m) return mkDateK({ Y: +m[1], M: +m[2], D: +m[3], hh: +(m[4] || 0), mm: +(m[5] || 0), ss: +(m[6] || 0) });
        m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?/i.exec(s);
        if (m) { let hh = +(m[4] || 0); if (m[7] && /pm/i.test(m[7]) && hh < 12) hh += 12; if (m[7] && /am/i.test(m[7]) && hh === 12) hh = 0; return mkDateK({ Y: +m[3], M: +m[1], D: +m[2], hh, mm: +(m[5] || 0), ss: +(m[6] || 0) }); }
        throw rtErr('Cannot convert value "' + s + '" to type "System.DateTime". Error: "String was not recognized as a valid DateTime."', 'InvalidArgument: (:) [], RuntimeException', 'InvalidCastParseTargetInvocationWithFormatProvider');
      }
      case 'pscustomobject': case 'psobject': if (isObj(v) && v.__ht) return obj('System.Management.Automation.PSCustomObject', Object.assign({}, v)); return v;
      case 'ordered': case 'hashtable': return v;
      case 'ipaddress': case 'net.ipaddress': { const s = fmtValue(v); if (!/^\d+\.\d+\.\d+\.\d+$/.test(s)) throw rtErr('Cannot convert value "' + s + '" to type "System.Net.IPAddress". Error: "An invalid IP address was specified."', 'InvalidArgument: (:) [], RuntimeException', 'InvalidCastParseTargetInvocation'); return obj('System.Net.IPAddress', { Address: 0, AddressFamily: 'InterNetwork', IPAddressToString: s }, { __str: s }); }
      case 'regex': case 'scriptblock': case 'object': return v;
      default: typeLit(type); return v;
    }
  }
  function staticGet(R, tname, m) {
    const t = lower(tname).replace(/^system\./, '');
    const lm = lower(m);
    if (t === 'math') { if (lm === 'pi') return Math.PI; if (lm === 'e') return Math.E; }
    if (t === 'datetime') { if (lm === 'now') return R.now(); if (lm === 'today') { const k = R.now().__k; return mkDateK({ Y: k.Y, M: k.M, D: k.D, hh: 0, mm: 0, ss: 0 }); } if (lm === 'utcnow') return shiftDate(R.now().__k, 3 * 3600); }
    if (t === 'environment' && R.envStatic && R.envStatic[lm] !== undefined) return R.envStatic[lm];
    if ((t === 'int' || t === 'int32') && lm === 'maxvalue') return 2147483647;
    if ((t === 'int' || t === 'int32') && lm === 'minvalue') return -2147483648;
    if (t === 'string' && lm === 'empty') return '';
    if (t === 'io.path' && lm === 'directoryseparatorchar') return '\\';
    if (t === 'text.encoding' && (lm === 'utf8' || lm === 'ascii' || lm === 'unicode')) return obj('System.Text.UTF8Encoding', { EncodingName: 'Unicode (UTF-8)' });
    throw rtErr("Cannot find an overload for \"" + m + "\" or the property does not exist on [" + tname + "].", 'NotSpecified: (:) [], RuntimeException', 'PropertyNotFound');
  }
  function staticCall(R, tname, m, a) {
    const t = lower(tname).replace(/^system\./, '');
    const lm = lower(m);
    if (t === 'math') {
      const n = a.map((x) => toNum(x));
      const f = { round: () => (a.length > 1 ? roundTo(n[0], n[1]) : bankers(n[0])), floor: () => Math.floor(n[0]), ceiling: () => Math.ceil(n[0]), abs: () => Math.abs(n[0]), max: () => Math.max(n[0], n[1]), min: () => Math.min(n[0], n[1]), sqrt: () => Math.sqrt(n[0]), pow: () => Math.pow(n[0], n[1]), truncate: () => Math.trunc(n[0]), log: () => (a.length > 1 ? Math.log(n[0]) / Math.log(n[1]) : Math.log(n[0])), log10: () => Math.log10(n[0]), exp: () => Math.exp(n[0]), sign: () => Math.sign(n[0]) }[lm];
      if (f) return f();
    }
    if (t === 'string') {
      if (lm === 'join') return toList(a[1]).concat(a.slice(2)).map(fmtValue).join(fmtValue(a[0]));
      if (lm === 'isnullorempty') return a[0] == null || fmtValue(a[0]) === '';
      if (lm === 'isnullorwhitespace') return a[0] == null || fmtValue(a[0]).trim() === '';
      if (lm === 'format') return formatStr(fmtValue(a[0]), a.slice(1).length === 1 && Array.isArray(a[1]) ? a[1] : a.slice(1));
      if (lm === 'concat') return a.map(fmtValue).join('');
    }
    if (t === 'datetime' && lm === 'parse') return cast(R, 'datetime', a[0]);
    if (t === 'guid' && lm === 'newguid') return obj('System.Guid', { Guid: T.linux.uuid('g' + Math.random()) }, { __str: T.linux.uuid('g' + Math.random()) });
    if (t === 'convert') {
      if (lm === 'toint32') return bankers(toNum(a[1] != null ? parseInt(fmtValue(a[0]), toNum(a[1])) : a[0]));
      if (lm === 'tostring') return a[1] != null ? Math.trunc(toNum(a[0])).toString(toNum(a[1])) : fmtValue(a[0]);
      if (lm === 'tobase64string') return typeof btoa === 'function' ? btoa(toList(a[0]).map((x) => String.fromCharCode(toNum(x))).join('')) : '';
    }
    if (t === 'io.path' || t === 'path') {
      const s = fmtValue(a[0]);
      if (lm === 'combine') return a.map(fmtValue).reduce((x, y) => (/^[a-z]:|^\\/i.test(y) ? y : x.replace(/\\$/, '') + '\\' + y));
      if (lm === 'getfilename') return s.split(/[\\/]/).pop();
      if (lm === 'getextension') { const b = s.split(/[\\/]/).pop(); return b.includes('.') ? b.slice(b.lastIndexOf('.')) : ''; }
      if (lm === 'getfilenamewithoutextension') { const b = s.split(/[\\/]/).pop(); return b.includes('.') ? b.slice(0, b.lastIndexOf('.')) : b; }
      if (lm === 'getdirectoryname') { const i = s.lastIndexOf('\\'); return i > 2 ? s.slice(0, i) : s.slice(0, 3); }
      if (lm === 'gettemppath') return 'C:\\Users\\ADMINI~1\\AppData\\Local\\Temp\\';
    }
    if (R.staticExtra) { const r = R.staticExtra(t, lm, a); if (r !== undefined) return r; }
    throw rtErr('Cannot find an overload for "' + m + '" and the argument count: "' + a.length + '".', 'NotSpecified: (:) [], MethodException', 'MethodCountCouldNotFindBest');
  }
  function callMethod(R, o, m, a) {
    const lm = lower(m);
    if (o == null) throw rtErr('You cannot call a method on a null-valued expression.', 'InvalidOperation: (:) [], RuntimeException', 'InvokeMethodOnNull');
    if (lm === 'gettype') return typeInfo(o);
    if (lm === 'tostring') {
      if (typeof o === 'number' && a.length) return formatNum(o, fmtValue(a[0]));
      if (isObj(o) && o.__t === 'System.DateTime' && a.length) return fmtDate(o.__k, fmtValue(a[0]));
      return Array.isArray(o) ? 'System.Object[]' : fmtValue(o);
    }
    if (lm === 'equals') return eqLoose(o, a[0], true);
    if (typeof o === 'string') {
      const s0 = a.length ? fmtValue(a[0]) : '';
      const reChars = (x) => '[' + x.replace(/[\]\\^-]/g, '\\$&') + ']';
      switch (lm) {
        case 'toupper': case 'toupperinvariant': return o.toUpperCase();
        case 'tolower': case 'tolowerinvariant': return o.toLowerCase();
        case 'trim': return a.length ? o.replace(new RegExp('^' + reChars(s0) + '+|' + reChars(s0) + '+$', 'g'), '') : o.trim();
        case 'trimstart': return a.length ? o.replace(new RegExp('^' + reChars(s0) + '+'), '') : o.replace(/^\s+/, '');
        case 'trimend': return a.length ? o.replace(new RegExp(reChars(s0) + '+$'), '') : o.replace(/\s+$/, '');
        case 'split': return a.length ? o.split(new RegExp(reChars(toList(a[0]).map(fmtValue).join('')))) : o.split(/\s/);
        case 'replace': return o.split(s0).join(a.length > 1 ? fmtValue(a[1]) : '');
        case 'contains': return o.includes(s0);
        case 'startswith': return o.startsWith(s0);
        case 'endswith': return o.endsWith(s0);
        case 'substring': { const i = toNum(a[0]); if (i > o.length) throw rtErr('Exception calling "Substring" with "1" argument(s): "startIndex cannot be larger than length of string."', 'NotSpecified: (:) [], MethodInvocationException', 'ArgumentOutOfRangeException'); return a.length > 1 ? o.substr(i, toNum(a[1])) : o.slice(i); }
        case 'indexof': return o.indexOf(s0);
        case 'lastindexof': return o.lastIndexOf(s0);
        case 'padleft': return o.padStart(toNum(a[0]), a[1] != null ? fmtValue(a[1]) : ' ');
        case 'padright': return o.padEnd(toNum(a[0]), a[1] != null ? fmtValue(a[1]) : ' ');
        case 'insert': return o.slice(0, toNum(a[0])) + fmtValue(a[1]) + o.slice(toNum(a[0]));
        case 'remove': return a.length > 1 ? o.slice(0, toNum(a[0])) + o.slice(toNum(a[0]) + toNum(a[1])) : o.slice(0, toNum(a[0]));
        case 'tochararray': return o.split('');
        case 'compareto': return cmpVals(o, s0, true);
        default: break;
      }
    }
    if (typeof o === 'number' && lm === 'compareto') return Math.sign(o - toNum(a[0]));
    if (Array.isArray(o)) {
      if (lm === 'where') return o.filter((x) => truthy(unwrap(runSB(R, a[0], x))));
      if (lm === 'foreach') return [].concat(...o.map((x) => (a[0] && a[0].__sb ? runSB(R, a[0], x) : [getProp(x, fmtValue(a[0]))])));
      if (lm === 'contains') return o.some((x) => eqLoose(x, a[0], true));
      if (lm === 'indexof') return o.findIndex((x) => eqLoose(x, a[0], true));
      if (lm === 'clone') return o.slice();
      if (lm === 'add') throw rtErr('Exception calling "Add" with "1" argument(s): "Collection was of a fixed size."', 'NotSpecified: (:) [], MethodInvocationException', 'NotSupportedException');
    }
    if (isObj(o) && o.__t === 'System.DateTime') {
      const k = o.__k;
      const unit = { adddays: 86400, addhours: 3600, addminutes: 60, addseconds: 1 }[lm];
      if (unit) return shiftDate(k, toNum(a[0]) * unit);
      if (lm === 'addmonths') return mkDateK(Object.assign({}, k, { M: ((k.M - 1 + toNum(a[0])) % 12 + 12) % 12 + 1, Y: k.Y + Math.floor((k.M - 1 + toNum(a[0])) / 12) }));
      if (lm === 'addyears') return mkDateK(Object.assign({}, k, { Y: k.Y + toNum(a[0]) }));
      if (lm === 'toshortdatestring') return dShort(k);
      if (lm === 'tolongdatestring') return dLong(k);
      if (lm === 'toshorttimestring') return tShort(k);
      if (lm === 'tolongtimestring') return tLong(k);
      if (lm === 'touniversaltime') return shiftDate(k, 3 * 3600);
      if (lm === 'subtract') return timeSpanObj((o.valueOf() - toNum(a[0])));
    }
    if (isObj(o) && o.__ht) {
      if (lm === 'containskey') return Object.keys(o).some((k) => lower(k) === lower(a[0]));
      if (lm === 'add') { o[fmtValue(a[0])] = a[1]; return null; }
      if (lm === 'remove') { const k = Object.keys(o).find((x) => lower(x) === lower(a[0])); if (k) delete o[k]; return null; }
    }
    if (isObj(o) && o.__methods && o.__methods[lm]) return o.__methods[lm](R, a);
    throw rtErr('Method invocation failed because [' + typeName(o) + "] does not contain a method named '" + m + "'.", 'InvalidOperation: (:) [], RuntimeException', 'MethodNotFound');
  }

  // Statements e pipelines
  function runBlock(R, ss) {
    const out = [];
    for (const s of ss) { out.push(...runStatement(R, s)); if (R.halt) break; }
    return out;
  }
  function runStatement(R, s, inExpr) {
    switch (s.k) {
      case 'assign': {
        const val = unwrap(runStatement(R, s.value, true));
        let v = val;
        if (s.op !== '=') v = arith(s.op[0], getVar(R, s.name), val);
        setVar(R, s.name, v);
        return [];
      }
      case 'pipe': return runPipe(R, s, inExpr);
      case 'if': {
        for (const c of s.clauses) if (truthy(unwrap(runStatement(R, c.cond, true)))) return runBlock(R, c.body.ss);
        return s.els ? runBlock(R, s.els.ss) : [];
      }
      case 'foreach': {
        const coll = toList(unwrap(runStatement(R, s.coll, true)));
        const out = [];
        for (const it of coll) {
          setVar(R, s.v, it);
          try { out.push(...runBlock(R, s.body.ss)); } catch (e) { if (e && e.brk) break; if (e && e.cont) continue; throw e; }
          if (R.halt) break;
        }
        return out;
      }
      case 'exit': throw { exit: true, code: s.val ? toNum(unwrap(runStatement(R, s.val, true))) : 0 };
      case 'return': throw { ret: true, val: s.val ? runStatement(R, s.val, true) : [] };
      case 'break': throw { brk: true };
      case 'continue': throw { cont: true };
      case 'throw': { const v = s.val ? unwrap(runStatement(R, s.val, true)) : 'ScriptHalted'; throw { term: true, rec: { msg: fmtValue(v), cat: 'OperationStopped: (' + fmtValue(v) + ':String) [], RuntimeException', id: fmtValue(v), pos: s.pos, end: s.end } }; }
      default: return [];
    }
  }
  function redirTarget(R, t) {
    if (!t) return null;
    if (t.t === 'var') { const v = getVar(R, t.v); if (lower(t.v) === 'null') return '$null'; return fmtValue(v); }
    if (t.t === 'str') return t.x ? expandString(R, t.v) : t.v;
    return String(t.v);
  }
  function runPipe(R, pipe, inExpr) {
    let data = null;
    const errR = pipe.redirs.find((r) => /^(2>|2>>|\*>|\*>>|2>&1|\*>&1)$/.test(r.op));
    const prevSink = R.errSink;
    if (errR) R.errSink = /&1$/.test(errR.op) ? { merge: true, recs: [] } : { lines: [] };
    R.lastFailed = false;
    try {
      for (let i = 0; i < pipe.elems.length; i++) {
        const el = pipe.elems[i];
        if (el.k === 'expr') {
          let v;
          try { v = evalExpr(R, el.e); } catch (e) { if (e && e.rt) { R.lastFailed = true; emitErr(R, Object.assign({ pos: el.pos, end: el.end }, e), el); v = null; } else throw e; }
          data = v === undefined ? [] : Array.isArray(v) && el.e.k !== 'array' && i === 0 ? v.slice() : toList(v);
          if (el.e.k === 'array' || el.e.k === 'arr' || el.e.k === 'range') data = toList(v);
        } else data = invoke(R, el, i === 0 ? null : data || []);
        if (R.halt) break;
      }
    } finally {
      const sink = R.errSink;
      R.errSink = prevSink;
      if (sink && sink.merge) data = (data || []).concat(sink.recs);
      else if (sink && errR.target) {
        const path = redirTarget(R, errR.target);
        if (path !== '$null' && sink.lines.length && R.writeFile) R.writeFile(path, sink.lines, /^.>>$/.test(errR.op));
      }
    }
    R.ps.lastOk = !R.lastFailed;
    const outR = pipe.redirs.find((r) => r.op === '>' || r.op === '>>' || r.op === '*>' || r.op === '*>>');
    if (outR) {
      const path = redirTarget(R, outR.target);
      if (path !== '$null' && R.writeFile) R.writeFile(path, outText(R, data || []), outR.op.endsWith('>>'));
      return [];
    }
    void inExpr;
    return data || [];
  }
  /** Texto como o console mostraria (para Out-File, Out-String, >). */
  function outText(R, items) {
    const lines = outDefault(R, items).map((l) => (typeof l === 'string' ? l : l.t));
    while (lines.length && lines[0] === '') lines.shift();
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    return lines;
  }

  // Comandos: invocação e parâmetros
  const CMD = {}, ALIAS = {}, NATIVE = {};
  const COMMON = 'ErrorAction|ea WarningAction|wa InformationAction|infa ErrorVariable|ev WarningVariable|wv OutVariable|ov OutBuffer|ob PipelineVariable|pv Verbose|vb! Debug|db! WhatIf|wi! Confirm|cf!';
  function parseParams(s) {
    return s.split(/\s+/).filter(Boolean).map((tok) => {
      const m = /^([\w]+)((?:\|[\w]+)*)(?::(\d+))?(!)?(\+)?(?:<([^>]+)>)?$/.exec(tok);
      if (!m) throw new Error('spec inválida: ' + tok);
      return { n: m[1], alias: m[2] ? m[2].slice(1).split('|') : [], pos: m[3] != null ? +m[3] : null, sw: !!m[4], rest: !!m[5], type: m[6] || null };
    });
  }
  /**
   * Registra um cmdlet. params: "Path:0 Filter:1 Recurse! Force! Name|n" —
   * ":n" posição, "!" switch, "+" recolhe o resto, "|x" apelido, "<tipo>" tipo.
   */
  function def(name, params, fn, o) {
    const spec = Object.assign({ name, params: parseParams((params || '') + ' ' + COMMON), fn }, o);
    spec.own = parseParams(params || '');
    CMD[lower(name)] = spec;
    if (o && o.alias) for (const a of o.alias.split(' ')) ALIAS[lower(a)] = name;
    return spec;
  }
  function native(names, fn, o) {
    for (const n of names.split(' ')) NATIVE[lower(n)] = Object.assign({ name: n, raw: true, native: true, fn, params: [], own: [] }, o);
  }
  function resolveCmd(name) {
    const ln = lower(name);
    if (ALIAS[ln]) return { spec: CMD[lower(ALIAS[ln])], alias: ln };
    if (CMD[ln]) return { spec: CMD[ln] };
    const exe = ln.replace(/\.exe$/, '');
    if (NATIVE[exe] && (ln.endsWith('.exe') || !CMD[exe])) return { spec: NATIVE[exe], native: true };
    return null;
  }
  function bindErr(spec, msg, id, a) { return { bind: true, msg, cat: 'InvalidArgument: (:) [' + spec.name + '], ParameterBindingException', id, pos: a.pos, end: a.end }; }
  function matchParam(spec, a) {
    const q = lower(a.param);
    const exact = spec.params.find((d) => lower(d.n) === q || d.alias.some((x) => lower(x) === q));
    if (exact) return exact;
    const pre = spec.params.filter((d) => lower(d.n).startsWith(q));
    if (pre.length === 1) return pre[0];
    if (pre.length > 1) throw bindErr(spec, "Parameter cannot be processed because the parameter name '" + a.param + "' is ambiguous. Possible matches include: " + pre.map((d) => '-' + d.n).join(' ') + '.', 'AmbiguousParameter', a);
    throw bindErr(spec, "A parameter cannot be found that matches parameter name '" + a.param + "'.", 'NamedParameterNotFound', a);
  }
  function bind(spec, args) {
    const P = {};
    const posDefs = spec.params.filter((d) => d.pos != null).sort((x, y) => x.pos - y.pos);
    let pi = 0;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a.param !== undefined) {
        if (a.param === '?') { P['?'] = true; continue; }
        const d = matchParam(spec, a);
        if (d.sw) { P[d.n] = a.hasValue ? truthy(a.value) : true; continue; }
        if (a.hasValue) { P[d.n] = a.value; continue; }
        const nx = args[i + 1];
        if (!nx || nx.param !== undefined) throw bindErr(spec, "Missing an argument for parameter '" + d.n + "'. Specify a parameter of type '" + (d.type || 'System.String') + "' and try again.", 'MissingArgument', a);
        P[d.n] = nx.value;
        i++;
        continue;
      }
      let d = posDefs[pi];
      while (d && P[d.n] !== undefined && !d.rest) { pi++; d = posDefs[pi]; }
      if (!d) throw bindErr(spec, "A positional parameter cannot be found that accepts argument '" + fmtValue(a.value) + "'.", 'PositionalParameterNotFound', a);
      if (d.rest) { P[d.n] = (P[d.n] === undefined ? [] : toList(P[d.n])).concat(Array.isArray(a.value) ? [a.value] : [a.value]); continue; }
      P[d.n] = a.value;
      pi++;
    }
    return P;
  }
  const EA = ['silentlycontinue', 'stop', 'continue', 'inquire', 'ignore', 'suspend'];
  function invoke(R, node, input) {
    let name = node.name;
    if (node.dyn) { const v = getVar(R, node.dyn); name = isObj(v) && v.__sb ? null : fmtValue(v); if (name == null) { const out = runSB(R, v); return out; } }
    const r = resolveCmd(name) || (R.resolvePath ? R.resolvePath(name) : null);
    if (!r) {
      R.lastFailed = true;
      emitErr(R, { cmd: name, msg: "The term '" + name + "' is not recognized as the name of a cmdlet, function, script file, or operable program. Check the spelling of the name, or if a path was included, verify that the path is correct and try again.", cat: catInfo('ObjectNotFound', name, '', 'CommandNotFoundException'), id: 'CommandNotFoundException', fq: false, pos: node.pos, end: node.pos + String(node.name).length }, node);
      if (R.onNotFound) R.onNotFound(name);
      return [];
    }
    if (r.script) return r.script(R, node, input);
    const spec = r.spec;
    const args = node.args.map((a) => (a.param !== undefined ? { param: a.param, value: a.colon ? evalArg(R, a.value) : undefined, hasValue: !!a.colon, pos: a.pos, end: a.end } : { value: evalArg(R, a.value), pos: a.pos, end: a.end }));
    const c = mkCtx(R, spec, node, input || [], args, r);
    if (!spec.raw && args.some((a) => a.param === '?')) { R.display.push(...helpLines(spec)); return []; }
    try {
      if (spec.raw) { c.raw = args; c.argv = []; for (const a of args) { if (a.param !== undefined) c.argv.push('-' + a.param + (a.hasValue ? ':' + fmtValue(a.value) : '')); else for (const x of toList(a.value)) c.argv.push(fmtValue(x)); } }
      else c.P = bind(spec, args);
    } catch (e) {
      if (e && e.bind) { R.lastFailed = true; emitErr(R, Object.assign({ cmd: spec.name }, e), node); return []; }
      throw e;
    }
    const ea = c.P.ErrorAction != null ? (typeof c.P.ErrorAction === 'number' ? EA[c.P.ErrorAction] : lower(c.P.ErrorAction)) : lower(R.ps.vars.erroractionpreference || 'continue');
    c.ea = ea;
    try { spec.fn(c); } catch (e) {
      if (e && e.term) { R.lastFailed = true; if (ea !== 'silentlycontinue' && ea !== 'ignore') emitErr(R, Object.assign({ cmd: spec.name }, e.rec), node); return c.outList; }
      if (e && e.rt) { R.lastFailed = true; emitErr(R, Object.assign({ pos: node.pos, end: node.end }, e), node); return c.outList; }
      throw e;
    }
    if (c.failed) R.lastFailed = true;
    if (spec.native) { R.ps.lastExit = c.exit || 0; if (c.exit) R.lastFailed = true; }
    if (c.P.OutVariable) setVar(R, fmtValue(c.P.OutVariable), unwrap(c.outList));
    return c.outList;
  }
  function mkCtx(R, spec, node, input, args, r) {
    const c = {
      R, env: R.env, ps: R.ps, state: R.env.state, dev: R.env.dev, spec, node, input, args, P: {}, outList: [], alias: r.alias, exit: 0,
      get fs() { return R.getFs(); },
      out(v) { if (v === undefined) return; c.outList.push(v); },
      outAll(list) { for (const v of list) c.outList.push(v); },
      err(rec) {
        c.failed = true;
        const full = Object.assign({ cmd: spec.native ? null : spec.name }, rec);
        if (!full.cat) full.cat = catInfo(rec.kind || 'NotSpecified', rec.target, spec.name, rec.exc || 'Exception');
        if (c.ea === 'stop') throw { term: true, rec: full };
        if (c.ea === 'silentlycontinue' || c.ea === 'ignore') { if (c.ea !== 'ignore') R.ps.errors.unshift(obj('System.Management.Automation.ErrorRecord', { Exception: full.msg }, { __str: full.msg })); return; }
        emitErr(R, full, node);
      },
      host(t, cls) { R.display.push(cls ? { t: String(t), c: cls } : String(t)); },
      note(t) { R.trail.push({ t: String(t), c: 'dim' }); },
      warn(t) { if (c.P.WarningAction && /silently|ignore/i.test(fmtValue(c.P.WarningAction))) return; R.display.push({ t: 'WARNING: ' + t, c: 'warn' }); },
      abs(p) { return R.getFs().abs(R.env.ctx.cwd, p); },
      whatIf(op, target) { if (!c.P.WhatIf) return false; c.host('What if: Performing the operation "' + op + '" on target "' + target + '".'); return true; },
      /** Pede confirmação como o console ([Y] Yes [A] Yes to All ...). act() faz a ação e devolve linhas extras. */
      confirm(items, describe, act, opts) {
        opts = opts || {};
        const skip = c.P.Confirm === false || (opts.force && c.P.Confirm !== true) || (!opts.always && c.P.Confirm !== true);
        if (skip) { for (const it of items) { const lines = act(it) || []; for (const l of lines) R.display.push(l); } return; }
        let k = 0;
        const ask = (out) => {
          const d = describe(items[k]);
          out('');
          out(d.title || 'Confirm');
          for (const l of (d.lines || ['Are you sure you want to perform this action?'])) out(l);
          out('[Y] Yes  [A] Yes to All  [N] No  [L] No to All  [S] Suspend  [?] Help (default is "Y"): ');
        };
        ask((t) => R.display.push(t));
        R.halt = true;
        const handler = (env2, ans) => {
          const a = lower(ans.trim());
          const o2 = (l) => (typeof l === 'string' ? env2.out(l) : env2.out(l.t, l.c));
          if (a === 'l' || a === 's') return;
          if (a === '?') { o2('Y - Continue with only the next step of the operation.'); o2('A - Continue with all the steps of the operation.'); o2('N - Skip this operation and proceed with the next operation.'); o2('L - Skip this operation and all subsequent operations.'); o2('S - Pause the current pipeline and return to the command prompt. Type "exit" to resume the pipeline.'); ask(o2); env2.ctx.pending = handler; return; }
          const doIt = (it) => { const lines = act(it, env2) || []; for (const l of lines) o2(l); };
          if (a === 'a') { for (; k < items.length; k++) doIt(items[k]); return; }
          if (a === '' || a === 'y') doIt(items[k]);
          k++;
          if (k < items.length) { ask(o2); env2.ctx.pending = handler; }
        };
        R.env.ctx.pending = handler;
      },
    };
    return c;
  }

  // =====================================================================
  // Formatação (Out-Default)
  // =====================================================================
  const VIEWS = {};
  /** col(h, p, a, w, f): cabeçalho, propriedade (ou função), alinhamento, largura, formatador. */
  const col = (h, p, a, w, f) => ({ h, p: p == null ? h : p, a: a || 'l', w, f });
  function cellOf(o, cdef, R) {
    let v;
    if (typeof cdef.p === 'function') v = cdef.p(o);
    else if (isObj(cdef.p) && cdef.p.__sb) v = unwrap(runSB(R, cdef.p, o));
    else v = getProp(o, cdef.p);
    return cdef.f ? cdef.f(v, o) : fmtCell(v);
  }
  function renderTable(cols, objs, opts) {
    opts = opts || {};
    const R = opts.R;
    const rows = objs.map((o) => cols.map((cd) => String(cellOf(o, cd, R)).split('\n')[0]));
    const widths = cols.map((cd, i) => {
      const m = Math.max(cd.h.length, ...rows.map((r) => r[i].length));
      return cd.w && !opts.auto ? Math.max(cd.w, cd.h.length) : m;
    });
    const total = () => widths.reduce((a, b) => a + b, 0) + widths.length - 1;
    const width = opts.width || W;
    if (total() > width) {
      const lastI = widths.length - 1;
      widths[lastI] = Math.max(cols[lastI].h.length, widths[lastI] - (total() - width));
      while (total() > width) { const mx = Math.max(...widths); const k = widths.indexOf(mx); if (mx <= 6) break; widths[k]--; }
    }
    const cell = (v, i) => {
      const w = widths[i];
      let s = v.length > w ? (w > 3 ? v.slice(0, w - 3) + '...' : v.slice(0, w)) : v;
      return cols[i].a === 'r' ? lpad(s, w) : i === cols.length - 1 ? s : pad(s, w);
    };
    const lines = [''];
    if (!opts.noHeader) {
      lines.push(cols.map((cd, i) => cell(cd.h, i)).join(' ').replace(/\s+$/, ''));
      lines.push(cols.map((cd, i) => { const d = '-'.repeat(Math.min(cd.h.length, widths[i])); return cd.a === 'r' ? lpad(d, widths[i]) : i === cols.length - 1 ? d : pad(d, widths[i]); }).join(' ').replace(/\s+$/, ''));
    }
    rows.forEach((r, k) => {
      const t = r.map(cell).join(' ').replace(/\s+$/, '');
      const cls = opts.cls ? opts.cls(objs[k]) : null;
      lines.push(cls ? { t, c: cls } : t);
    });
    lines.push('');
    return lines;
  }
  function renderList(objs, plist, opts) {
    opts = opts || {};
    const lines = [''];
    for (const o of objs) {
      const ps = typeof plist === 'function' ? plist(o) : plist;
      const w = Math.max(...ps.map((x) => x.h.length));
      const cls = opts.cls ? opts.cls(o) : null;
      for (const x of ps) {
        const v = String(cellOf(o, x, opts.R)).split('\n');
        const push = (t) => lines.push(cls ? { t, c: cls } : t);
        push(pad(x.h, w) + ' : ' + v[0]);
        for (const more of v.slice(1)) push(' '.repeat(w + 3) + more);
      }
      lines.push('');
    }
    lines.push('');
    return lines;
  }
  const propCols = (o) => props(o).map((k) => col(k, k));
  function defaultView(o) { return (o.__grp && VIEWS[o.__grp]) || VIEWS[o.__t] || (o.__t && VIEWS[o.__t.replace(/#.*$/, '')]) || null; }
  function formatGroup(R, grp) {
    const o = grp[0];
    const v = defaultView(o);
    if (v && v.custom) return v.custom(grp, R);
    if (v && v.table) return renderTable(v.table, grp, { R, cls: v.cls });
    if (v && v.list) return renderList(grp, v.list, { R, cls: v.cls });
    if (o.__ht) return renderHash(grp);
    const ps = props(o);
    if (!ps.length) return [''].concat(grp.map((x) => fmtValue(x)), ['']);
    if (ps.length <= 4) return renderTable(ps.map((k) => col(k, k, typeof o[k] === 'number' ? 'r' : 'l')), grp, { R });
    return renderList(grp, ps.map((k) => col(k, k)), { R });
  }
  function renderHash(grp) {
    const rows = [];
    for (const h of grp) for (const k of Object.keys(h)) rows.push({ Name: k, Value: h[k] });
    if (!rows.length) return [];
    return renderTable([col('Name', 'Name', 'l', 30), col('Value', 'Value')], rows, {});
  }
  function outDefault(R, items) {
    const lines = [];
    let i = 0;
    while (i < items.length) {
      const it = items[i];
      if (it == null) { i++; continue; }
      if (isObj(it) && it.__fmt) { lines.push(...it.__fmt); i++; continue; }
      if (isObj(it) && it.__lines) { lines.push(...it.__lines); i++; continue; }
      if (!isObj(it) || it.__t === 'System.String') {
        if (Array.isArray(it)) { lines.push(...outDefault(R, it)); i++; continue; }
        lines.push(...fmtValue(it).split('\n'));
        i++;
        continue;
      }
      if (it.__t === 'System.DateTime') { lines.push('', it.DateTime, ''); i++; continue; }
      let j = i;
      const gk = (x) => (x.__grp || x.__t) + (x.__ht ? '#ht' : '');
      const tn = gk(it);
      while (j < items.length && isObj(items[j]) && !items[j].__fmt && !items[j].__lines && gk(items[j]) === tn) j++;
      lines.push(...formatGroup(R, items.slice(i, j)));
      i = j;
    }
    return lines;
  }

  // =====================================================================
  // Cmdlets genéricos
  // =====================================================================
  /** Valores de entrada: parâmetro (-InputObject etc.) ou pipeline. */
  const inputOf = (c, pname) => (c.P[pname] !== undefined ? toList(c.P[pname]) : c.input);
  function calcProp(R, o, spec) {
    if (isObj(spec) && spec.__ht) {
      const nameK = Object.keys(spec).find((k) => /^(n|name|l|label)$/i.test(k));
      const exK = Object.keys(spec).find((k) => /^(e|expression)$/i.test(k));
      const ex = exK ? spec[exK] : null;
      const v = ex && ex.__sb ? unwrap(runSB(R, ex, o)) : getProp(o, fmtValue(ex));
      return { name: nameK ? fmtValue(spec[nameK]) : ex && ex.__sb ? ex.src : fmtValue(ex), v };
    }
    if (isObj(spec) && spec.__sb) return { name: spec.src, v: unwrap(runSB(R, spec, o)) };
    const nm = fmtValue(spec);
    const real = isObj(o) ? Object.getOwnPropertyNames(o).find((k) => !k.startsWith('__') && lower(k) === lower(nm)) : null;
    return { name: real || nm, v: getProp(o, nm) };
  }
  /** Expande nomes com curinga (Select-Object Name, *Memory*). */
  function expandPropSpecs(objs, specs) {
    const out = [];
    for (const s of toList(specs)) {
      if (typeof s === 'string' && hasWild(s)) {
        const re = wildRe(s);
        const seen = new Set();
        for (const o of objs.slice(0, 1)) for (const k of props(o)) if (re.test(k) && !seen.has(k)) { seen.add(k); out.push(k); }
      } else out.push(s);
    }
    return out;
  }
  function sortKeyFn(R, P) {
    const specs = P.Property != null ? toList(P.Property) : null;
    return (o) => {
      if (!specs) { const v = defaultView(isObj(o) ? o : {}); if (v && v.sort) return [getProp(o, v.sort)]; if (isObj(o) && !o.__ht && props(o).length && !(o.__t || '').startsWith('System.')) return [fmtValue(o)]; return [o]; }
      return specs.map((s) => calcProp(R, o, isObj(s) && s.__ht && Object.keys(s).some((k) => /^(e|expression)$/i.test(k)) ? s : s).v);
    };
  }

  def('Where-Object', '', (c) => {
    const vals = c.raw.filter((a) => a.param === undefined).map((a) => a.value);
    const pars = c.raw.filter((a) => a.param !== undefined);
    const fsP = pars.find((a) => /^(filterscript)$/i.test(a.param));
    const sb = vals.find((v) => isObj(v) && v.__sb) || (fsP && c.raw[c.raw.indexOf(fsP) + 1] && c.raw[c.raw.indexOf(fsP) + 1].value);
    const inputP = pars.find((a) => /^inputobject$/i.test(a.param));
    const input = inputP ? toList(c.raw[c.raw.indexOf(inputP) + 1].value) : c.input;
    if (sb && sb.__sb) { for (const o of input) if (truthy(unwrap(runSB(c.R, sb, o)))) c.out(o); return; }
    const propP = pars.find((a) => /^property$/i.test(a.param));
    let prop = propP ? c.raw[c.raw.indexOf(propP) + 1].value : vals[0];
    const opA = pars.find((a) => isCmp(a.param) || /^not$/i.test(a.param));
    let val;
    if (opA) { val = opA.hasValue ? opA.value : (() => { const i = c.raw.indexOf(opA); const nx = c.raw[i + 1]; return nx && nx.param === undefined ? nx.value : (pars.find((a) => /^value$/i.test(a.param)) ? c.raw[c.raw.indexOf(pars.find((a) => /^value$/i.test(a.param))) + 1].value : true); })(); }
    if (prop == null) { c.err({ msg: 'Cannot bind argument to parameter \'Property\' because it is null.', kind: 'InvalidData', exc: 'ParameterBindingValidationException', id: 'ParameterArgumentValidationErrorNullNotAllowed' }); return; }
    for (const o of input) {
      const v = getProp(o, fmtValue(prop));
      let ok;
      if (!opA) ok = truthy(v);
      else if (/^not$/i.test(opA.param)) ok = !truthy(v);
      else { const r = compareOp(c.R, lower(opA.param), v, val); ok = Array.isArray(r) ? r.length > 0 : truthy(r); }
      if (ok) c.out(o);
    }
  }, { raw: true, alias: 'where ?', syn: 'Filtra objetos: Where-Object { $_.CPU -gt 10 } ou Where-Object Status -eq Running' });
  def('ForEach-Object', '', (c) => {
    const named = {};
    const vals = [];
    for (let i = 0; i < c.raw.length; i++) {
      const a = c.raw[i];
      if (a.param !== undefined) { const k = lower(a.param); if (/^(begin|process|end|membername|inputobject|argumentlist)$/.test(k) || /^(b|p|e|m)$/.test(k)) { named[k[0] === 'm' ? 'membername' : k.length === 1 ? { b: 'begin', p: 'process', e: 'end' }[k] : k] = a.hasValue ? a.value : c.raw[++i] && c.raw[i].value; } continue; }
      vals.push(a.value);
    }
    const input = named.inputobject !== undefined ? toList(named.inputobject) : c.input;
    const sbs = vals.filter((v) => isObj(v) && v.__sb);
    let begin = named.begin, proc = named.process, end = named.end;
    if (!proc && sbs.length === 1) proc = sbs[0];
    else if (!proc && sbs.length === 2) { begin = sbs[0]; proc = sbs[1]; }
    else if (!proc && sbs.length >= 3) { begin = sbs[0]; proc = sbs[1]; end = sbs[2]; }
    if (begin) c.outAll(runSB(c.R, begin, null));
    if (proc) { for (const o of input) { try { c.outAll(runSB(c.R, proc, o)); } catch (e) { if (e && e.cont) continue; if (e && e.brk) break; throw e; } } }
    else {
      const mem = named.membername || vals.find((v) => typeof v === 'string');
      if (mem == null) { c.err({ msg: "Cannot bind parameter 'Process'. Cannot convert the \"\" value of type \"System.String\" to type \"System.Management.Automation.ScriptBlock\".", kind: 'InvalidArgument', exc: 'ParameterBindingException', id: 'CannotConvertArgumentNoMessage' }); return; }
      for (const o of input) {
        const v = getProp(o, mem);
        if (v != null) { if (Array.isArray(v)) c.outAll(v); else c.out(v); }
        else { try { c.out(callMethod(c.R, o, mem, vals.filter((x) => x !== mem))); } catch (e) { /* propriedade inexistente: nada */ } }
      }
    }
    if (end) c.outAll(runSB(c.R, end, null));
  }, { raw: true, alias: 'foreach %', syn: 'Roda um bloco para cada objeto: ForEach-Object { $_.Name }' });
  def('Select-Object', 'Property:0 InputObject ExcludeProperty ExpandProperty Unique! Last<int> First<int> Skip<int> SkipLast<int> Index<int[]> Wait!', (c) => {
    const P = c.P;
    let list = inputOf(c, 'InputObject').slice();
    if (P.Unique) { const seen = []; list = list.filter((o) => { if (seen.some((x) => eqLoose(fmtValue(x), fmtValue(o), true))) return false; seen.push(o); return true; }); }
    if (P.Index != null) list = toList(P.Index).map((i) => list[toNum(i)]).filter((x) => x !== undefined);
    if (P.Skip) list = list.slice(toNum(P.Skip));
    if (P.SkipLast) list = list.slice(0, Math.max(0, list.length - toNum(P.SkipLast)));
    if (P.First != null && P.Last != null) list = list.slice(0, toNum(P.First)).concat(list.slice(-toNum(P.Last)));
    else if (P.First != null) list = list.slice(0, toNum(P.First));
    else if (P.Last != null) list = toNum(P.Last) ? list.slice(-toNum(P.Last)) : [];
    if (P.ExpandProperty != null) {
      for (const o of list) {
        const v = getProp(o, fmtValue(P.ExpandProperty));
        if (v == null && !(isObj(o) && Object.getOwnPropertyNames(o).some((k) => lower(k) === lower(P.ExpandProperty)))) { c.err({ msg: 'Property "' + fmtValue(P.ExpandProperty) + '" cannot be found.', kind: 'InvalidArgument', target: fmtValue(o), exc: 'PSArgumentException', id: 'ExpandPropertyNotFound' }); continue; }
        if (Array.isArray(v)) c.outAll(v); else c.out(v);
      }
      return;
    }
    if (P.Property == null) { c.outAll(list); return; }
    const specs = expandPropSpecs(list, P.Property);
    const excl = P.ExcludeProperty != null ? toList(P.ExcludeProperty).map((x) => wildRe(fmtValue(x))) : [];
    for (const o of list) {
      const n = obj('Selected.' + typeName(o), {});
      for (const s of specs) { const r = calcProp(c.R, o, s); if (excl.some((re) => re.test(r.name))) continue; n[r.name] = r.v; }
      c.out(n);
    }
  }, { alias: 'select', syn: 'Escolhe propriedades ou itens: Select-Object Name,CPU -First 5' });
  def('Sort-Object', 'Property:0 Descending! Unique! CaseSensitive! InputObject Stable! Top<int> Bottom<int>', (c) => {
    const P = c.P;
    const key = sortKeyFn(c.R, P);
    const descs = P.Property != null ? toList(P.Property).map((s) => (isObj(s) && s.__ht ? (() => { const k = Object.keys(s).find((x) => /^(d|desc|descending)$/i.test(x)); return k ? truthy(s[k]) : !!P.Descending; })() : !!P.Descending)) : [!!P.Descending];
    const list = inputOf(c, 'InputObject').map((o, i) => ({ o, k: key(o), i }));
    list.sort((a, b) => { for (let j = 0; j < a.k.length; j++) { const d = cmpVals(a.k[j], b.k[j], P.CaseSensitive); if (d) return descs[j] ? -d : d; } return a.i - b.i; });
    let out = list.map((x) => x.o);
    if (P.Unique) out = out.filter((o, i) => i === 0 || cmpVals(key(o)[0], key(out[i - 1])[0]) !== 0);
    c.outAll(out);
  }, { alias: 'sort', syn: 'Ordena: Sort-Object CPU -Descending' });
  def('Group-Object', 'Property:0 NoElement! AsHashTable! AsString! CaseSensitive! InputObject', (c) => {
    const groups = [];
    for (const o of inputOf(c, 'InputObject')) {
      const kv = c.P.Property != null ? toList(c.P.Property).map((s) => calcProp(c.R, o, s).v) : [o];
      const name = kv.map(fmtValue).join(', ');
      let g = groups.find((x) => (c.P.CaseSensitive ? x.Name === name : lower(x.Name) === lower(name)));
      if (!g) { g = { Name: name, Group: [], Values: kv }; groups.push(g); }
      g.Group.push(o);
    }
    if (c.P.AsHashTable) { const h = obj('System.Collections.Hashtable', {}, { __ht: true }); for (const g of groups) h[g.Name] = g.Group; c.out(h); return; }
    for (const g of groups) c.out(c.P.NoElement ? obj('Microsoft.PowerShell.Commands.GroupInfoNoElement', { Count: g.Group.length, Name: g.Name }) : obj('Microsoft.PowerShell.Commands.GroupInfo', { Count: g.Group.length, Name: g.Name, Group: g.Group, Values: g.Values }));
  }, { alias: 'group', syn: 'Agrupa e conta: Get-Service | Group-Object Status' });
  VIEWS['Microsoft.PowerShell.Commands.GroupInfo'] = { table: [col('Count', 'Count', 'r', 5), col('Name', 'Name', 'l', 25), col('Group', 'Group')] };
  VIEWS['Microsoft.PowerShell.Commands.GroupInfoNoElement'] = { table: [col('Count', 'Count', 'r', 5), col('Name', 'Name')] };
  def('Measure-Object', 'Property:0 Sum! Average! Maximum! Minimum! Line! Word! Character! IgnoreWhiteSpace! InputObject AllStats!', (c) => {
    const P = c.P;
    const input = inputOf(c, 'InputObject');
    if (P.Line || P.Word || P.Character) {
      const txt = input.map(fmtValue);
      const o = obj('Microsoft.PowerShell.Commands.TextMeasureInfo', { Lines: P.Line ? txt.length : null, Words: P.Word ? txt.reduce((a, s) => a + s.split(/\s+/).filter(Boolean).length, 0) : null, Characters: P.Character ? txt.reduce((a, s) => a + (P.IgnoreWhiteSpace ? s.replace(/\s/g, '') : s).length, 0) : null, Property: null });
      c.out(o);
      return;
    }
    const all = P.AllStats;
    const propsL = P.Property != null ? toList(P.Property) : [null];
    for (const pr of propsL) {
      const vals = input.map((o) => (pr == null ? o : getProp(o, fmtValue(pr)))).filter((v) => v != null);
      if (pr != null && !vals.length && input.length) { c.err({ msg: 'The property "' + fmtValue(pr) + '" cannot be found in the input for any objects.', kind: 'InvalidArgument', exc: 'PSArgumentException', id: 'GenericMeasurePropertyNotFound' }); continue; }
      const nums = (P.Sum || P.Average || P.Maximum || P.Minimum || all) ? vals.map((v) => toNumSafe(v)) : [];
      const sum = nums.reduce((a, b) => a + b, 0);
      c.out(obj('Microsoft.PowerShell.Commands.GenericMeasureInfo', { Count: vals.length, Average: P.Average || all ? (nums.length ? sum / nums.length : null) : null, Sum: P.Sum || all ? sum : null, Maximum: P.Maximum || all ? (nums.length ? Math.max(...nums) : null) : null, Minimum: P.Minimum || all ? (nums.length ? Math.min(...nums) : null) : null, Property: pr == null ? null : fmtValue(pr) }));
    }
  }, { alias: 'measure', syn: 'Conta, soma e média: Get-ChildItem | Measure-Object Length -Sum' });
  VIEWS['Microsoft.PowerShell.Commands.GenericMeasureInfo'] = { list: ['Count', 'Average', 'Sum', 'Maximum', 'Minimum', 'Property'].map((k) => col(k)) };
  VIEWS['Microsoft.PowerShell.Commands.TextMeasureInfo'] = { table: [col('Lines', 'Lines', 'r'), col('Words', 'Words', 'r'), col('Characters', 'Characters', 'r'), col('Property')] };

  // Format-*
  function fmtCols(R, objs, specs) {
    return expandPropSpecs(objs, specs).map((s) => {
      if (isObj(s) && s.__ht) {
        const nameK = Object.keys(s).find((k) => /^(n|name|l|label)$/i.test(k));
        const exK = Object.keys(s).find((k) => /^(e|expression)$/i.test(k));
        const wK = Object.keys(s).find((k) => /^width$/i.test(k));
        const ex = exK ? s[exK] : null;
        const fK = Object.keys(s).find((k) => /^(formatstring)$/i.test(k));
        return col(nameK ? fmtValue(s[nameK]) : ex && ex.__sb ? ex.src : fmtValue(ex), ex && ex.__sb ? (o) => unwrap(runSB(R, ex, o)) : fmtValue(ex), 'l', wK ? toNum(s[wK]) : null, fK ? (v) => (typeof v === 'number' ? formatNum(v, fmtValue(s[fK])) : fmtCell(v)) : null);
      }
      if (isObj(s) && s.__sb) return col(s.src, (o) => unwrap(runSB(R, s, o)));
      const nm = fmtValue(s);
      const real = objs.length && isObj(objs[0]) ? Object.getOwnPropertyNames(objs[0]).find((k) => !k.startsWith('__') && lower(k) === lower(nm)) : null;
      return col(real || nm, nm);
    });
  }
  function groupsByType(items) {
    const out = [];
    for (const it of items) { const tn = isObj(it) ? it.__grp || it.__t : typeName(it); if (out.length && out[out.length - 1].tn === tn) out[out.length - 1].list.push(it); else out.push({ tn, list: [it] }); }
    return out;
  }
  def('Format-Table', 'Property:0 AutoSize! Wrap! HideTableHeaders! GroupBy View InputObject Force! Expand DisplayError! ShowError! RepeatHeader!', (c) => {
    const lines = [];
    for (const g of groupsByType(inputOf(c, 'InputObject'))) {
      const o = g.list[0];
      if (!isObj(o)) { lines.push('', ...g.list.map(fmtValue), ''); continue; }
      let cols;
      if (c.P.Property != null) cols = fmtCols(c.R, g.list, c.P.Property);
      else { const v = defaultView(o); cols = v && v.table ? v.table : v && v.ftable ? v.ftable : o.__ht ? null : propCols(o); }
      if (!cols) { lines.push(...renderHash(g.list)); continue; }
      const v = defaultView(o);
      lines.push(...renderTable(cols, g.list, { R: c.R, auto: !!c.P.AutoSize, noHeader: !!c.P.HideTableHeaders, cls: c.P.Property == null && v ? v.cls : null }));
    }
    c.out(obj('Microsoft.PowerShell.Commands.Internal.Format.FormatStartData', {}, { __fmt: lines }));
  }, { alias: 'ft', syn: 'Mostra como tabela: Format-Table Name,CPU -AutoSize' });
  def('Format-List', 'Property:0 GroupBy View InputObject Force! Expand DisplayError! ShowError!', (c) => {
    const lines = [];
    for (const g of groupsByType(inputOf(c, 'InputObject'))) {
      const o = g.list[0];
      if (!isObj(o)) { lines.push('', ...g.list.map(fmtValue), ''); continue; }
      let plist;
      if (c.P.Property != null) {
        const specs = toList(c.P.Property);
        plist = specs.length === 1 && fmtValue(specs[0]) === '*' ? (x) => propCols(x) : fmtCols(c.R, g.list, specs);
      } else { const v = defaultView(o); plist = v && v.flist ? v.flist : v && v.list ? v.list : (x) => propCols(x); }
      if (o.__ht && c.P.Property == null) { for (const h of g.list) for (const k of Object.keys(h)) lines.push('', 'Name  : ' + k, 'Value : ' + fmtCell(h[k])); lines.push(''); continue; }
      lines.push(...renderList(g.list, plist, { R: c.R }));
    }
    c.out(obj('Microsoft.PowerShell.Commands.Internal.Format.FormatStartData', {}, { __fmt: lines }));
  }, { alias: 'fl', syn: 'Mostra como lista: Format-List * mostra todas as propriedades' });
  def('Format-Wide', 'Property:0 AutoSize! Column<int> GroupBy View InputObject Force!', (c) => {
    const list = inputOf(c, 'InputObject');
    const vals = list.map((o) => (c.P.Property != null ? fmtValue(getProp(o, fmtValue(c.P.Property))) : isObj(o) ? fmtValue(getProp(o, (defaultView(o) || {}).wide || 'Name') ?? fmtValue(o)) : fmtValue(o)));
    const ncol = c.P.Column ? toNum(c.P.Column) : c.P.AutoSize ? Math.max(1, Math.floor(W / (Math.max(...vals.map((v) => v.length), 1) + 2))) : 2;
    const w = Math.floor(W / ncol);
    const lines = [''];
    for (let i = 0; i < vals.length; i += ncol) lines.push(vals.slice(i, i + ncol).map((v, k) => (k === ncol - 1 ? v : pad(v.length > w - 1 ? v.slice(0, w - 4) + '...' : v, w))).join('').replace(/\s+$/, ''));
    lines.push('');
    c.out(obj('Microsoft.PowerShell.Commands.Internal.Format.FormatStartData', {}, { __fmt: lines }));
  }, { alias: 'fw', syn: 'Mostra só um campo em colunas' });
  def('Out-String', 'InputObject Stream! Width<int> NoNewline!', (c) => {
    const lines = outDefault(c.R, inputOf(c, 'InputObject')).map((l) => (typeof l === 'string' ? l : l.t));
    if (c.P.Stream) c.outAll(lines); else c.out(lines.join('\n') + '\n');
  }, { alias: '', syn: 'Converte a saída formatada em texto' });
  def('Out-Null', 'InputObject', () => {}, { syn: 'Descarta a saída' });
  def('Out-Host', 'InputObject Paging!', (c) => { c.R.display.push(...outDefault(c.R, inputOf(c, 'InputObject'))); }, { alias: 'oh', syn: 'Mostra no console' });
  def('Out-Default', 'InputObject Transcript!', (c) => { c.R.display.push(...outDefault(c.R, inputOf(c, 'InputObject'))); }, { syn: 'Saída padrão do console' });
  def('Out-GridView', 'InputObject Title PassThru! Wait! OutputMode', (c) => { c.note('(Out-GridView abre uma janela gráfica, que não existe numa sessão SSH. Use Format-Table ou Select-Object.)'); c.err({ msg: 'Out-GridView is not supported on this host because no graphical user interface is available.', kind: 'NotImplemented', exc: 'NotSupportedException', id: 'OutGridViewNotSupported' }); }, { alias: 'ogv', syn: 'Janela gráfica (indisponível no SSH)' });
  def('Get-Member', 'Name:0 InputObject MemberType View Static! Force!', (c) => {
    const seen = new Set();
    const lines = [];
    for (const o of inputOf(c, 'InputObject')) {
      const tn = typeName(o);
      if (seen.has(tn)) continue;
      seen.add(tn);
      lines.push('', '   TypeName: ' + tn, '');
      const rows = [];
      const methods = typeof o === 'string' ? ['Contains', 'EndsWith', 'IndexOf', 'Insert', 'PadLeft', 'PadRight', 'Remove', 'Replace', 'Split', 'StartsWith', 'Substring', 'ToLower', 'ToUpper', 'Trim', 'TrimEnd', 'TrimStart'] : isObj(o) && o.__t === 'System.DateTime' ? ['AddDays', 'AddHours', 'AddMinutes', 'AddMonths', 'AddSeconds', 'AddYears', 'Subtract', 'ToLongDateString', 'ToShortDateString', 'ToUniversalTime'] : isObj(o) && o.__methods ? Object.keys(o.__methods).map((k) => k.replace(/^./, (x) => x.toUpperCase())) : [];
      for (const m of ['Equals', 'GetHashCode', 'GetType', 'ToString'].concat(methods).sort()) rows.push({ Name: m, MemberType: 'Method', Definition: m === 'GetType' ? 'type GetType()' : m === 'ToString' ? 'string ToString()' : m === 'Equals' ? 'bool Equals(System.Object obj)' : m === 'GetHashCode' ? 'int GetHashCode()' : m.toLowerCase() + '(...)' });
      if (typeof o === 'string') rows.push({ Name: 'Length', MemberType: 'Property', Definition: 'int Length {get;}' });
      if (isObj(o)) for (const k of props(o)) { const v = o[k]; rows.push({ Name: k, MemberType: o.__alias && Object.values(o.__alias).includes(k) ? 'AliasProperty' : /^Selected\./.test(tn) || tn === 'System.Management.Automation.PSCustomObject' ? 'NoteProperty' : 'Property', Definition: (typeof v === 'number' ? (Number.isInteger(v) ? 'int' : 'double') : typeof v === 'boolean' ? 'bool' : isObj(v) && v.__t === 'System.DateTime' ? 'datetime' : Array.isArray(v) ? 'Object[]' : 'string') + ' ' + k + ' {get;' + (/^Selected/.test(tn) ? 'set;' : '') + '}' }); }
      let list = rows;
      if (c.P.Name != null) { const res = toList(c.P.Name).map((x) => wildRe(fmtValue(x))); list = list.filter((r) => res.some((re) => re.test(r.Name))); }
      if (c.P.MemberType != null) list = list.filter((r) => lower(r.MemberType).includes(lower(fmtValue(c.P.MemberType)).replace(/s$/, '')));
      lines.push(...renderTable([col('Name', 'Name'), col('MemberType', 'MemberType'), col('Definition', 'Definition')], list.map((r) => obj('x', r)), {}).slice(1));
    }
    if (!seen.size) { c.err({ msg: 'You must specify an object for the Get-Member cmdlet.', kind: 'CloseError', exc: 'InvalidOperationException', id: 'NoObjectInGetMember' }); return; }
    c.out(obj('Format', {}, { __fmt: lines }));
  }, { alias: 'gm', syn: 'Mostra propriedades e métodos de um objeto' });
  def('Write-Output', 'InputObject:0+ NoEnumerate!', (c) => { const v = c.P.InputObject !== undefined ? c.P.InputObject : c.input; for (const x of toList(v)) { if (Array.isArray(x) && !c.P.NoEnumerate) c.outAll(x); else c.out(x); } }, { alias: 'echo write', syn: 'Envia objetos para o pipeline' });
  const HOST_COLOR = { red: 'err', darkred: 'err', green: 'ok', darkgreen: 'ok', yellow: 'warn', darkyellow: 'warn', cyan: 'hl', darkcyan: 'hl', blue: 'hl', darkblue: 'hl', magenta: 'hl', darkmagenta: 'hl', gray: 'dim', darkgray: 'dim', white: 'b' };
  def('Write-Host', 'Object:0+ NoNewline! Separator ForegroundColor|fore|fg BackgroundColor|back|bg', (c) => {
    const v = c.P.Object !== undefined ? toList(c.P.Object) : c.input;
    const s = v.map((x) => (Array.isArray(x) ? x.map(fmtValue).join(c.P.Separator != null ? fmtValue(c.P.Separator) : ' ') : fmtValue(x))).join(c.P.Separator != null ? fmtValue(c.P.Separator) : ' ');
    const cls = c.P.ForegroundColor ? HOST_COLOR[lower(c.P.ForegroundColor)] : null;
    for (const l of s.split('\n')) c.host(l, cls);
  }, { syn: 'Escreve direto no console (não vai para o pipeline)' });
  def('Write-Warning', 'Message:0', (c) => c.warn(fmtValue(c.P.Message)), { syn: 'Mostra um aviso amarelo' });
  def('Write-Verbose', 'Message:0', () => {}, { syn: 'Mensagem detalhada (oculta por padrão)' });
  def('Write-Debug', 'Message:0', () => {}, { syn: 'Mensagem de depuração (oculta por padrão)' });
  def('Write-Information', 'MessageData:0 Tags', () => {}, { syn: 'Fluxo de informação (oculto por padrão)' });
  def('Write-Progress', 'Activity:0 Status:1 Id PercentComplete SecondsRemaining CurrentOperation Completed!', () => {}, { syn: 'Barra de progresso' });
  def('Write-Error', 'Message:0 Category ErrorId TargetObject Exception', (c) => {
    const m = fmtValue(c.P.Message);
    c.err({ msg: m, cat: 'NotSpecified: (:) [Write-Error], WriteErrorException', id: 'Microsoft.PowerShell.Commands.WriteErrorException', fq: false });
  }, { syn: 'Gera um erro não-terminal' });
  def('Read-Host', 'Prompt:0 AsSecureString! MaskInput!', (c) => { c.note('(Read-Host esperaria digitação interativa: não é simulado — passe o valor direto no comando)'); }, { syn: 'Lê uma linha do usuário' });

  // Variáveis
  const varObj = (n, v) => obj('System.Management.Automation.PSVariable', { Name: n, Value: v }, {});
  VIEWS['System.Management.Automation.PSVariable'] = { table: [col('Name', 'Name', 'l', 30), col('Value', 'Value')] };
  def('Get-Variable', 'Name:0 ValueOnly! Include Exclude Scope', (c) => {
    const names = Object.keys(c.R.ps.vars).concat(['true', 'false', 'null', 'PWD', 'HOME', 'PSVersionTable', 'PID', 'PSHOME', 'Host', 'Error', 'LASTEXITCODE', 'ErrorActionPreference', 'MaximumHistoryCount']);
    const uniq = [...new Set(names.map((x) => x))];
    const res = c.P.Name != null ? toList(c.P.Name).map((x) => wildRe(fmtValue(x))) : null;
    const pick = uniq.filter((n) => !res || res.some((re) => re.test(n))).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
    if (res && !pick.length) { c.err({ msg: "Cannot find a variable with the name '" + fmtValue(c.P.Name) + "'.", kind: 'ObjectNotFound', target: fmtValue(c.P.Name), exc: 'ItemNotFoundException', id: 'VariableNotFound' }); return; }
    for (const n of pick) { const v = getVar(c.R, n); c.out(c.P.ValueOnly ? v : varObj(n, v)); }
  }, { alias: 'gv', syn: 'Lista variáveis' });
  def('Set-Variable', 'Name:0 Value:1 Scope Option PassThru! Description Force!', (c) => setVar(c.R, fmtValue(c.P.Name), c.P.Value !== undefined ? c.P.Value : unwrap(c.input)), { alias: 'set sv', syn: 'Define uma variável' });
  def('New-Variable', 'Name:0 Value:1 Scope Option PassThru! Description Force!', (c) => setVar(c.R, fmtValue(c.P.Name), c.P.Value), { alias: 'nv', syn: 'Cria uma variável' });
  def('Remove-Variable', 'Name:0 Scope Force!', (c) => { for (const n of toList(c.P.Name)) delete c.R.ps.vars[lower(n)]; }, { alias: 'rv', syn: 'Apaga uma variável' });
  def('Clear-Variable', 'Name:0 Scope Force! PassThru!', (c) => { for (const n of toList(c.P.Name)) c.R.ps.vars[lower(n)] = null; }, { alias: 'clv', syn: 'Zera uma variável' });

  // Utilidades
  def('Get-Date', 'Date:0 Year<int> Month<int> Day<int> Hour<int> Minute<int> Second<int> Millisecond<int> DisplayHint Format UFormat AsUTC!', (c) => {
    let d = c.P.Date != null ? cast(c.R, 'datetime', c.P.Date) : c.R.now();
    const k = Object.assign({}, d.__k);
    for (const [p, f] of [['Year', 'Y'], ['Month', 'M'], ['Day', 'D'], ['Hour', 'hh'], ['Minute', 'mm'], ['Second', 'ss']]) if (c.P[p] != null) k[f] = toNum(c.P[p]);
    d = mkDateK(k);
    if (c.P.Format != null) return c.out(fmtDate(k, fmtValue(c.P.Format)));
    if (c.P.UFormat != null) return c.out(uFormat(k, fmtValue(c.P.UFormat)));
    c.out(d);
  }, { syn: 'Data e hora (relógio do jogo): Get-Date -Format "yyyy-MM-dd HH:mm"' });
  def('Set-Date', 'Date:0 Adjust DisplayHint', (c) => c.err({ msg: 'A required privilege is not held by the client', kind: 'NotSpecified', exc: 'Win32Exception', id: 'System.ComponentModel.Win32Exception,Microsoft.PowerShell.Commands.SetDateCommand', fq: false }), { syn: 'Ajusta o relógio (o host sincroniza por NTP)' });
  def('Start-Sleep', 'Seconds|s:0<int> Milliseconds|ms<int> Duration', () => {}, { alias: 'sleep', syn: 'Espera (instantâneo no jogo)' });
  def('Get-Random', 'Maximum:0 Minimum InputObject Count<int> SetSeed<int> Shuffle!', (c) => {
    const inp = c.P.InputObject !== undefined ? toList(c.P.InputObject) : c.input;
    if (inp.length) { const list = inp.slice().sort(() => Math.random() - 0.5); c.outAll(list.slice(0, c.P.Shuffle ? list.length : c.P.Count ? toNum(c.P.Count) : 1)); return; }
    const min = c.P.Minimum != null ? toNum(c.P.Minimum) : 0, max = c.P.Maximum != null ? toNum(c.P.Maximum) : 2147483647;
    for (let i = 0; i < (c.P.Count ? toNum(c.P.Count) : 1); i++) c.out(min + Math.floor(Math.random() * Math.max(1, max - min)));
  }, { syn: 'Número aleatório' });
  def('Measure-Command', 'Expression:0 InputObject', (c) => {
    const before = c.R.display.length;
    runSB(c.R, c.P.Expression, null);
    c.R.display.length = before;
    c.out(timeSpanObj(0.003 + (hash(String(c.R.src)) % 900) / 10000));
  }, { syn: 'Mede o tempo de um bloco' });
  VIEWS['System.TimeSpan'] = { list: ['Days', 'Hours', 'Minutes', 'Seconds', 'Milliseconds', 'Ticks', 'TotalDays', 'TotalHours', 'TotalMinutes', 'TotalSeconds', 'TotalMilliseconds'].map((k) => col(k)) };
  def('New-TimeSpan', 'Start:0 End:1 Days<int> Hours<int> Minutes<int> Seconds<int>', (c) => {
    if (c.P.Start != null || c.P.End != null) { const a = c.P.Start != null ? cast(c.R, 'datetime', c.P.Start) : c.R.now(); const b = c.P.End != null ? cast(c.R, 'datetime', c.P.End) : c.R.now(); return c.out(timeSpanObj(b.valueOf() - a.valueOf())); }
    c.out(timeSpanObj((toNum(c.P.Days || 0) * 86400) + toNum(c.P.Hours || 0) * 3600 + toNum(c.P.Minutes || 0) * 60 + toNum(c.P.Seconds || 0)));
  }, { syn: 'Intervalo de tempo' });
  def('New-Object', 'TypeName:0 ArgumentList:1 Property ComObject Strict!', (c) => {
    const t = lower(fmtValue(c.P.TypeName));
    if (/pscustomobject|psobject/.test(t)) return c.out(obj('System.Management.Automation.PSCustomObject', Object.assign({}, c.P.Property || {})));
    if (/net\.webclient/.test(t)) return c.out(obj('System.Net.WebClient', { BaseAddress: '', Encoding: 'System.Text.SBCSCodePageEncoding' }, { __methods: { downloadstring: (R, a) => { const f = CMD['invoke-restmethod']; void f; return R.httpString ? R.httpString(fmtValue(a[0])) : ''; } } }));
    if (/datetime/.test(t)) return c.out(cast(c.R, 'datetime', toList(c.P.ArgumentList).map(fmtValue).join('-')));
    c.err({ msg: 'Cannot find type [' + fmtValue(c.P.TypeName) + ']: verify that the assembly containing this type is loaded.', kind: 'InvalidType', exc: 'PSArgumentException', id: 'TypeNotFound' });
  }, { syn: 'Cria um objeto (.NET)' });
  def('ConvertTo-Json', 'InputObject:0 Depth<int> Compress! EnumsAsStrings! AsArray!', (c) => {
    const input = inputOf(c, 'InputObject');
    const depth = c.P.Depth != null ? toNum(c.P.Depth) : 2;
    const conv = (v, d) => {
      if (v == null) return null;
      if (typeof v !== 'object') return v;
      if (Array.isArray(v)) return d > depth ? fmtValue(v) : v.map((x) => conv(x, d + 1));
      if (v.__t === 'System.DateTime') return '/Date(' + v.valueOf() * 1000 + ')/';
      if (d > depth) return fmtValue(v);
      const o = {};
      for (const k of props(v)) o[k] = conv(v[k], d + 1);
      return o;
    };
    const val = input.length === 1 && !c.P.AsArray ? conv(input[0], 0) : input.map((x) => conv(x, 0));
    const s = JSON.stringify(val, null, c.P.Compress ? 0 : 4);
    c.outAll(c.P.Compress ? [s] : [s.replace(/\n/g, '\r').split('\r').join('\n')]);
  }, { syn: 'Converte objetos em JSON' });
  def('ConvertFrom-Json', 'InputObject:0 AsHashtable! Depth<int> NoEnumerate!', (c) => {
    const txt = inputOf(c, 'InputObject').map(fmtValue).join('\n');
    let v;
    try { v = JSON.parse(txt); } catch (e) { c.err({ msg: 'Invalid JSON primitive: ' + txt.slice(0, 20) + '.', kind: 'NotSpecified', exc: 'ArgumentException', id: 'System.ArgumentException,Microsoft.PowerShell.Commands.ConvertFromJsonCommand', fq: false }); return; }
    const conv = (x) => (Array.isArray(x) ? x.map(conv) : x && typeof x === 'object' ? obj('System.Management.Automation.PSCustomObject', Object.fromEntries(Object.entries(x).map(([k, y]) => [k, conv(y)]))) : x);
    const r = conv(v);
    if (Array.isArray(r)) c.outAll(r); else c.out(r);
  }, { syn: 'Converte JSON em objetos' });
  function csvLines(objs, noType) {
    const ps = objs.length ? props(objs[0]) : [];
    const q = (s) => '"' + fmtValue(s).replace(/"/g, '""') + '"';
    return (noType || !objs.length ? [] : ['#TYPE ' + typeName(objs[0])]).concat(ps.length ? [ps.map(q).join(',')] : [], objs.map((o) => ps.map((k) => q(Array.isArray(o[k]) ? 'System.Object[]' : o[k])).join(',')));
  }
  def('ConvertTo-Csv', 'InputObject:0 Delimiter NoTypeInformation|nti! UseCulture!', (c) => c.outAll(csvLines(inputOf(c, 'InputObject'), c.P.NoTypeInformation)), { syn: 'Converte em CSV' });
  def('Export-Csv', 'Path:0 LiteralPath InputObject Delimiter NoTypeInformation|nti! Append! Force! Encoding NoClobber! UseCulture!', (c) => {
    const p = fmtValue(c.P.Path || c.P.LiteralPath);
    c.R.writeFile(p, csvLines(inputOf(c, 'InputObject'), c.P.NoTypeInformation), !!c.P.Append, c);
  }, { alias: 'epcsv', syn: 'Grava objetos num CSV' });
  def('Import-Csv', 'Path:0 LiteralPath Delimiter Header Encoding UseCulture!', (c) => {
    const lines = c.R.readFile(fmtValue(c.P.Path || c.P.LiteralPath), c);
    if (!lines) return;
    const rows = lines.filter((l) => !l.startsWith('#TYPE'));
    const parseLine = (l) => (l.match(/("([^"]|"")*"|[^,]*)(,|$)/g) || []).filter((x, i, a) => i < a.length - 1 || x).map((x) => x.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"'));
    const head = c.P.Header ? toList(c.P.Header).map(fmtValue) : parseLine(rows.shift() || '');
    for (const l of rows) { if (!l) continue; const v = parseLine(l); const o = obj('System.Management.Automation.PSCustomObject', {}); head.forEach((h, i) => { o[h] = v[i] == null ? null : v[i]; }); c.out(o); }
  }, { alias: 'ipcsv', syn: 'Lê um CSV como objetos' });
  def('Tee-Object', 'FilePath:0 Variable Append! InputObject', (c) => {
    const items = inputOf(c, 'InputObject');
    if (c.P.Variable) setVar(c.R, fmtValue(c.P.Variable), unwrap(items.slice()));
    if (c.P.FilePath) c.R.writeFile(fmtValue(c.P.FilePath), outText(c.R, items), !!c.P.Append, c);
    c.outAll(items);
  }, { alias: 'tee', syn: 'Grava em arquivo e passa adiante' });
  def('Out-File', 'FilePath:0 LiteralPath Encoding Append! Force! NoClobber! Width<int> NoNewline! InputObject', (c) => {
    const p = fmtValue(c.P.FilePath || c.P.LiteralPath);
    if (!p) { c.err({ msg: 'Cannot process command because of one or more missing mandatory parameters: FilePath.', kind: 'InvalidArgument', exc: 'ParameterBindingException', id: 'MissingMandatoryParameter' }); return; }
    c.R.writeFile(p, outText(c.R, inputOf(c, 'InputObject')), !!c.P.Append, c);
  }, { syn: 'Grava a saída num arquivo' });
  def('Get-History', 'Id:0 Count<int>', (c) => {
    const h = c.R.env.session.history.slice(0, -1);
    let list = h.map((l, i) => obj('Microsoft.PowerShell.Commands.HistoryInfo', { Id: i + 1, CommandLine: l, ExecutionStatus: 'Completed' }));
    if (c.P.Count != null) list = list.slice(-toNum(c.P.Count));
    if (c.P.Id != null) list = list.filter((x) => toList(c.P.Id).some((i) => toNum(i) === x.Id));
    c.outAll(list);
  }, { alias: 'h history ghy', syn: 'Comandos digitados nesta sessão' });
  VIEWS['Microsoft.PowerShell.Commands.HistoryInfo'] = { table: [col('Id', 'Id', 'r', 4), col('CommandLine', 'CommandLine')] };
  def('Clear-History', 'Id:0 Count<int> CommandLine', (c) => { c.R.env.session.history.length = 0; }, { alias: 'clhy', syn: 'Limpa o histórico' });

  // Comandos, aliases e ajuda
  VIEWS['System.Management.Automation.CommandInfo'] = { table: [col('CommandType', 'CommandType', 'l', 15), col('Name', 'Name', 'l', 50), col('Version', 'Version', 'l', 10), col('Source', 'Source')] };
  function cmdInfo(name) {
    const sp = CMD[lower(name)];
    if (sp) return obj('System.Management.Automation.CommandInfo', { CommandType: sp.fnType ? 'Function' : 'Cmdlet', Name: sp.name, Version: sp.ver || (sp.mod && /HyperV/.test(sp.mod) ? '2.0.0.0' : '3.1.0.0'), Source: sp.src || (sp.mod && /HyperV/.test(sp.mod) ? 'Hyper-V' : /^(Get|Set|New|Remove|Copy|Move|Rename|Test|Clear|Join|Split|Resolve)-(ChildItem|Item|Content|Location|Path|Process|Service)$|^(Stop|Start|Restart)-(Process|Service|Computer)$|^Add-Content$/.test(sp.name) ? 'Microsoft.PowerShell.Management' : 'Microsoft.PowerShell.Utility') }, { __spec: sp });
    const nt = NATIVE[lower(name).replace(/\.exe$/, '')];
    if (nt) return obj('System.Management.Automation.CommandInfo', { CommandType: 'Application', Name: lower(nt.name) + '.exe', Version: '10.0.26100.1', Source: 'C:\\Windows\\system32\\' + lower(nt.name) + '.exe' });
    return null;
  }
  def('Get-Command', 'Name:0 Module|ModuleName Verb Noun CommandType Syntax! All! ListImported! TotalCount<int>', (c) => {
    let names = Object.values(CMD).map((s) => s.name);
    if (c.P.Name != null) {
      const out = [];
      for (const q of toList(c.P.Name)) {
        const qs = fmtValue(q);
        if (!hasWild(qs)) {
          if (ALIAS[lower(qs)]) { out.push(obj('System.Management.Automation.CommandInfo', { CommandType: 'Alias', Name: qs + ' -> ' + ALIAS[lower(qs)], Version: '', Source: '' })); continue; }
          const i = cmdInfo(qs);
          if (i) { out.push(i); continue; }
          c.err({ msg: "The term '" + qs + "' is not recognized as the name of a cmdlet, function, script file, or operable program. Check the spelling of the name, or if a path was included, verify that the path is correct and try again.", kind: 'ObjectNotFound', target: qs, exc: 'CommandNotFoundException', id: 'CommandNotFoundException' });
          continue;
        }
        const re = wildRe(qs);
        for (const n of names.filter((x) => re.test(x))) out.push(cmdInfo(n));
        for (const a of Object.keys(ALIAS).filter((x) => re.test(x))) out.push(obj('System.Management.Automation.CommandInfo', { CommandType: 'Alias', Name: a + ' -> ' + ALIAS[a], Version: '', Source: '' }));
        for (const nm of Object.keys(NATIVE).filter((x) => re.test(x) || re.test(x + '.exe'))) out.push(cmdInfo(nm));
      }
      if (c.P.Syntax) { for (const o of out) if (o.__spec) c.out(syntaxOf(o.__spec)); return; }
      c.outAll(out.sort((a, b) => cmpVals(a.Name, b.Name)));
      return;
    }
    if (c.P.Verb != null) { const re = wildRe(fmtValue(c.P.Verb)); names = names.filter((n) => re.test(n.split('-')[0])); }
    if (c.P.Noun != null) { const re = wildRe(fmtValue(c.P.Noun)); names = names.filter((n) => re.test(n.split('-').slice(1).join('-'))); }
    let list = names.map(cmdInfo);
    if (c.P.Module != null) { const re = wildRe(fmtValue(c.P.Module)); list = list.filter((o) => re.test(o.Source)); }
    if (c.P.CommandType != null) { const re = wildRe(fmtValue(c.P.CommandType)); list = list.filter((o) => re.test(o.CommandType)); }
    list.sort((a, b) => cmpVals(a.Name, b.Name));
    if (c.P.TotalCount != null) list = list.slice(0, toNum(c.P.TotalCount));
    c.outAll(list);
  }, { alias: 'gcm', syn: 'Lista os comandos disponíveis: Get-Command *-VM' });
  def('Get-Alias', 'Name:0 Definition Exclude Scope', (c) => {
    let list = Object.keys(ALIAS).sort().map((a) => ({ a, d: ALIAS[a] }));
    if (c.P.Name != null) { const res = toList(c.P.Name).map((x) => wildRe(fmtValue(x))); list = list.filter((x) => res.some((re) => re.test(x.a))); if (!list.length && !hasWild(fmtValue(c.P.Name))) { c.err({ msg: "This command cannot find a matching alias because an alias with the name '" + fmtValue(c.P.Name) + "' does not exist.", kind: 'ObjectNotFound', target: fmtValue(c.P.Name), exc: 'ItemNotFoundException', id: 'ItemNotFoundException' }); return; } }
    if (c.P.Definition != null) { const re = wildRe(fmtValue(c.P.Definition)); list = list.filter((x) => re.test(x.d)); }
    c.outAll(list.map((x) => obj('System.Management.Automation.CommandInfo', { CommandType: 'Alias', Name: x.a + ' -> ' + x.d, Version: '', Source: '' }, { __alias2: x })));
  }, { alias: 'gal', syn: 'Lista apelidos (ls → Get-ChildItem)' });
  function syntaxOf(sp) {
    const parts = sp.own.slice().sort((a, b) => (a.pos == null ? 99 : a.pos) - (b.pos == null ? 99 : b.pos)).map((d) => {
      const t = d.type || (d.sw ? null : 'string');
      if (d.sw) return '[-' + d.n + ']';
      if (d.pos != null) return '[[-' + d.n + '] <' + t + (d.rest ? '[]' : '') + '>]';
      return '[-' + d.n + ' <' + t + '>]';
    });
    return sp.name + ' ' + parts.join(' ') + ' [<CommonParameters>]';
  }
  function helpLines(sp) {
    const aliases = Object.keys(ALIAS).filter((a) => ALIAS[a] === sp.name);
    const wrap = (s, ind) => { const out = []; let cur = ''; for (const w of s.split(' ')) { if ((cur + ' ' + w).length > 100 - ind && cur) { out.push(' '.repeat(ind) + cur); cur = w; } else cur = cur ? cur + ' ' + w : w; } if (cur) out.push(' '.repeat(ind) + cur); return out; };
    return ['', 'NAME', '    ' + sp.name, '', 'SYNTAX', ...wrap(syntaxOf(sp), 4), '', '', 'ALIASES', ...(aliases.length ? aliases.map((a) => '    ' + a) : ['    None']), '', '', 'REMARKS', '    Get-Help cannot find the Help files for this cmdlet on this computer. It is displaying only partial help.', '        -- To download and install Help files for the module that includes this cmdlet, use Update-Help.', '        -- To view the Help topic for this cmdlet online, type: "Get-Help ' + sp.name + ' -Online" or', '           go to https://go.microsoft.com/fwlink/?LinkID=' + (2096000 + hash(sp.name) % 900) + '.', ''].concat(sp.syn ? [{ t: '(no jogo: ' + sp.syn + ')', c: 'dim' }] : []);
  }
  def('Get-Help', 'Name:0 Category Component Functionality Role Detailed! Full! Examples! Parameter Online! ShowWindow!', (c) => {
    if (c.P.Name == null) { if (c.R.gameHelp) c.R.gameHelp(c); return; }
    const n = fmtValue(c.P.Name);
    if (/^about_/i.test(n)) { c.err({ msg: 'Get-Help could not find ' + n + ' in a help file in this session. To download updated help topics type: "Update-Help". To get help online, search for the help topic in the TechNet library at https:/go.microsoft.com/fwlink/?LinkID=107116.', kind: 'ResourceUnavailable', target: n, exc: 'HelpNotFoundException', id: 'HelpNotFound' }); return; }
    const r = resolveCmd(n);
    if (c.P.Online) { c.note('(sem navegador na sessão SSH)'); return; }
    if (!r || r.native) {
      if (r && r.native) { c.host(''); c.host('NAME'); c.host('    ' + r.spec.name + '.exe'); c.host(''); c.host('(aplicativo nativo do Windows: tente ' + r.spec.name + ' /?)', 'dim'); return; }
      c.err({ msg: 'Get-Help could not find ' + n + ' in a help file in this session. To download updated help topics type: "Update-Help". To get help online, search for the help topic in the TechNet library at https:/go.microsoft.com/fwlink/?LinkID=107116.', kind: 'ResourceUnavailable', target: n, exc: 'HelpNotFoundException', id: 'HelpNotFound' });
      return;
    }
    c.R.display.push(...helpLines(r.spec));
  }, { alias: 'help man', syn: 'Ajuda de um cmdlet (Get-Help sem nome mostra o guia do jogo)' });
  def('Update-Help', 'Module:0 SourcePath Force! UICulture', (c) => {
    if (!c.R.internet()) { c.err({ msg: 'Failed to update Help for the module(s) \'Microsoft.PowerShell.Management, Microsoft.PowerShell.Utility\' with UI culture(s) {en-US} : Unable to connect to Help content. The server on which Help content is stored might not be available. Verify that the server is available, or wait until the server is back online, and then try the command again.', kind: 'ResourceUnavailable', exc: 'Exception', id: 'UnableToConnect' }); return; }
    c.note('(ajuda baixada — mas o jogo continua mostrando a ajuda resumida)');
  }, { syn: 'Baixa a ajuda completa' });

  // =====================================================================
  // Execução de uma linha
  // =====================================================================
  function runLine(R, line) {
    R.src = line;
    let prog;
    try { prog = parse(line); } catch (e) {
      if (e && e.parse) {
        if (e.id === 'NotSupported') { R.display.push({ t: e.msg, c: 'dim' }); R.ps.lastOk = false; return; }
        R.display.push(...errLines(R, { parse: true, msg: e.msg, pos: e.pos, end: e.end, cat: 'ParserError: (:) [], ParentContainsErrorRecordException', id: e.id }, null));
        R.ps.lastOk = false;
        return;
      }
      throw e;
    }
    for (const s of prog) {
      try {
        const out = runStatement(R, s);
        if (out.length) R.display.push(...outDefault(R, out));
        if (R.trail.length) { R.display.push(...R.trail); R.trail.length = 0; }
      } catch (e) {
        if (e && e.exit) { R.exitCode = e.code; R.exited = true; return; }
        if (e && e.ret) { if (e.val && e.val.length) R.display.push(...outDefault(R, e.val)); continue; }
        if (e && (e.brk || e.cont)) continue;
        if (e && e.term) { R.ps.lastOk = false; emitErr(R, e.rec, s); continue; }
        if (e && e.rt) { R.ps.lastOk = false; emitErr(R, Object.assign({ pos: s.pos, end: s.end }, e), s); continue; }
        if (e && e.parse) { R.display.push(...errLines(R, { parse: true, msg: e.msg, pos: e.pos, end: e.end, cat: 'ParserError: (:) [], ParentContainsErrorRecordException', id: e.id }, null)); continue; }
        throw e;
      }
      if (R.trail.length) { R.display.push(...R.trail); R.trail.length = 0; }
      if (R.halt || R.exited) break;
    }
    if (R.trail.length) { R.display.push(...R.trail); R.trail.length = 0; }
  }

  T.pwsh = {
    obj, isObj, typeName, props, getProp, toList, unwrap, truthy, toNum, toNumSafe, eqLoose, cmpVals, wildRe, hasWild, fmtValue, fmtCell, fmtNumber, formatNum, formatStr, bankers, roundTo,
    mkDate, mkDateK, kOf, kFromMtime, shiftDate, fmtDate, dShort, tShort, tLong, dLong, timeSpan, timeSpanObj, DAYS, MONTHS,
    lex, parse, runLine, invoke, runSB, runBlock, getVar, setVar, expandString, callMethod, cast, catInfo, errLines, emitErr, rtErr, outDefault, outText,
    CMD, ALIAS, NATIVE, VIEWS, def, native, col, renderTable, renderList, renderHash, resolveCmd, syntaxOf, helpLines, inputOf, calcProp,
  };
})();

"""Analyse globals.css: which rules are used only by one feature's routes.

Usage: py -3 analyze.py <worktree> <feature> [--write]
feature: km (Korrutusmäng routes) or vanem (parent area routes)
"""
import json, os, re, sys
from collections import defaultdict

ROOT = sys.argv[1]
FEATURE = sys.argv[2]
SRC = os.path.normpath(os.path.join(ROOT, 'src'))
CSS_PATH = os.path.join(SRC, 'app', 'globals.css')

# ---------------------------------------------------------------- CSS parse
def parse(css, start=0, end=None):
    """Return list of nodes: dict(kind, text, start, end, prelude, body, children)."""
    end = len(css) if end is None else end
    nodes = []
    i = start
    while i < end:
        if css[i].isspace():
            i += 1; continue
        if css.startswith('/*', i):
            j = css.index('*/', i) + 2
            nodes.append(dict(kind='comment', start=i, end=j)); i = j; continue
        # prelude up to '{' or ';'
        j = i
        while j < end and css[j] not in '{;':
            if css.startswith('/*', j):
                j = css.index('*/', j) + 2; continue
            if css[j] in '"\'':
                q = css[j]; j += 1
                while css[j] != q: j += 2 if css[j] == '\\' else 1
            j += 1
        if j >= end:
            raise ValueError(f'dangling text at {i}: {css[i:i+80]!r}')
        if css[j] == ';':
            nodes.append(dict(kind='stmt', start=i, end=j + 1, prelude=css[i:j].strip())); i = j + 1; continue
        # find matching brace
        depth = 0; k = j
        while True:
            c = css[k]
            if css.startswith('/*', k):
                k = css.index('*/', k) + 2; continue
            if c in '"\'':
                q = c; k += 1
                while css[k] != q: k += 2 if css[k] == '\\' else 1
            elif c == '{': depth += 1
            elif c == '}':
                depth -= 1
                if depth == 0: break
            k += 1
        prelude = css[i:j].strip()
        node = dict(start=i, end=k + 1, prelude=prelude, body_start=j + 1, body_end=k)
        if re.match(r'@(media|supports|container|layer)\b', prelude):
            node['kind'] = 'group'
            node['children'] = parse(css, j + 1, k)
        elif prelude.startswith('@'):
            node['kind'] = 'at'
        else:
            node['kind'] = 'rule'
        nodes.append(node)
        i = k + 1
    return nodes

def split_selectors(prelude):
    out, depth, cur = [], 0, ''
    for c in prelude:
        if c in '([': depth += 1
        elif c in ')]': depth -= 1
        if c == ',' and depth == 0:
            out.append(cur.strip()); cur = ''
        else:
            cur += c
    out.append(cur.strip())
    return out

def strip_not(sel):
    # remove :not(...) contents (balanced)
    out, i = '', 0
    while i < len(sel):
        if sel.startswith(':not(', i):
            depth, j = 0, i + 4
            while True:
                if sel[j] == '(': depth += 1
                elif sel[j] == ')':
                    depth -= 1
                    if depth == 0: break
                j += 1
            i = j + 1; continue
        out += sel[i]; i += 1
    return out

CLASS_RE = re.compile(r'\.(-?[_a-zA-Z][\w-]*)')
def classes_of(sel):
    s = re.sub(r'\[[^\]]*\]', '', sel)  # attribute values can contain dots
    return CLASS_RE.findall(s)

# ---------------------------------------------------------------- import graph
EXTS = ['.ts', '.tsx', '.js', '.mjs', '.jsx']
files = []
for d, _, fs in os.walk(SRC):
    for f in fs:
        if any(f.endswith(e) for e in EXTS) and '.test.' not in f and '.spec.' not in f:
            files.append(os.path.normpath(os.path.join(d, f)))
texts = {f: open(f, encoding='utf8').read() for f in files}

IMPORT_RE = re.compile(r'''(?:from\s+|import\s*\(\s*|import\s+|require\(\s*)['"]([^'"]+)['"]''')
def resolve(spec, frm):
    if spec.startswith('@/'):
        base = os.path.join(SRC, spec[2:])
    elif spec.startswith('.'):
        base = os.path.join(os.path.dirname(frm), spec)
    else:
        return None
    base = os.path.normpath(base)
    for cand in [base] + [base + e for e in EXTS] + [os.path.join(base, 'index' + e) for e in EXTS]:
        if cand in texts:
            return cand
    return None

graph = {f: {r for s in IMPORT_RE.findall(t) if (r := resolve(s, f))} for f, t in texts.items()}

ENTRY_NAMES = {'page', 'layout', 'template', 'not-found', 'error', 'loading', 'global-error', 'default'}
APP = os.path.join(SRC, 'app')
entries = [f for f in files if f.startswith(APP) and os.path.splitext(os.path.basename(f))[0] in ENTRY_NAMES]

def reach(entry):
    seen, stack = set(), [entry]
    while stack:
        f = stack.pop()
        if f in seen: continue
        seen.add(f); stack.extend(graph[f])
    return seen

def in_feature(entry):
    rel = os.path.relpath(entry, APP).replace('\\', '/')
    if FEATURE == 'km':
        return rel.startswith('kiur/korrutusmang/') or rel.startswith('kirsi/korrutusmang/')
    if FEATURE == 'vanem':
        return rel.startswith('vanem/')
    raise SystemExit('feature?')

feat_files, other_files = set(), set()
for e in entries:
    (feat_files if in_feature(e) else other_files).update(reach(e))
only_feat = feat_files - other_files
unreached = set(files) - feat_files - other_files

# ---------------------------------------------------------------- class usage
css = open(CSS_PATH, encoding='utf8', newline='').read()
nodes = parse(css)

all_classes = set()
def walk(ns, parent=None):
    for n in ns:
        if n['kind'] == 'rule':
            for s in split_selectors(n['prelude']):
                all_classes.update(classes_of(strip_not(s)))
        elif n['kind'] == 'group':
            walk(n['children'], n)
walk(nodes)

usage = {}
for c in all_classes:
    pat = re.compile(r'(?<![\w-])' + re.escape(c) + r'(?![\w-])')
    prefixes = [c[:m.end()] for m in re.finditer('-', c)]
    users = set()
    for f, t in texts.items():
        if c in t and pat.search(t):
            users.add(f); continue
        for p in prefixes:
            if p in t and re.search(re.escape(p) + r'(\$\{|[\'"`]\s*\+)', t):
                users.add(f); break
    usage[c] = users

def class_feature_only(c):
    u = usage[c]
    if not u:
        return False  # unused: leave alone
    if u & unreached:
        return False
    return u <= only_feat

def rule_movable(prelude):
    sels = split_selectors(prelude)
    for s in sels:
        cls = classes_of(strip_not(s))
        if not any(class_feature_only(c) for c in cls):
            return False
    return True

# ---------------------------------------------------------------- classify
moved = []  # (node, group or None)
kept_rules = []
def classify(ns, group=None):
    for n in ns:
        if n['kind'] == 'rule':
            if rule_movable(n['prelude']):
                moved.append((n, group))
            else:
                kept_rules.append((n, group))
        elif n['kind'] == 'group':
            classify(n['children'], n)
classify(nodes)

def body(n): return css[n['body_start']:n['body_end']]
# ---------------------------------------------------------------- cascade check
def specificity(sel):
    s = strip_not(sel)  # approximate (:not adds its argument; flagged below)
    s = re.sub(r'::?[\w-]+\((?:[^()]|\([^()]*\))*\)', lambda m: ' ' if m.group(0).startswith('::') else m.group(0), s)
    ids = len(re.findall(r'#[\w-]', s))
    a = len(re.findall(r'\.[\w-]', re.sub(r'\[[^\]]*\]', '', s))) + len(re.findall(r'\[', s)) + len(re.findall(r'(?<!:):(?!:)(?!not\()[\w-]+', s))
    e = len(re.findall(r'(?:^|[\s>+~(])([a-zA-Z][\w-]*)', s)) + len(re.findall(r'::[\w-]+', s))
    return (ids, a, e)

def props(n):
    return {p.split(':', 1)[0].strip() for p in body(n).split(';') if ':' in p}

def subject(sel):
    s = strip_not(sel)
    parts = re.split(r'\s*[\s>+~]\s*(?![^()]*\))', s.strip())
    return parts[-1]

_co = {}
def cooccur(msub, rsub):
    key = (frozenset(msub), frozenset(rsub))
    if key not in _co:
        res = False
        for f in feat_files:
            for line in texts[f].split('\n'):
                if any(re.search(r'(?<![\w-])' + re.escape(c) + r'(?![\w-])', line) for c in msub) and all(re.search(r'(?<![\w-])' + re.escape(c) + r'(?![\w-])', line) for c in rsub):
                    res = True; break
            if res: break
        _co[key] = res
    return _co[key]

def find_flags():
    flags = []
    for m, mg in moved:
        mp = props(m)
        msels = split_selectors(m['prelude'])
        for r, rg in kept_rules:
            if r['start'] < m['start']:
                continue
            common = mp & props(r)
            if not common:
                continue
            for ms in msels:
                for rs in split_selectors(r['prelude']):
                    if specificity(ms) != specificity(rs):
                        continue
                    msub, rsub = set(classes_of(subject(ms))), set(classes_of(subject(rs)))
                    pseudo_m = re.findall(r'::[\w-]+', subject(ms)); pseudo_r = re.findall(r'::[\w-]+', subject(rs))
                    if pseudo_m != pseudo_r:
                        continue
                    tm = re.match(r'[a-zA-Z][\w-]*', subject(ms)); tr = re.match(r'[a-zA-Z][\w-]*', subject(rs))
                    if tm and tr and tm.group(0) != tr.group(0):
                        continue
                    rall = set(classes_of(strip_not(rs)))
                    reachable = all(any(f in feat_files for f in usage.get(c, ())) for c in rall)
                    if msub & rsub:
                        hit = True
                    elif not reachable:
                        hit = False
                    elif msub and rsub:
                        hit = cooccur(msub, rsub)
                    else:
                        hit = True
                    if hit:
                        flags.append((m, m['prelude'][:120], mg['prelude'] if mg else '', r['prelude'][:120], rg['prelude'] if rg else '', sorted(common)))


    return flags

all_flags = []
while True:
    fl = find_flags()
    if not fl: break
    all_flags.extend(fl)
    bad = {id(f[0]) for f in fl}
    kept_rules.extend((n, g) for n, g in moved if id(n) in bad)
    moved = [(n, g) for n, g in moved if id(n) not in bad]
flags = [f[1:] for f in all_flags]
# keyframes used only by moved rules
def body(n): return css[n['body_start']:n['body_end']]
kf = {}
for n in nodes:
    if n['kind'] == 'at' and n['prelude'].startswith('@keyframes'):
        kf.setdefault(n['prelude'].split()[1], []).append(n)
moved_kf = []
for name, ns_ in kf.items():
    pat = re.compile(r'(?<![\w-])' + re.escape(name) + r'(?![\w-])')
    used_moved = any(pat.search(body(m)) for m, _ in moved)
    used_kept = any(pat.search(body(m)) for m, _ in kept_rules)
    if used_moved and not used_kept:
        moved_kf.extend(ns_)

total = len(css.encode('utf8'))
moved_bytes = sum(len(css[n['start']:n['end']].encode('utf8')) for n, _ in moved) + sum(len(css[n['start']:n['end']].encode('utf8')) for n in moved_kf)
print(f'feature={FEATURE} only-feature files={len(only_feat)} moved rules={len(moved)} keyframes={len(moved_kf)} bytes={moved_bytes}/{total}')
for f in sorted(only_feat): print('  F', os.path.relpath(f, SRC))
print('flags:', len(flags))
for fl in flags: print('  FLAG', fl)

out = dict(
    moved=[[n['start'], n['end'], (g['start'] if g else None)] for n, g in moved],
    keyframes=[[n['start'], n['end']] for n in moved_kf],
)
json.dump(out, open(os.path.join(os.path.dirname(__file__), f'plan-{FEATURE}.json'), 'w'))
# list of moved selectors for review
with open(os.path.join(os.path.dirname(__file__), f'moved-{FEATURE}.txt'), 'w', encoding='utf8') as fh:
    for n, g in moved:
        fh.write(f"{css.count(chr(10), 0, n['start'])+1}\t{g['prelude'] if g else ''}\t{n['prelude']}\n")
    for n in moved_kf:
        fh.write(f"{css.count(chr(10), 0, n['start'])+1}\tKF\t{n['prelude']}\n")

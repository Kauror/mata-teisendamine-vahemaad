"""Apply plan-<feature>.json: cut the planned rules out of globals.css into <out>.

Usage: py -3 split.py <worktree> <feature> <out css path> <header comment>
"""
import json, os, re, sys
sys.argv_saved = list(sys.argv)
ROOT, FEATURE, OUT, HEADER = sys.argv[1:5]
here = os.path.dirname(os.path.abspath(__file__))
CSS_PATH = os.path.join(ROOT, 'src', 'app', 'globals.css')
css = open(CSS_PATH, encoding='utf8', newline='').read()
plan = json.load(open(os.path.join(here, f'plan-{FEATURE}.json')))

sys.argv = ['analyze', ROOT, FEATURE]
import importlib.util
# reuse the parser only
src = open(os.path.join(here, 'analyze.py'), encoding='utf8').read()
parser_src = src[:src.index('# ---------------------------------------------------------------- import graph')]
ns = {}
exec(compile(parser_src.replace("ROOT = sys.argv[1]", "ROOT = r'%s'" % ROOT).replace("FEATURE = sys.argv[2]", "FEATURE = '%s'" % FEATURE), 'p', 'exec'), ns)
nodes = ns['parse'](css)

moved = {(s, e) for s, e, _ in plan['moved']}
kfs = {(s, e) for s, e in plan['keyframes']}
take = moved | kfs

cut = []      # spans removed from globals
out_parts = []  # text pieces for the feature file

def is_taken(n):
    return (n['start'], n['end']) in take

# top-level comments move when every rule up to the next comment moves
def section_all_moved(idx, seq):
    any_rule = False
    for n in seq[idx + 1:]:
        if n['kind'] == 'comment':
            break
        any_rule = True
        if n['kind'] == 'group':
            if not all(is_taken(c) or c['kind'] == 'comment' for c in n['children']):
                return False
        elif not is_taken(n):
            return False
    return any_rule

for i, n in enumerate(nodes):
    if n['kind'] == 'comment':
        if section_all_moved(i, nodes):
            cut.append((n['start'], n['end'])); out_parts.append(css[n['start']:n['end']])
    elif n['kind'] == 'group':
        kids = [c for c in n['children'] if c['kind'] != 'comment']
        taken = [c for c in n['children'] if c['kind'] != 'comment' and is_taken(c)]
        if not taken:
            continue
        if len(taken) == len(kids):
            cut.append((n['start'], n['end'])); out_parts.append(css[n['start']:n['end']])
        else:
            for c in taken:
                cut.append((c['start'], c['end']))
            inner = '\r\n'.join('  ' + css[c['start']:c['end']] for c in taken)
            out_parts.append(n['prelude'] + '{\r\n' + inner + '\r\n}')
    elif is_taken(n):
        cut.append((n['start'], n['end'])); out_parts.append(css[n['start']:n['end']])

expected = len(take)
got = sum(1 for n in nodes if n['kind'] != 'group' and is_taken(n)) + sum(1 for n in nodes if n['kind'] == 'group' for c in n['children'] if is_taken(c))
assert got == expected, (got, expected)

# remove spans; a line left with only whitespace goes entirely
mask = bytearray(len(css))
for s_, e_ in cut:
    for i in range(s_, e_): mask[i] = 1
out_lines = []
pos = 0
dropped_since = False
for line in css.split('\r\n'):
    seg = range(pos, pos + len(line))
    kept = ''.join(css[i] for i in seg if not mask[i])
    touched = any(mask[i] for i in seg)
    pos += len(line) + 2
    if touched and kept.strip() == '':
        dropped_since = True
        continue
    if kept == '' and out_lines and out_lines[-1] == '' and dropped_since:
        continue
    if kept != '':
        dropped_since = False
    out_lines.append(kept)
new = '\r\n'.join(out_lines)
open(CSS_PATH, 'w', encoding='utf8', newline='').write(new)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
open(OUT, 'w', encoding='utf8', newline='').write(HEADER + '\r\n' + '\r\n'.join(out_parts) + '\r\n')
print('cut', len(cut), 'pieces; globals', len(css.encode()), '->', len(new.encode()), 'feature file', os.path.getsize(OUT))
